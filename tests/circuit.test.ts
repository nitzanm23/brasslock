/**
 * BrassLock: circuit tests.
 *
 * The circuit the page explains must be the circuit the sketch drives: every Arduino pin in
 * src/circuit/parts.ts is checked against the pin constants in firmware/brasslock/brasslock.ino,
 * all 20 of the Uno's pins are used, each by one part except the shared "safe open" line on D0, and
 * the sketch stays one file that Tinkercad accepts as it is.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";

import {
  ARDUINO_PINS,
  PARTS,
  SHARED_PIN,
  part,
  pinUse,
} from "../src/circuit/parts.ts";

const sketch = readFileSync(
  new URL("../firmware/brasslock/brasslock.ino", import.meta.url),
  "utf8",
);

/** A pin as the board names it: 3 is D3, 17 and A3 are both A3. */
function boardName(pin: string): string {
  if (pin.startsWith("A")) return pin;
  const number = Number(pin);
  return number < 14 ? `D${number}` : `A${number - 14}`;
}

/** The board pins of a pin constant or array in the sketch, such as PIN_SERVO or rowPins. */
function sketchPins(name: string): string[] {
  const match = sketch.match(
    new RegExp(`byte ${name}(?:\\[\\d\\])? = \\{?([\\w, ]+)\\}?;`),
  );
  assert.ok(match, `${name} is in the sketch`);
  return match[1]!.split(",").map((pin) => boardName(pin.trim()));
}

/** Where a part's pin goes, by its printed name. */
function wired(id: string, pin: string): string | undefined {
  return part(id)?.connections.find((c) => c.pin === pin)?.to;
}

test("every Arduino pin in the circuit matches the sketch", () => {
  const expected: [string, string, string][] = [
    ["light", "Base", sketchPins("PIN_OPEN_LINE")[0]!],
    ["green-led", "Anode", sketchPins("PIN_OPEN_LINE")[0]!],
    ["distance", "TRIG", sketchPins("PIN_OPEN_LINE")[0]!],
    ["distance", "ECHO", sketchPins("PIN_ECHO")[0]!],
    ["servo", "Signal", sketchPins("PIN_SERVO")[0]!],
    ["red-led", "Anode", sketchPins("PIN_RED_LED")[0]!],
    ["buzzer", "+", sketchPins("PIN_BUZZER")[0]!],
    ["lock-button", "Leg 2", sketchPins("PIN_LOCK_BUTTON")[0]!],
    ["tmp36", "Vout", sketchPins("PIN_TEMPERATURE")[0]!],
  ];
  sketchPins("PIN_TRIES_LEDS").forEach((pin, i) =>
    expected.push(["tries-leds", `Try ${i + 1}`, pin]),
  );
  sketchPins("rowPins").forEach((pin, i) =>
    expected.push(["keypad", `R${i + 1}`, pin]),
  );
  sketchPins("colPins").forEach((pin, i) =>
    expected.push(["keypad", `C${i + 1}`, pin]),
  );
  for (const [id, pin, board] of expected)
    assert.equal(wired(id, pin), board, `${id} ${pin}`);
});

test("all 20 pins are used, and only D0 is shared", () => {
  const uses = pinUse();
  assert.deepEqual([...uses.keys()].sort(), [...ARDUINO_PINS].sort());
  for (const [pin, parts] of uses) {
    const ids = parts.map((p) => p.id);
    if (pin === SHARED_PIN)
      assert.deepEqual(ids.sort(), ["distance", "green-led", "light"]);
    else if (pin === "A4" || pin === "A5") assert.deepEqual(ids, ["lcd"]);
    else assert.equal(ids.length, 1, `${pin}: ${ids.join(", ")}`);
  }
});

test("every connection goes to a real pin or rail, and every part is explained", () => {
  for (const p of PARTS) {
    assert.ok(p.role.length > 20 && p.detail.length > 40, p.id);
    for (const c of p.connections)
      assert.ok(
        ARDUINO_PINS.includes(c.to) || c.to === "5V" || c.to === "GND",
        `${p.id} ${c.pin} -> ${c.to}`,
      );
  }
});

test("the sketch is one file that Tinkercad accepts as it is", () => {
  // Tinkercad's editor holds one file and rejects any header that is not one of its libraries
  // ("invalid header file").
  assert.doesNotMatch(sketch, /#include "/);
  const headers = [...sketch.matchAll(/^#include <(.+)>$/gm)].map((m) => m[1]);
  assert.deepEqual(headers, [
    "EEPROM.h",
    "Keypad.h",
    "LiquidCrystal_I2C.h",
    "Servo.h",
    "Wire.h",
  ]);
  // Tinkercad writes a prototype for every function at the top of the file, before anything else,
  // so a function that names a type of the sketch's own fails there. The sketch declares none.
  const code = sketch.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(
    code,
    /\b(struct|class|enum|typedef|namespace|template)\b/,
  );
});
