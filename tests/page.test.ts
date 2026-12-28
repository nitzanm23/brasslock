// @vitest-environment happy-dom
/**
 * BrassLock: page tests.
 *
 * The real page (index.html) in a simulated browser, with the device panel driven by the compiled
 * firmware: keys on screen and on the keyboard, what screen readers hear from the LCD, the LEDs,
 * the keypad during a lockout, the PIN hint, the bench tools (the distance sensor among them), and
 * the circuit's parts list, inspector, and wiring table. The 3D stage is not loaded here. The panel
 * runs the safe without it.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, test } from "vitest";

import { PARTS } from "../src/circuit/parts.ts";
import { Device } from "../src/firmware/device.ts";
import { createCircuitUi } from "../src/ui/circuit.ts";
import { createPanel } from "../src/ui/panel.ts";

// Paths from the project root: in the simulated browser, URL is the browser's, not Node's.
const html = readFileSync(join(process.cwd(), "index.html"), "utf8");
const wasm = new WebAssembly.Module(
  readFileSync(join(process.cwd(), "src/firmware/brasslock.wasm")),
);

let time = 0;
let tones: string[] = [];

/** Loads the page's body and connects a fresh safe to the panel, as main.ts does. */
async function openPage() {
  // The body without its script: the test connects the parts itself, as main.ts would.
  document.body.innerHTML = html
    .slice(html.indexOf("<body>") + 6, html.indexOf("</body>"))
    .replace(/<script[\s\S]*?<\/script>/g, "");
  time = 0;
  tones = [];
  // Each page gets its own safe: panels from earlier tests keep listening to the document, and
  // must keep talking to their own.
  const safe = await Device.create(wasm, {
    storage: null,
    clock: () => time,
    onTone: (hz, ms) => tones.push(`${hz}/${ms}`),
  });
  const panel = createPanel(document, {
    key: (key) => safe.key(key),
    lockButton: () => safe.lockButton(),
    distance: (cm) => safe.setDistance(cm),
    temperature: (celsius) => safe.setTemperature(celsius),
    skip: () => safe.skip(60_000),
    speaker: () => {},
    reset: () => safe.factoryReset(),
  });
  const refresh = () => panel.show(safe.update());
  refresh();
  return refresh;
}

const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const key = (name: string) => $<HTMLButtonElement>(`[data-key="${name}"]`);
const heard = () => $("#lcd-text").textContent;

function click(name: string, refresh: () => void) {
  time += 200;
  key(name).click();
  refresh();
}

beforeEach(() => {
  document.body.innerHTML = "";
});

// --- The keypad ---
test("the keypad has all sixteen keys, with names for the command keys", async () => {
  await openPage();
  const keys = [...document.querySelectorAll<HTMLButtonElement>(".key")];
  assert.equal(keys.length, 16);
  // Command keys are named by their visible text.
  assert.equal(key("A").textContent, "A Change PIN");
  assert.equal(key("D").textContent, "D Lock");
  assert.equal(key("A").hasAttribute("aria-label"), false);
  assert.equal(key("#").getAttribute("aria-label"), "Hash");
  assert.equal(key("*").textContent, "* Cancel");
});

test("pressing 1234 opens the safe, and screen readers hear words, not stars", async () => {
  const refresh = await openPage();
  assert.equal(heard(), "Enter your PIN. 0 of 4 digits entered.");
  click("1", refresh);
  click("2", refresh);
  assert.equal(heard(), "Enter your PIN. 2 of 4 digits entered.");
  click("3", refresh);
  click("4", refresh);
  assert.equal(heard(), "Safe open. Inside 21.7°C");
  assert.ok($('[data-led="green"]').hasAttribute("data-on"));
  time += 100; // the chime follows the last key beep, as the board plays one sound at a time
  refresh();
  assert.ok(tones.includes("1500/400"));
});

test("the keyboard works like the keypad: digits, Backspace for C, Escape for *", async () => {
  const refresh = await openPage();
  const type = (name: string) => {
    time += 200;
    document.dispatchEvent(
      new KeyboardEvent("keydown", { key: name, bubbles: true }),
    );
    refresh();
  };
  type("1");
  type("9");
  type("Backspace");
  assert.equal(heard(), "Enter your PIN. 1 of 4 digits entered.");
  type("Escape");
  assert.match(heard() ?? "", /^Cancelled/);
  // Keys typed into the temperature slider stay with the slider.
  time += 2500;
  refresh();
  $<HTMLInputElement>("#temperature").dispatchEvent(
    new KeyboardEvent("keydown", { key: "5", bubbles: true }),
  );
  refresh();
  assert.equal(heard(), "Enter your PIN. 0 of 4 digits entered.");
});

test("wrong PINs put out the try LEDs, then the keypad waits out the lockout", async () => {
  const refresh = await openPage();
  for (const digit of "0000") click(digit, refresh);
  assert.equal($("#tries-label").textContent, "2 tries left");
  assert.equal(
    document.querySelectorAll('[data-led="try"][data-on]').length,
    2,
  );
  assert.ok($('[data-led="red"]').hasAttribute("data-on"));

  for (const digit of "11112222") click(digit, refresh);
  assert.equal($("#tries-label").textContent, "Locked for 60 s");
  assert.equal(key("1").getAttribute("aria-disabled"), "true");
  assert.equal(heard(), "Locked out. Wait 60 s");

  $<HTMLButtonElement>("#skip").click();
  refresh();
  assert.equal($("#tries-label").textContent, "3 tries left");
  assert.equal(key("1").getAttribute("aria-disabled"), "false");
});

test("the lock button locks an open safe", async () => {
  const refresh = await openPage();
  for (const digit of "1234") click(digit, refresh);
  $<HTMLButtonElement>("#lock-button").click();
  refresh();
  assert.equal(heard(), "Safe locked. Bolt closed");
});

test("the temperature slider changes what the sensor reads", async () => {
  const refresh = await openPage();
  for (const digit of "1234") click(digit, refresh);
  const slider = $<HTMLInputElement>("#temperature");
  assert.equal($("label[for=temperature]").textContent, "Inside temperature");
  slider.value = "30";
  slider.dispatchEvent(new Event("input", { bubbles: true }));
  refresh();
  assert.equal($("#temperature-value").textContent, "30 °C");
  // 30 °C lands exactly on a step of the converter: 164 x 4.88 mV = 800 mV.
  assert.equal(heard(), "Safe open. Inside 30.0°C");
});

test("the distance slider wakes and sleeps the screen", async () => {
  const refresh = await openPage();
  const slider = $<HTMLInputElement>("#distance");
  assert.equal($("label[for=distance]").textContent, "Someone at the safe");
  slider.value = "420";
  slider.dispatchEvent(new Event("input", { bubbles: true }));
  assert.equal($("#distance-value").textContent, "Nobody in range");
  time += 21_000;
  refresh();
  assert.match(heard(), /asleep/);
  assert.equal($(".lcd").hasAttribute("data-asleep"), true);

  slider.value = "40";
  slider.dispatchEvent(new Event("input", { bubbles: true }));
  time += 200; // the sketch measures the distance every 100 ms
  refresh();
  assert.equal($("#distance-value").textContent, "40 cm away");
  assert.equal(heard(), "Enter your PIN. 0 of 4 digits entered.");
  assert.equal($(".lcd").hasAttribute("data-asleep"), false);
});

test("with nobody at the safe the keypad is off, and Step up brings the visitor back", async () => {
  const refresh = await openPage();
  assert.equal($("#away").hidden, true);
  const slider = $<HTMLInputElement>("#distance");
  slider.value = "420";
  slider.dispatchEvent(new Event("input", { bubbles: true }));
  time += 4000;
  refresh();
  assert.equal($("#away").hidden, false);
  assert.equal(key("1").getAttribute("aria-disabled"), "true");
  click("1", refresh);
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "2" }));
  refresh();
  assert.equal(heard(), "The screen is asleep until someone comes near.");

  $("#step-up").click();
  time += 200; // the sketch measures the distance every 100 ms
  refresh();
  assert.equal($("#away").hidden, true);
  assert.equal(slider.value, "50");
  assert.equal($("#distance-value").textContent, "50 cm away");
  assert.equal(key("1").getAttribute("aria-disabled"), "false");
  for (const digit of "1234") click(digit, refresh);
  assert.equal(heard(), "Safe open. Inside 21.7°C");
});

test("the PIN hint follows a changed PIN", async () => {
  const refresh = await openPage();
  const hints = () =>
    [...document.querySelectorAll("[data-pin]")].map((e) => e.textContent);
  assert.deepEqual(hints(), ["1234", "1234"]);
  for (const digit of "A123486418641") click(digit, refresh);
  assert.deepEqual(hints(), ["8641", "8641"]);
});

test("the speaker switch reports its state", async () => {
  await openPage();
  const speaker = $<HTMLButtonElement>("#speaker");
  speaker.click();
  assert.equal(speaker.getAttribute("aria-pressed"), "false");
  speaker.click();
  assert.equal(speaker.getAttribute("aria-pressed"), "true");
});

// --- The circuit ---
test("the circuit view lists every part, explains the chosen one, and returns to the whole", async () => {
  await openPage();
  let chosen: string | null = "";
  const ui = createCircuitUi(document, (id) => (chosen = id));
  ui.setVisible(true);
  ui.select(null);
  assert.equal($("#inspector h2").textContent, "The circuit");

  const buttons = [
    ...document.querySelectorAll<HTMLButtonElement>("#parts button"),
  ];
  assert.equal(buttons.length, PARTS.length + 1);
  assert.equal(buttons[0]!.textContent, "Whole circuit");
  assert.equal(buttons[0]!.getAttribute("aria-pressed"), "true");
  buttons.find((b) => b.textContent === "TMP36 temperature sensor")!.click();
  assert.equal(chosen, "tmp36");

  ui.select("tmp36");
  assert.equal($("#inspector h2").textContent, "TMP36 temperature sensor");
  const pins = [...document.querySelectorAll("#inspector .pin-list li")].map(
    (li) => li.textContent?.replace(/\s+/g, " ").trim(),
  );
  assert.deepEqual(pins, ["+Vs→ 5V rail", "Vout→ A3", "GND→ ground rail"]);
  assert.equal(
    buttons.find((b) => b.getAttribute("aria-pressed") === "true")?.textContent,
    "TMP36 temperature sensor",
  );

  // Back to the overview.
  buttons[0]!.click();
  assert.equal(chosen, null);
  ui.select(null);
  assert.equal($("#inspector h2").textContent, "The circuit");
  assert.equal(buttons[0]!.getAttribute("aria-pressed"), "true");
  assert.equal(
    buttons.filter((b) => b.getAttribute("aria-pressed") === "true").length,
    1,
  );

  ui.setVisible(false);
  assert.equal($("#inspector").hidden, true);
  assert.equal($("#parts").hidden, true);
});

test("the Build it table has a row for every part with all its connections", async () => {
  await openPage();
  createCircuitUi(document, () => {});
  const rows = document.querySelectorAll("#wiring tbody tr");
  assert.equal(rows.length, PARTS.length);
  const keypad = [...rows].find(
    (row) => row.querySelector("th")?.textContent === "4x4 membrane keypad",
  );
  assert.equal(keypad?.querySelectorAll("li").length, 8);
  assert.match(keypad?.textContent ?? "", /R4 → D13/);
});

// --- The page ---
test("the page names itself, describes itself, and points to its own address", () => {
  // Read the head as a document, so formatting changes do not break the checks.
  const head = new DOMParser().parseFromString(html, "text/html");
  const meta = (selector: string) =>
    head.querySelector(selector)?.getAttribute("content");
  const site = "https://nitzanm23.github.io/brasslock/";
  assert.equal(head.title, "BrassLock | Open the Safe. Read the Circuit.");
  assert.equal(
    head.querySelector('link[rel="canonical"]')?.getAttribute("href"),
    site,
  );
  assert.equal(meta('meta[name="author"]'), "NM Dev · Nitzan Mizrachi");
  assert.equal(meta('meta[property="og:url"]'), site);
  assert.equal(meta('meta[property="og:image"]'), `${site}og-image.jpg`);
  // Every id the scripts look for is in the page, once.
  for (const id of [
    "lcd",
    "lcd-text",
    "keypad",
    "tries-label",
    "lock-button",
    "temperature",
    "skip",
    "speaker",
    "reset",
    "stage",
    "inspector",
    "parts",
    "wiring",
  ])
    assert.equal(html.match(new RegExp(`id="${id}"`, "g"))?.length, 1, id);
});

test("the source code link keeps its name where only its icon shows", async () => {
  await openPage();
  const link = document.querySelector<HTMLAnchorElement>(".source-link")!;
  assert.equal(
    link.getAttribute("href"),
    "https://github.com/nitzanm23/brasslock",
  );
  assert.equal(link.textContent?.trim(), "Source code");
  assert.equal(link.querySelector("svg")?.getAttribute("aria-hidden"), "true");
});
