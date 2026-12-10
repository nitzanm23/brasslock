/**
 * BrassLock: the device.
 *
 * The safe's firmware, running. It loads brasslock.wasm (the controller and display compiled from
 * firmware/ with clang) and plays the part of the hardware around it: it passes on key presses and
 * the lock button, keeps a millis() clock, sets the temperature sensor's analog reading, pings the
 * distance sensor as the sketch does, keeps the 10-byte EEPROM in localStorage, and reads back what
 * the safe shows. The page never decides anything about the safe. Every screen, light, and sound
 * comes from the firmware.
 */

import { COLUMNS } from "./lcd";

/** The controller's modes and messages, in the order of the enums in controller.h. */
export const MODES = [
  "locked",
  "open",
  "lockout",
  "current-pin",
  "new-pin",
  "confirm-pin",
] as const;
export const MESSAGES = [
  "none",
  "wrong-pin",
  "pin-changed",
  "pins-differ",
  "already-locked",
  "sound-on",
  "sound-off",
  "safe-locked",
  "timed-out",
  "cancelled",
] as const;
export type Mode = (typeof MODES)[number];
export type Message = (typeof MESSAGES)[number];

/** Everything the safe shows at one moment. */
export interface Snapshot {
  /** The two LCD lines as HD44780 character codes. */
  lcd: [Uint8Array, Uint8Array];
  /** The LCD's backlight: off while nobody is at a locked safe. */
  backlight: boolean;
  /** Someone is at the safe, so the keypad works (controller.h explains how the safe knows). */
  present: boolean;
  redLed: boolean;
  /** The green LED and the interior light share D0, so they are always on together. */
  greenLed: boolean;
  light: boolean;
  /** How many of the three try LEDs are lit. */
  triesLit: number;
  /** The servo's angle: 0 bolted, 90 open. */
  servo: number;
  mode: Mode;
  message: Message;
  triesLeft: number;
  silent: boolean;
  entered: number;
  /** Seconds left in a lockout, otherwise 0. */
  lockoutLeft: number;
  /** The PIN that opens the safe now, as saved in its EEPROM. */
  pin: string;
}

/** The keys on the 4x4 keypad. */
export const KEYS = "123A456B789C*0#D";

/** localStorage key for the safe's EEPROM: its 10-byte settings record as hex. */
export const EEPROM_KEY = "brasslock:eeprom:v1";
const RECORD_SIZE = 10;
const OUTPUT_SIZE = 48;
/** The sketch pings the distance sensor this often. */
const PING_EVERY_MS = 100;
/** The HC-SR04 measures up to about 4 m. Farther, it reports nothing. */
export const SENSOR_RANGE_CM = 400;

interface Exports {
  memory: WebAssembly.Memory;
  bl_eeprom(): number;
  bl_output(): number;
  bl_begin(now: number): void;
  bl_key(code: number, now: number): void;
  bl_lock_button(now: number): void;
  bl_sensor(reading: number): void;
  bl_distance(cm: number, now: number): void;
  bl_tick(now: number): void;
  bl_save(): number;
  bl_tone(): number;
  bl_render(now: number): void;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface DeviceOptions {
  /** Where the EEPROM is kept. With null, it lives only in memory. */
  storage?: Store | null;
  /** Milliseconds, like performance.now(). */
  clock?: () => number;
  /** Called with every sound the firmware plays. */
  onTone?: (hz: number, ms: number) => void;
}

/**
 * The analog reading a TMP36 gives at `celsius` on a 10-bit, 5 V input: 500 mV at 0 °C plus 10 mV a
 * degree, in steps of 5000/1024 mV. The firmware turns it back into degrees, so the page shows the
 * same small rounding the real circuit does.
 */
export function tmp36Reading(celsius: number): number {
  const millivolts = 500 + celsius * 10;
  return Math.max(0, Math.min(1023, Math.round((millivolts * 1024) / 5000)));
}

/** The running firmware and the hardware around it, loaded with Device.fetch. */
export class Device {
  private readonly api: Exports;
  private readonly storage: Store | null;
  private readonly clock: () => number;
  private readonly onTone: (hz: number, ms: number) => void;
  /** The clock reading at power-on, so millis() starts from 0 like a board's. */
  private start = 0;
  /** Time moved forward by the page's "skip ahead" control. */
  private skipped = 0;
  /** How far away someone is, in centimeters, or null when nobody is in range. */
  private distanceCm: number | null = 50;
  private lastPing = -Infinity;

  constructor(instance: WebAssembly.Instance, options: DeviceOptions = {}) {
    this.api = instance.exports as unknown as Exports;
    this.storage =
      options.storage === undefined ? safeStorage() : options.storage;
    this.clock = options.clock ?? (() => performance.now());
    this.onTone = options.onTone ?? (() => {});
    this.setTemperature(22);
    this.powerOn();
  }

  /** Loads the firmware from compiled WebAssembly bytes or a module. */
  static async create(
    source: BufferSource | WebAssembly.Module,
    options?: DeviceOptions,
  ): Promise<Device> {
    const instance =
      source instanceof WebAssembly.Module
        ? await WebAssembly.instantiate(source)
        : (await WebAssembly.instantiate(source)).instance;
    return new Device(instance, options);
  }

  /** Loads the firmware from a URL, compiling it while it downloads. */
  static async fetch(url: string, options?: DeviceOptions): Promise<Device> {
    const { instance } = await WebAssembly.instantiateStreaming(fetch(url));
    return new Device(instance, options);
  }

  /** Milliseconds since power-on, as millis() would return them (wrapping at 2^32). */
  millis(): number {
    return (this.clock() - this.start + this.skipped) >>> 0;
  }

  // --- Inputs ---
  key(key: string): void {
    if (key.length !== 1 || !KEYS.includes(key)) return;
    this.api.bl_key(key.charCodeAt(0), this.millis());
    this.settle();
  }

  lockButton(): void {
    this.api.bl_lock_button(this.millis());
    this.settle();
  }

  /** Sets the temperature inside the safe, as the TMP36 would read it. */
  setTemperature(celsius: number): void {
    this.api.bl_sensor(tmp36Reading(celsius));
  }

  /**
   * Sets how far from the safe someone stands, with null (or a distance past the sensor's range)
   * for nobody.
   */
  setDistance(cm: number | null): void {
    this.distanceCm = cm;
    this.lastPing = -Infinity; // the next loop pass pings at once, as a moving person would be seen
    this.update();
  }

  /** Moves the clock forward, to see a lockout end or the open-door reminder without waiting. */
  skip(ms: number): void {
    this.skipped += ms;
    this.update();
  }

  /** Clears the EEPROM and restarts: PIN 1234, sound on, no failed tries. */
  factoryReset(): void {
    try {
      this.storage?.removeItem(EEPROM_KEY);
    } catch {
      // Storage blocked: the reset still applies to this visit
    }
    const eeprom = this.bytes(this.api.bl_eeprom(), RECORD_SIZE);
    eeprom.fill(0xff); // an erased EEPROM reads as 0xFF
    this.skipped = 0;
    this.powerOn();
  }

  // --- The loop ---
  /** One pass of the firmware's loop: timers, sounds, and saving. Returns what it shows. */
  update(): Snapshot {
    const now = this.millis();
    this.ping(now);
    this.api.bl_tick(now);
    this.settle();
    return this.snapshot();
  }

  /** What the safe shows now. */
  snapshot(): Snapshot {
    this.api.bl_render(this.millis());
    const out = this.bytes(this.api.bl_output(), OUTPUT_SIZE);
    return {
      lcd: [out.slice(0, COLUMNS), out.slice(COLUMNS, COLUMNS * 2)],
      backlight: out[32] === 1,
      redLed: out[33] === 1,
      greenLed: out[34] === 1,
      light: out[34] === 1,
      triesLit: out[35] ?? 0,
      servo: out[36] ?? 0,
      mode: MODES[out[37] ?? 0] ?? "locked",
      message: MESSAGES[out[38] ?? 0] ?? "none",
      triesLeft: out[39] ?? 0,
      silent: out[40] === 1,
      entered: out[41] ?? 0,
      lockoutLeft: out[42] ?? 0,
      pin: String.fromCharCode(...out.slice(43, 47)),
      present: out[47] === 1,
    };
  }

  // --- Inside ---
  /** Pings the distance sensor as the sketch does, every PING_EVERY_MS, open or closed. */
  private ping(now: number): void {
    if (now - this.lastPing < PING_EVERY_MS) return;
    this.lastPing = now;
    const cm = this.distanceCm;
    const inRange = cm !== null && cm > 0 && cm <= SENSOR_RANGE_CM;
    this.api.bl_distance(inRange ? Math.round(cm) : 0, now);
  }

  private powerOn(): void {
    const eeprom = this.bytes(this.api.bl_eeprom(), RECORD_SIZE);
    const saved = this.read();
    if (saved) eeprom.set(saved);
    else eeprom.fill(0xff);
    this.start = this.clock();
    this.lastPing = -Infinity;
    this.api.bl_begin(this.millis());
  }

  /** Plays waiting sounds and writes changed settings, as the sketch's loop does. */
  private settle(): void {
    for (let tone = this.api.bl_tone(); tone; tone = this.api.bl_tone())
      this.onTone(tone >>> 16, tone & 0xffff);
    if (this.api.bl_save()) this.write();
  }

  private read(): Uint8Array | null {
    try {
      const hex = this.storage?.getItem(EEPROM_KEY) ?? "";
      if (!/^[0-9a-f]{20}$/.test(hex)) return null;
      return Uint8Array.from(hex.match(/../g)!, (pair) => parseInt(pair, 16));
    } catch {
      return null;
    }
  }

  private write(): void {
    const record = this.bytes(this.api.bl_eeprom(), RECORD_SIZE);
    const hex = Array.from(record, (b) => b.toString(16).padStart(2, "0"));
    try {
      this.storage?.setItem(EEPROM_KEY, hex.join(""));
    } catch {
      // Full or blocked storage: the settings last for this visit only
    }
  }

  /** A view of the firmware's memory (made fresh, since memory can grow). */
  private bytes(at: number, length: number): Uint8Array {
    return new Uint8Array(this.api.memory.buffer, at, length);
  }
}

/** localStorage, or null where the browser blocks it. */
function safeStorage(): Store | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
