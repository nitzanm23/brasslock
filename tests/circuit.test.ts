/**
 * BrassLock: circuit tests.
 *
 * The circuit the page explains must be the circuit the firmware drives: every Arduino pin in
 * src/circuit/parts.ts is checked against firmware/brasslock/pins.h, all 20 of the Uno's pins are
 * used, each by one part except the shared "safe open" line on D0, and the one-file sketch for
 * Tinkercad is what the build script makes from the current sources.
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
import { singleFile } from "../scripts/build-firmware.mjs";

const pinsHeader = readFileSync(
  new URL("../firmware/brasslock/pins.h", import.meta.url),
  "utf8",
);

/** A pin constant from pins.h, as the board name (17 is A3). */
function boardName(number: number): string {
  return number < 14 ? `D${number}` : `A${number - 14}`;
}

function header(name: string): string[] {
  const match = pinsHeader.match(
    new RegExp(`const uint8_t ${name}(?:\\[\\d\\])? = \\{?([\\d, ]+)\\}?;`),
  );
  assert.ok(match, `${name} is in pins.h`);
  return match[1]!.split(",").map((n) => boardName(Number(n.trim())));
}

/** Where a part's pin goes, by its printed name. */
function wired(id: string, pin: string): string | undefined {
  return part(id)?.connections.find((c) => c.pin === pin)?.to;
}

test("every Arduino pin in the circuit matches pins.h", () => {
  const expected: [string, string, string][] = [
    ["light", "Base", header("openLine")[0]!],
    ["green-led", "Anode", header("openLine")[0]!],
    ["distance", "TRIG", header("openLine")[0]!],
    ["distance", "ECHO", header("distanceEcho")[0]!],
    ["servo", "Signal", header("servo")[0]!],
    ["red-led", "Anode", header("redLed")[0]!],
    ["buzzer", "+", header("buzzer")[0]!],
    ["lock-button", "Leg 2", header("lockButton")[0]!],
    ["tmp36", "Vout", header("temperature")[0]!],
  ];
  header("triesLeds").forEach((pin, i) =>
    expected.push(["tries-leds", `Try ${i + 1}`, pin]),
  );
  header("keypadRows").forEach((pin, i) =>
    expected.push(["keypad", `R${i + 1}`, pin]),
  );
  header("keypadCols").forEach((pin, i) =>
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

test("the Tinkercad sketch is up to date with firmware/", () => {
  const committed = readFileSync(
    new URL("../tinkercad/brasslock/brasslock.ino", import.meta.url),
    "utf8",
  );
  assert.equal(
    committed,
    singleFile(),
    "Run npm run build:firmware and commit tinkercad/brasslock/brasslock.ino",
  );
  // One file: no local includes left, each header inlined once
  assert.doesNotMatch(committed, /#include "/);
  // Tinkercad rejects any header that is not one of its libraries ("invalid header file")
  const headers = [...committed.matchAll(/^#include <(.+)>$/gm)].map(
    (m) => m[1],
  );
  assert.deepEqual(headers, [
    "EEPROM.h",
    "Keypad.h",
    "LiquidCrystal_I2C.h",
    "Servo.h",
    "Wire.h",
  ]);
  assert.equal(committed.match(/class Controller/g)?.length, 1);
});

test("the Tinkercad sketch survives Tinkercad's prototype generator", () => {
  // Tinkercad scans the sketch line by line and writes a prototype for every function body it
  // finds at the top of the file, before any of our types exist. Two shapes break that: a member
  // function with its body inside the class, and a free function whose signature names one of our
  // types. Both come back from Tinkercad as "invalid header file".
  const sketch = readFileSync(
    new URL("../tinkercad/brasslock/brasslock.ino", import.meta.url),
    "utf8",
  );
  const ours = [
    ...sketch.matchAll(/^\s*(?:enum class|struct|class)\s+(\w+)/gm),
  ].map((m) => m[1]!);
  assert.ok(ours.includes("Controller") && ours.includes("Frame"));
  const ourType = new RegExp(`\\b(${ours.join("|")})\\b`);
  const functionHead = /^\s*[\w:<>*&\s]+\([^;]*\)\s*(const\s*)?\{\s*(\/\/.*)?$/;
  const control = /^\s*(if|for|while|switch|else|do)\b/;

  const scopes: ("namespace" | "type" | "body")[] = [];
  const problems: string[] = [];
  sketch.split("\n").forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, "");
    const isFunction = functionHead.test(code) && !control.test(code);
    if (isFunction && scopes.at(-1) === "type") {
      problems.push(`${i + 1}: body inside a class: ${line.trim()}`);
    }
    const atTop = scopes.every((s) => s === "namespace");
    if (isFunction && atTop && !code.includes("::") && ourType.test(code)) {
      problems.push(`${i + 1}: free function using our type: ${line.trim()}`);
    }
    for (const ch of code) {
      if (ch === "{") {
        if (isFunction || code.includes("}")) scopes.push("body");
        else if (/^\s*namespace\b/.test(code)) scopes.push("namespace");
        else if (/^\s*(struct|class|enum class)\b/.test(code))
          scopes.push("type");
        else scopes.push("body");
      } else if (ch === "}") {
        scopes.pop();
      }
    }
  });
  assert.deepEqual(problems, []);
});
