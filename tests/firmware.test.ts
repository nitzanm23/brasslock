/**
 * BrassLock: firmware tests.
 *
 * The compiled firmware (src/firmware/brasslock.wasm), driven the way a person would drive the safe
 * and checked by what it shows: the LCD lines, LEDs, servo, and sounds. The same C++ runs on the
 * Arduino, so these are the safe's own rules: opening, the three tries and the lockout, changing
 * the PIN, silent mode, timeouts, the open-door reminder, the temperature, the screen that wakes
 * for someone nearby, and saved settings that survive a restart and reject a damaged record.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, test } from "vitest";

import {
  Device,
  EEPROM_KEY,
  tmp36Reading,
  type DeviceOptions,
} from "../src/firmware/device.ts";
import { lineText } from "../src/firmware/lcd.ts";

const wasm = new WebAssembly.Module(
  readFileSync(new URL("../src/firmware/brasslock.wasm", import.meta.url)),
);

// --- A safe on the bench ---
let time = 0;
let tones: string[] = [];
let storage: Map<string, string>;

const store = () => ({
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => void storage.set(key, value),
  removeItem: (key: string) => void storage.delete(key),
});

async function safe(options: DeviceOptions = {}) {
  return Device.create(wasm, {
    storage: store(),
    clock: () => time,
    onTone: (hz, ms) => tones.push(`${hz}/${ms}`),
    ...options,
  });
}

/** The LCD as two trimmed lines. */
function screen(device: Device): [string, string] {
  const { lcd, customChars } = device.update();
  return [
    lineText(lcd[0], customChars).trim(),
    lineText(lcd[1], customChars).trim(),
  ];
}

/** Presses keys one after another, 200 ms apart. */
function press(device: Device, keys: string) {
  for (const key of keys) {
    time += 200;
    device.key(key);
  }
}

/** Waits, running the loop as the board would. */
function wait(device: Device, ms: number) {
  const end = time + ms;
  while (time < end) {
    time = Math.min(end, time + 250);
    device.update();
  }
}

beforeEach(() => {
  time = 0;
  tones = [];
  storage = new Map();
});

// --- Opening and locking ---
test("a new safe asks for its PIN and opens with 1234", async () => {
  const device = await safe();
  assert.deepEqual(screen(device), ["Enter your PIN", "_ _ _ _"]);
  press(device, "12");
  assert.deepEqual(screen(device), ["Enter your PIN", "* * _ _"]);

  press(device, "34");
  wait(device, 100); // the chime follows the last key beep, as the board plays one sound at a time
  const open = device.update();
  // 22 °C reads as 21.7: the converter measures in steps of 4.9 mV, about half a degree.
  assert.deepEqual(screen(device), ["Safe open", "Inside 21.7°C"]);
  assert.equal(open.mode, "open");
  assert.equal(open.servo, 90);
  assert.equal(open.greenLed, true);
  assert.equal(open.light, true);
  // Four key beeps, then the opening chime.
  assert.deepEqual(tones.slice(-2), ["1000/60", "1500/400"]);
});

test("D or the lock button locks an open safe, and says so", async () => {
  const device = await safe();
  press(device, "1234D");
  assert.deepEqual(screen(device), ["Safe locked", "Bolt closed"]);
  assert.equal(device.update().servo, 0);
  wait(device, 2100);
  assert.deepEqual(screen(device), ["Enter your PIN", "_ _ _ _"]);

  press(device, "1234");
  device.lockButton();
  assert.equal(device.update().mode, "locked");
  // The button on a locked safe only explains.
  device.lockButton();
  assert.deepEqual(screen(device), ["Already locked", "Enter your PIN"]);
});

test("C deletes the last digit and * cancels", async () => {
  const device = await safe();
  press(device, "129C");
  assert.deepEqual(screen(device), ["Enter your PIN", "* * _ _"]);
  press(device, "34");
  assert.equal(device.update().mode, "open");

  press(device, "D");
  wait(device, 2100);
  press(device, "12*");
  assert.deepEqual(screen(device), ["Cancelled", ""]);
  wait(device, 2100);
  assert.deepEqual(screen(device), ["Enter your PIN", "_ _ _ _"]);
});

// --- Tries and the lockout ---
test("three wrong PINs lock the keypad for a minute, with a countdown", async () => {
  const device = await safe();
  press(device, "0000");
  assert.deepEqual(screen(device), ["Wrong PIN", "2 tries left"]);
  let shown = device.update();
  assert.equal(shown.redLed, true);
  assert.equal(shown.triesLit, 2);

  press(device, "1111");
  assert.deepEqual(screen(device), ["Wrong PIN", "1 try left"]);
  press(device, "2222");
  shown = device.update();
  assert.equal(shown.mode, "lockout");
  assert.equal(shown.triesLit, 0);
  assert.deepEqual(screen(device), ["Locked out", "Wait 60 s"]);

  // Keys do nothing during the lockout, even the right PIN.
  press(device, "1234");
  assert.equal(device.update().mode, "lockout");
  wait(device, 30_000);
  // 30.8 s gone: the countdown rounds the 29.2 left up, as a countdown should.
  assert.deepEqual(screen(device), ["Locked out", "Wait 30 s"]);
  wait(device, 30_000);
  shown = device.update();
  assert.equal(shown.mode, "locked");
  assert.equal(shown.triesLit, 3);
});

test("the right PIN after a wrong one restores all three tries", async () => {
  const device = await safe();
  press(device, "0000");
  wait(device, 2100);
  press(device, "1234");
  assert.equal(device.update().triesLit, 3);
});

test("pulling the plug does not end a lockout", async () => {
  await safe().then((device) => press(device, "000011112222"));
  // Power comes back: the saved failures put the safe straight back into a full lockout.
  const again = await safe();
  assert.equal(again.update().mode, "lockout");
  assert.deepEqual(screen(again), ["Locked out", "Wait 60 s"]);
});

// --- Changing the PIN ---
test("A changes the PIN: the current one first, then the new one twice", async () => {
  const device = await safe();
  press(device, "A");
  assert.deepEqual(screen(device), ["Current PIN", "_ _ _ _"]);
  press(device, "1234");
  assert.deepEqual(screen(device), ["New PIN", "_ _ _ _"]);
  press(device, "5678");
  assert.deepEqual(screen(device), ["Repeat new PIN", "_ _ _ _"]);
  press(device, "5678");
  assert.deepEqual(screen(device), ["PIN changed", "Saved"]);
  wait(device, 2100);

  press(device, "1234");
  assert.deepEqual(screen(device), ["Wrong PIN", "2 tries left"]);
  wait(device, 2100);
  press(device, "5678");
  assert.equal(device.update().mode, "open");
});

test("a PIN change keeps the old PIN when the two new ones differ", async () => {
  const device = await safe();
  press(device, "A12345678");
  press(device, "8765");
  assert.deepEqual(screen(device), ["PINs differ", "Nothing changed"]);
  wait(device, 2100);
  press(device, "1234");
  assert.equal(device.update().mode, "open");
});

test("a wrong current PIN counts as a failed try", async () => {
  const device = await safe();
  press(device, "A0000");
  assert.deepEqual(screen(device), ["Wrong PIN", "2 tries left"]);
});

test("half-typed input clears itself after 15 seconds", async () => {
  const device = await safe();
  press(device, "A12");
  wait(device, 15_000);
  assert.deepEqual(screen(device), ["Timed out", "Start again"]);
  wait(device, 2100);
  assert.equal(device.update().mode, "locked");
});

// --- Sound ---
test("B switches silent mode, which silences every sound", async () => {
  const device = await safe();
  press(device, "B");
  assert.deepEqual(screen(device), ["Silent mode", "B to switch"]);
  assert.equal(device.update().silent, true);
  tones = [];
  press(device, "0000");
  assert.deepEqual(tones, []);

  wait(device, 2100);
  press(device, "B");
  assert.deepEqual(screen(device), ["Sound on", "B to switch"]);
  assert.deepEqual(tones, ["1500/150"]);
});

// --- Left open ---
test("after five minutes open the safe reminds, every second, to close it", async () => {
  const device = await safe();
  press(device, "1234");
  wait(device, 299_000);
  assert.deepEqual(screen(device), ["Safe open", "Inside 21.7°C"]);
  tones = [];
  wait(device, 4000);
  assert.deepEqual(screen(device), ["Close the door", "Open 5 min"]);
  assert.ok(tones.filter((t) => t === "2000/100").length >= 3);
});

// --- Someone at the safe ---
test("the screen sleeps 3 seconds after everyone leaves and wakes within 80 cm", async () => {
  const device = await safe();
  assert.equal(device.update().backlight, true, "lit at power-on");
  device.setDistance(null);
  wait(device, 2800);
  assert.equal(device.update().backlight, true, "still lit before 3 s");
  wait(device, 400);
  const asleep = device.update();
  assert.equal(asleep.backlight, false, "dark after 3 s alone");
  assert.equal(asleep.present, false);
  assert.deepEqual(screen(device), ["Enter your PIN", "_ _ _ _"]);

  device.setDistance(150);
  wait(device, 500);
  assert.equal(
    device.update().backlight,
    false,
    "150 cm is passing by, not at the safe",
  );
  device.setDistance(60);
  wait(device, 200);
  assert.equal(device.update().backlight, true, "60 cm wakes it");
  assert.equal(device.update().present, true);
});

test("with nobody at the safe the keypad is off", async () => {
  const device = await safe();
  device.setDistance(null);
  wait(device, 4000);
  tones = [];
  press(device, "1234");
  const s = device.update();
  assert.equal(s.mode, "locked", "four keys from nobody open nothing");
  assert.equal(s.entered, 0);
  assert.equal(s.backlight, false, "and do not wake the screen");
  assert.deepEqual(tones, []);

  device.setDistance(40);
  wait(device, 200);
  press(device, "1234");
  assert.equal(device.update().mode, "open");
});

test("the lock button wakes a dark screen, so a failed sensor cannot keep the owner out", async () => {
  const device = await safe();
  device.setDistance(null);
  wait(device, 4000);
  device.lockButton();
  assert.equal(device.update().backlight, true);
  assert.deepEqual(
    screen(device),
    ["Enter your PIN", "_ _ _ _"],
    "waking is not a press: no Already locked",
  );
  press(device, "1234");
  assert.equal(device.update().mode, "open", "each key keeps the keypad on");
});

test("whoever leaves halfway loses what they typed", async () => {
  const device = await safe();
  press(device, "12");
  assert.equal(device.update().entered, 2);
  device.setDistance(null);
  wait(device, 3500);
  assert.equal(device.update().entered, 0);

  device.setDistance(40);
  wait(device, 200);
  press(device, "A1234");
  assert.deepEqual(screen(device), ["New PIN", "_ _ _ _"]);
  device.setDistance(null);
  wait(device, 3500);
  const s = device.update();
  assert.equal(s.mode, "locked", "a PIN change is dropped too");
  assert.equal(s.pin, "1234");
});

test("a safe left open raises an alarm until someone comes back", async () => {
  const device = await safe();
  press(device, "1234");
  wait(device, 100); // let the opening chime finish
  tones = [];
  device.setDistance(null);
  wait(device, 2800);
  assert.deepEqual(screen(device), ["Safe open", "Inside 21.7°C"]);
  assert.deepEqual(tones, [], "no alarm while they may still be there");

  wait(device, 400);
  const alarm = device.update();
  assert.deepEqual(screen(device), ["Safe left open", "Please lock it"]);
  assert.equal(alarm.backlight, true, "the screen stays lit to be read");
  assert.deepEqual(tones, ["2000/150", "1500/150"]);
  const red = new Set<boolean>();
  for (let i = 0; i < 8; i++) {
    wait(device, 250);
    red.add(device.update().redLed);
  }
  assert.deepEqual(red, new Set([true, false]), "the red LED blinks");
  wait(device, 2000);
  assert.equal(tones.length, 4, "and the alarm repeats every 4 seconds");

  device.setDistance(50);
  wait(device, 200);
  assert.deepEqual(screen(device), ["Safe open", "Inside 21.7°C"]);
  assert.equal(device.update().redLed, false);
});

test("the lock button locks a safe left open from anywhere", async () => {
  const device = await safe();
  press(device, "1234");
  device.setDistance(null);
  wait(device, 5000);
  device.lockButton();
  assert.equal(device.update().mode, "locked");
  assert.deepEqual(screen(device), ["Safe locked", "Bolt closed"]);
});

test("an open or locked-out safe keeps its screen lit", async () => {
  const device = await safe();
  press(device, "1234");
  device.setDistance(null);
  wait(device, 60000);
  const open = device.update();
  assert.equal(open.light, true);
  assert.equal(open.greenLed, true, "the green LED shares the light's pin");
  assert.equal(open.backlight, true);

  device.setDistance(50);
  wait(device, 200);
  press(device, "D");
  press(device, "000011112222");
  device.setDistance(null);
  wait(device, 30000);
  assert.equal(device.update().mode, "lockout");
  assert.equal(device.update().backlight, true);
});

test("the snapshot carries the PIN saved now", async () => {
  const device = await safe();
  assert.equal(device.update().pin, "1234");
  press(device, "A1234");
  press(device, "86418641");
  assert.equal(device.update().pin, "8641");
});

test("skipping ahead moves the firmware's clock", async () => {
  const device = await safe();
  press(device, "000011112222");
  device.skip(60_000);
  assert.equal(device.update().mode, "locked");
});

// --- Temperature ---
test("the temperature reads as a TMP36 does, in steps of the 10-bit converter", async () => {
  assert.equal(tmp36Reading(0), 102); // 500 mV
  assert.equal(tmp36Reading(25), 154); // 750 mV
  assert.equal(tmp36Reading(-60), 0);
  assert.equal(tmp36Reading(200), 512); // 2.5 V, half the range
  assert.equal(tmp36Reading(500), 1023); // beyond 5 V the reading stops at the top

  const device = await safe();
  press(device, "1234");
  device.setTemperature(25);
  assert.equal(screen(device)[1], "Inside 25.1°C");
  device.setTemperature(-5);
  assert.equal(screen(device)[1], "Inside -5.1°C");
});

// --- Saved settings ---
test("the PIN and silent mode are saved, and survive a restart", async () => {
  const first = await safe();
  press(first, "A123424682468B");
  assert.match(storage.get(EEPROM_KEY) ?? "", /^424c01/); // "BL", version 1

  const second = await safe();
  assert.equal(second.update().silent, true);
  press(second, "2468");
  assert.equal(second.update().mode, "open");
});

test("a damaged or foreign record is ignored: the factory PIN applies", async () => {
  const first = await safe();
  press(first, "A123424682468");
  const record = storage.get(EEPROM_KEY)!;

  // One bit off in the PIN: the checksum no longer matches.
  storage.set(
    EEPROM_KEY,
    record.replace(
      /^(.{6})(..)/,
      (_, head, b: string) =>
        head + (parseInt(b, 16) ^ 1).toString(16).padStart(2, "0"),
    ),
  );
  const damaged = await safe();
  press(damaged, "1234");
  assert.equal(damaged.update().mode, "open");

  for (const junk of ["not hex at all", "ffffffffffffffffffff", ""]) {
    storage.set(EEPROM_KEY, junk);
    const device = await safe();
    press(device, "1234");
    assert.equal(device.update().mode, "open");
  }
});

test("a factory reset clears the saved PIN", async () => {
  const device = await safe();
  press(device, "A123424682468");
  device.factoryReset();
  assert.equal(storage.has(EEPROM_KEY), false);
  press(device, "1234");
  assert.equal(device.update().mode, "open");
});

test("without storage the safe still works for the visit", async () => {
  const device = await safe({ storage: null });
  press(device, "A123424682468");
  wait(device, 2100);
  press(device, "2468");
  assert.equal(device.update().mode, "open");
});

// --- The screen ---
test("every line fits the 16 columns and keys outside the keypad are ignored", async () => {
  const device = await safe();
  device.key("x");
  device.key("12");
  assert.equal(device.update().entered, 0);
  for (const keys of [
    "",
    "0000",
    "A",
    "A1234",
    "A12345678",
    "B",
    "1234",
    "1234D",
  ]) {
    press(device, keys);
    const { lcd } = device.update();
    assert.equal(lcd[0].length, 16);
    assert.equal(lcd[1].length, 16);
  }
});
