/**
 * BrassLock: the device.
 *
 * The safe's Arduino sketch, running. It loads brasslock.wasm (firmware/brasslock/brasslock.ino and
 * the emulator in firmware/emulator/, compiled with clang) and stands in for the world around the
 * board: it presses keys and the lock button, keeps the clock, sets how warm the safe is and how
 * far away someone stands, keeps the EEPROM in localStorage, and reads back what the board shows.
 * The page never decides anything about the safe. Every screen, light, and sound comes from the
 * sketch.
 */

import { COLUMNS } from "./lcd";

/** The sketch's modes and messages, in the order of its MODE_ and MESSAGE_ constants. */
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
  /** The LCD's eight custom characters (codes 0-7), eight rows of five dots each. */
  customChars: Uint8Array;
  /** The LCD's backlight: off while nobody is at a locked safe. */
  backlight: boolean;
  /** Someone is at the safe, so the keypad works (the sketch explains how it knows). */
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

/** localStorage key for the safe's EEPROM: the sketch's 10-byte settings record as hex. */
export const EEPROM_KEY = "brasslock:eeprom:v1";
/** The sketch keeps its settings in the first 10 bytes of the EEPROM. */
const RECORD_SIZE = 10;
const OUTPUT_SIZE = 112;
/** The HC-SR04 measures up to about 4 m. Farther, it reports nothing. */
export const SENSOR_RANGE_CM = 400;
/** How long a press of the lock button is held: longer than the sketch's 30 ms debounce. */
const BUTTON_HOLD_MS = 40;
/** The sketch averages its last eight temperature readings. */
const TEMPERATURE_READINGS = 8;

interface Exports {
  memory: WebAssembly.Memory;
  bl_eeprom(): number;
  bl_eeprom_written(): number;
  bl_power_on(): void;
  bl_run(ms: number): void;
  bl_key(code: number): void;
  bl_button(pressed: number): void;
  bl_temperature(reading: number): void;
  bl_distance(cm: number): void;
  bl_tone(): number;
  bl_output(): number;
  bl_read(): void;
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
  /** The board's memory as it was before the sketch ever ran, to start it fresh at power-on. */
  private readonly freshMemory: Uint8Array;
  /** The clock reading at power-on, so millis() starts from 0 like a board's. */
  private start = 0;
  /** Time the board ran ahead of the clock: skipped ahead, or spent holding the lock button. */
  private ahead = 0;
  private temperature = tmp36Reading(22);
  /** How far away someone is, in centimeters, or null when nobody is in range. */
  private distanceCm: number | null = 50;

  constructor(instance: WebAssembly.Instance, options: DeviceOptions = {}) {
    this.api = instance.exports as unknown as Exports;
    this.freshMemory = new Uint8Array(this.api.memory.buffer).slice();
    this.storage =
      options.storage === undefined ? safeStorage() : options.storage;
    this.clock = options.clock ?? (() => performance.now());
    this.onTone = options.onTone ?? (() => {});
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
    return (this.clock() - this.start + this.ahead) >>> 0;
  }

  // --- Inputs ---
  key(key: string): void {
    if (key.length !== 1 || !KEYS.includes(key)) return;
    this.api.bl_run(this.millis()); // catch up first, so the key lands now
    this.api.bl_key(key.charCodeAt(0));
    this.api.bl_run(this.millis());
    this.settle();
  }

  /** Presses the lock button and lets go, holding it long enough to get past the debounce. */
  lockButton(): void {
    this.api.bl_run(this.millis());
    this.api.bl_button(1);
    this.ahead += BUTTON_HOLD_MS;
    this.api.bl_run(this.millis());
    this.api.bl_button(0);
    this.ahead += BUTTON_HOLD_MS;
    this.api.bl_run(this.millis());
    this.settle();
  }

  /** Sets the temperature inside the safe, as the TMP36 would read it. */
  setTemperature(celsius: number): void {
    this.temperature = tmp36Reading(celsius);
    this.api.bl_temperature(this.temperature);
    // The board runs loop() thousands of times a second, so the sketch's average catches up at
    // once.
    for (let i = 0; i < TEMPERATURE_READINGS; i++)
      this.api.bl_run(this.millis());
  }

  /**
   * Sets how far from the safe someone stands, with null (or a distance past the sensor's range)
   * for nobody.
   */
  setDistance(cm: number | null): void {
    this.distanceCm = cm;
    this.api.bl_distance(this.sensorCm());
    this.update();
  }

  /** Moves the clock forward, to see a lockout end or the open-door reminder without waiting. */
  skip(ms: number): void {
    this.ahead += ms;
    this.update();
  }

  /** Clears the EEPROM and restarts: PIN 1234, sound on, no failed tries. */
  factoryReset(): void {
    try {
      this.storage?.removeItem(EEPROM_KEY);
    } catch {
      // Storage blocked: the reset still applies to this visit.
    }
    this.ahead = 0;
    this.powerOn();
  }

  // --- The loop ---
  /** Runs the sketch up to now and returns what the board shows. */
  update(): Snapshot {
    this.api.bl_run(this.millis());
    this.settle();
    return this.snapshot();
  }

  /** What the board shows now. */
  snapshot(): Snapshot {
    this.api.bl_read();
    const out = this.bytes(this.api.bl_output(), OUTPUT_SIZE);
    const triesLit = out[35] ?? 0;
    return {
      lcd: [out.slice(0, COLUMNS), out.slice(COLUMNS, COLUMNS * 2)],
      customChars: out.slice(48, 112),
      backlight: out[32] === 1,
      redLed: out[33] === 1,
      greenLed: out[34] === 1,
      light: out[34] === 1,
      triesLit,
      servo: out[36] ?? 0,
      mode: MODES[out[37] ?? 0] ?? "locked",
      message: MESSAGES[out[38] ?? 0] ?? "none",
      // The try LEDs show the tries left.
      triesLeft: triesLit,
      silent: out[39] === 1,
      entered: out[40] ?? 0,
      lockoutLeft: out[41] ?? 0,
      pin: String.fromCharCode(...out.slice(42, 46)),
      present: out[46] === 1,
    };
  }

  // --- Inside ---
  /** The distance the sensor can measure, with 0 for nobody in range. */
  private sensorCm(): number {
    const cm = this.distanceCm;
    return cm !== null && cm > 0 && cm <= SENSOR_RANGE_CM ? Math.round(cm) : 0;
  }

  /** Switches the board on with fresh memory, as unplugging it would leave it. The EEPROM keeps
   *  what localStorage saved, or reads as erased (0xFF). */
  private powerOn(): void {
    new Uint8Array(this.api.memory.buffer).set(this.freshMemory);
    const eeprom = this.bytes(this.api.bl_eeprom(), 1024);
    eeprom.fill(0xff);
    const saved = this.read();
    if (saved) eeprom.set(saved);
    this.api.bl_temperature(this.temperature);
    this.api.bl_distance(this.sensorCm());
    this.start = this.clock();
    this.api.bl_power_on();
  }

  /** Passes on the sounds the sketch played and saves the EEPROM after a write. */
  private settle(): void {
    for (let tone = this.api.bl_tone(); tone; tone = this.api.bl_tone())
      this.onTone(tone >>> 16, tone & 0xffff);
    if (this.api.bl_eeprom_written()) this.write();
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
      // Full or blocked storage: the settings last for this visit only.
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
