/**
 * BrassLock: entry point.
 *
 * Starts the firmware, connects the device panel and the circuit views to it, and runs the loop:
 * on every frame the firmware runs one pass and the page shows what it says. The 3D stage is the
 * heaviest work on the page, so it loads, in its own chunk, at the first sign of a visitor (a
 * pointer, touch, key, scroll, or focus). Until then a render of the same safe holds the stage and
 * the panel already runs it. Without WebGL the panel alone runs the safe. The masthead's Menu
 * button folds the links to the story on narrow screens (ui/menu.ts).
 */

import "@fontsource/zilla-slab/latin-600.css";
import "@fontsource-variable/atkinson-hyperlegible-next/wght.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/bench.css";
import "./styles/story.css";

import wasmUrl from "./firmware/brasslock.wasm?url";
import { createBuzzer } from "./audio/buzzer";
import { Device, type Snapshot } from "./firmware/device";
import { createCircuitUi } from "./ui/circuit";
import { startMenu } from "./ui/menu";
import { createPanel } from "./ui/panel";
import type { Stage, View } from "./scene/stage";

const stageHost = document.querySelector<HTMLElement>("#stage")!;
const stageNote = document.querySelector<HTMLElement>("#stage-note")!;
document
  .querySelector("#reset-view")
  ?.addEventListener("click", () => stage?.resetView());
document.querySelector("[data-year]")!.textContent = String(
  new Date().getFullYear(),
);

const buzzer = createBuzzer();
let stage: Stage | null = null;
let view: View = "safe";
let selected: string | null = null;
/** Set once the firmware runs: the keypad and the lock button, from the panel or the 3D safe. */
let pressKey: (key: string) => void = () => {};
let lockButton: () => void = () => {};

// --- The circuit in words ---
const circuitUi = createCircuitUi(document, (id) => select(id));

function select(id: string | null) {
  selected = id;
  circuitUi.select(id);
  stage?.select(id);
}

// --- Views ---
function setView(next: View, focusStage = false) {
  view = next;
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    ".view-switch [data-view]",
  ))
    button.setAttribute("aria-pressed", String(button.dataset.view === next));
  circuitUi.setVisible(next === "circuit");
  if (next === "circuit") select(selected);
  stage?.setView(next);
  if (focusStage)
    stageHost.scrollIntoView({ behavior: "smooth", block: "center" });
}

for (const button of document.querySelectorAll<HTMLButtonElement>(
  "[data-view]",
))
  button.addEventListener("click", () =>
    setView(button.dataset.view as View, !button.closest(".view-switch")),
  );

// --- The firmware ---
async function start() {
  const device = await Device.fetch(wasmUrl, {
    onTone: (hz, ms) => {
      buzzer.play(hz, ms);
      stage?.tone(ms);
    },
  });
  pressKey = (key) => {
    device.key(key);
    stage?.press(key);
  };
  lockButton = () => device.lockButton();
  const panel = createPanel(document, {
    key: (key) => pressKey(key),
    lockButton: () => lockButton(),
    distance: (cm) => device.setDistance(cm),
    temperature: (celsius) => device.setTemperature(celsius),
    skip: () => device.skip(60_000),
    speaker: (on) => buzzer.setEnabled(on),
    reset: () => device.factoryReset(),
  });

  // One pass of the firmware's loop per frame. The panel redraws only what changed.
  let last: Snapshot | null = null;
  const frame = () => {
    const snapshot = device.update();
    panel.show(snapshot);
    stage?.show(snapshot);
    last = snapshot;
    requestAnimationFrame(frame);
  };
  frame();
  return () => last;
}

// --- The 3D stage, after the first paint ---
async function loadStage(current: () => Snapshot | null) {
  try {
    const { createStage } = await import("./scene/stage");
    stage = await createStage(stageHost, {
      onPick: (id) => select(id),
      onKey: (key) => pressKey(key),
      onLockButton: () => lockButton(),
    });
    stage.setView(view);
    stage.select(selected);
    const snapshot = current();
    if (snapshot) stage.show(snapshot);
    stageHost.dataset.ready = "";
  } catch (error) {
    console.warn("3D view unavailable:", error);
    stageNote.textContent =
      "The 3D view needs WebGL, which this browser has turned off. The controls beside it still run the safe.";
  }
}

/** Runs `start` once, on the first pointer, touch, key, scroll, or focus anywhere on the page. */
function onFirstVisit(start: () => void) {
  const signs = [
    "pointermove",
    "pointerdown",
    "touchstart",
    "keydown",
    "wheel",
    "scroll",
    "focusin",
  ];
  const go = () => {
    for (const sign of signs) removeEventListener(sign, go, true);
    start();
  };
  for (const sign of signs)
    addEventListener(sign, go, { capture: true, passive: true });
}

start()
  .then((current) => onFirstVisit(() => void loadStage(current)))
  .catch((error) => {
    console.error(error);
    stageNote.textContent =
      "The safe's firmware could not start in this browser. Try a current version of Chrome, Firefox, Safari, or Edge.";
  });

const masthead = document.querySelector<HTMLElement>(".masthead");
if (masthead) startMenu(masthead, "(max-width: 960px)");
