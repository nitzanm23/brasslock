/**
 * BrassLock: the circuit.
 *
 * Every part of the safe's circuit: what it is, what it does, and where each of its pins goes. The
 * 3D circuit view draws its wires from this table and the inspector explains each part with it.
 * Arduino pins are written as on the board (D0-D13, A0-A5). A test reads the pin constants in the
 * sketch (firmware/brasslock/brasslock.ino) and fails if the two ever disagree.
 */

/** What a wire carries, which also sets its color. */
export type WireKind =
  | "power"
  | "ground"
  | "keypad-row"
  | "keypad-column"
  | "i2c-data"
  | "i2c-clock"
  | "signal";

export interface Connection {
  /** The part's own pin, as printed on it. */
  pin: string;
  /** Where it goes: an Arduino pin (D0-D13, A0-A5), 5V, or GND. */
  to: string;
  kind: WireKind;
  /** A part on the way, such as a resistor. */
  via?: string;
}

export interface Part {
  id: string;
  name: string;
  /** What it does in the safe, in one sentence. */
  role: string;
  /** How it does it, and why it is wired this way. */
  detail: string;
  connections: Connection[];
}

export const WIRE_COLORS: Record<WireKind, string> = {
  power: "#e0473a",
  ground: "#3b3f46",
  "keypad-row": "#e8902c",
  "keypad-column": "#8f6ad8",
  "i2c-data": "#e9c840",
  "i2c-clock": "#3fae6a",
  signal: "#5aa4e6",
};

export const WIRE_NAMES: Record<WireKind, string> = {
  power: "5 V",
  ground: "Ground",
  "keypad-row": "Keypad row",
  "keypad-column": "Keypad column",
  "i2c-data": "I2C data (SDA)",
  "i2c-clock": "I2C clock (SCL)",
  signal: "Signal",
};

export const PARTS: Part[] = [
  {
    id: "uno",
    name: "Arduino Uno R3",
    role: "The brain: it runs the sketch, reads every input, and drives every output.",
    detail:
      "An ATmega328P at 16 MHz with 32 KB of flash and 1 KB of EEPROM, where the PIN is kept. The safe needs 21 signals and the Uno has 20 pins, so D0 carries three that never clash, and D0 and D1, the USB serial pins, drive outputs: the sketch never uses Serial.",
    connections: [
      { pin: "5V", to: "5V", kind: "power" },
      { pin: "GND", to: "GND", kind: "ground" },
    ],
  },
  {
    id: "keypad",
    name: "4x4 membrane keypad",
    role: "Sixteen keys: digits for the PIN, A to change it, B for silent mode, C to delete, * to cancel, D to lock.",
    detail:
      "The Keypad library scans it as a grid: it drives one column at a time and reads which row answers, so 16 keys need only 8 pins. The bottom row is on D13, which leaves A3, an analog input, for the temperature sensor.",
    connections: [
      { pin: "R1", to: "A0", kind: "keypad-row" },
      { pin: "R2", to: "A1", kind: "keypad-row" },
      { pin: "R3", to: "A2", kind: "keypad-row" },
      { pin: "R4", to: "D13", kind: "keypad-row" },
      { pin: "C1", to: "D7", kind: "keypad-column" },
      { pin: "C2", to: "D6", kind: "keypad-column" },
      { pin: "C3", to: "D5", kind: "keypad-column" },
      { pin: "C4", to: "D4", kind: "keypad-column" },
    ],
  },
  {
    id: "lcd",
    name: "16x2 LCD with I2C backpack",
    role: "Two lines of sixteen characters: the prompt, the PIN as stars, messages, and the temperature.",
    detail:
      "A PCF8574 backpack at address 0x27 turns the LCD's sixteen pins into the two-wire I2C bus on A4 and A5, the Uno's fixed I2C pins. The sketch rewrites a line only when it changes, so the screen never flickers.",
    connections: [
      { pin: "VCC", to: "5V", kind: "power" },
      { pin: "GND", to: "GND", kind: "ground" },
      { pin: "SDA", to: "A4", kind: "i2c-data" },
      { pin: "SCL", to: "A5", kind: "i2c-clock" },
    ],
  },
  {
    id: "servo",
    name: "Micro servo",
    role: "The bolt: 0° holds the door shut, 90° lets it open.",
    detail:
      "The Servo library sends a pulse every 20 ms whose width sets the angle. It sits on D1, the serial transmit pin, which is free because the sketch never uses Serial. The sketch moves it only when the angle changes.",
    connections: [
      { pin: "Signal", to: "D1", kind: "signal" },
      { pin: "Power", to: "5V", kind: "power" },
      { pin: "Ground", to: "GND", kind: "ground" },
    ],
  },
  {
    id: "red-led",
    name: "Red LED",
    role: "Blinks with every key, stays on after a wrong PIN and through a lockout, and blinks once a second while the safe is left open.",
    detail:
      "A resistor in series keeps the current safe for the LED and the pin; 220 Ω gives about 14 mA from 5 V.",
    connections: [
      { pin: "Anode", to: "D2", kind: "signal", via: "220 Ω resistor" },
      { pin: "Cathode", to: "GND", kind: "ground" },
    ],
  },
  {
    id: "green-led",
    name: "Green LED",
    role: "On while the safe is open.",
    detail:
      "It means exactly what the interior light means, so the two share D0, each with its own path: the LED through a 220 Ω resistor, the bulb through its transistor.",
    connections: [
      { pin: "Anode", to: "D0", kind: "signal", via: "220 Ω resistor" },
      { pin: "Cathode", to: "GND", kind: "ground" },
    ],
  },
  {
    id: "tries-leds",
    name: "Three try LEDs",
    role: "One for each try left: they go out one by one with wrong PINs and come back with the right one.",
    detail:
      "The count is saved in EEPROM after every wrong PIN, so switching the safe off and on cannot hand back the tries. After the third, the keypad locks for a minute.",
    connections: [
      { pin: "Try 1", to: "D10", kind: "signal", via: "220 Ω resistor" },
      { pin: "Try 2", to: "D11", kind: "signal", via: "220 Ω resistor" },
      { pin: "Try 3", to: "D12", kind: "signal", via: "220 Ω resistor" },
      { pin: "Cathodes", to: "GND", kind: "ground" },
    ],
  },
  {
    id: "buzzer",
    name: "Piezo buzzer",
    role: "Every sound: a click per key, a chime when the safe opens, a low tone for a wrong PIN, and an alarm when it is left open.",
    detail:
      "tone() makes a square wave at the note's frequency on D8. The sounds wait in a short queue and play one after another, so the sketch never pauses for them; B turns them all off.",
    connections: [
      { pin: "+", to: "D8", kind: "signal" },
      { pin: "−", to: "GND", kind: "ground" },
    ],
  },
  {
    id: "lock-button",
    name: "Lock button",
    role: "Locks an open safe, like the D key.",
    detail:
      "Pressing it connects D9 to 5 V. A 10 kΩ pull-down resistor holds D9 at LOW the rest of the time. The sketch ignores changes shorter than 30 ms, the bounce of the metal contacts.",
    connections: [
      { pin: "Leg 1", to: "5V", kind: "power" },
      { pin: "Leg 2", to: "D9", kind: "signal", via: "10 kΩ pull-down to GND" },
    ],
  },
  {
    id: "tmp36",
    name: "TMP36 temperature sensor",
    role: "The temperature inside the safe, shown when it opens.",
    detail:
      "Its output is 500 mV at 0 °C plus 10 mV for each degree. The Uno's converter reads 0 to 5 V in 1024 steps of about 4.9 mV, so the reading moves in half-degree steps. The sketch averages eight readings. It needs an analog pin, A3: analogRead() cannot read the digital pins.",
    connections: [
      { pin: "+Vs", to: "5V", kind: "power" },
      { pin: "Vout", to: "A3", kind: "signal" },
      { pin: "GND", to: "GND", kind: "ground" },
    ],
  },
  {
    id: "light",
    name: "Interior light",
    role: "Lights the inside while the safe is open.",
    detail:
      "A pin can supply only about 20 mA, so an NPN transistor switches the bulb's current: D0 drives its base through a 1 kΩ resistor. D0 is the serial receive pin, free because the sketch never uses Serial; unplug its wire while uploading a sketch.",
    connections: [
      { pin: "Base", to: "D0", kind: "signal", via: "1 kΩ resistor" },
      { pin: "Bulb", to: "5V", kind: "power" },
      { pin: "Emitter", to: "GND", kind: "ground" },
    ],
  },
  {
    id: "distance",
    name: "HC-SR04 distance sensor",
    role: "Tells the safe someone is there: within 80 cm the screen and keypad wake, and 3 seconds after they leave both sleep, or an open safe sounds its alarm.",
    detail:
      "A 10 µs pulse on TRIG sends a burst of 40 kHz sound, and ECHO stays high until it comes back: 58 µs for every centimeter. TRIG shares D0 with the light, so every 100 ms the sketch sends a 10 µs pulse up while D0 is low, or a 10 µs dip down while it is high. ECHO is on D3, interrupt INT1, so the echo is timed in the background.",
    connections: [
      { pin: "VCC", to: "5V", kind: "power" },
      { pin: "TRIG", to: "D0", kind: "signal" },
      { pin: "ECHO", to: "D3", kind: "signal" },
      { pin: "GND", to: "GND", kind: "ground" },
    ],
  },
];

/** The part with this id. */
export function part(id: string): Part | undefined {
  return PARTS.find((p) => p.id === id);
}

/** Arduino pin names in board order, for the pin table. */
export const ARDUINO_PINS = [
  ...Array.from({ length: 14 }, (_, i) => `D${i}`),
  ...Array.from({ length: 6 }, (_, i) => `A${i}`),
];

/** The parts on each Arduino pin (D0 has three, and A4 and A5 both go to the LCD). */
export function pinUse(): Map<string, Part[]> {
  const uses = new Map<string, Part[]>();
  for (const p of PARTS)
    for (const c of p.connections)
      if (ARDUINO_PINS.includes(c.to))
        uses.set(c.to, [...(uses.get(c.to) ?? []), p]);
  return uses;
}

/** The one pin that several parts share: the "safe open" line. */
export const SHARED_PIN = "D0";
