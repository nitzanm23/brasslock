/**
 * BrassLock: the device panel.
 *
 * The safe's front, as page controls: the LCD (drawn dot by dot, with its text announced to screen
 * readers), the five LEDs, the 4x4 keypad, and the lock button, plus the bench tools that stand in
 * for the world around the safe: someone walking up to it, the temperature inside, and time
 * passing. The keyboard works too: digits, A to D, * and #, with Backspace for C and Escape for *.
 * The panel only reports presses and shows snapshots. The firmware decides everything.
 */

import { KEYS, SENSOR_RANGE_CM, type Snapshot } from "../firmware/device";
import { drawLcd, lcdStyle, lineText } from "../firmware/lcd";

export interface PanelEvents {
  key(key: string): void;
  lockButton(): void;
  /** Centimeters from the safe, or null for nobody in the sensor's range. */
  distance(cm: number | null): void;
  temperature(celsius: number): void;
  skip(): void;
  speaker(on: boolean): void;
  reset(): void;
}

export interface Panel {
  show(snapshot: Snapshot): void;
}

/** What the command keys do, printed under the key. */
const COMMANDS: Record<string, string> = {
  A: "Change PIN",
  B: "Sound",
  C: "Delete",
  D: "Lock",
  "*": "Cancel",
};

const ENTRY_MODES = new Set([
  "locked",
  "current-pin",
  "new-pin",
  "confirm-pin",
]);

/** Connects the panel already in the page to `events` and returns what draws on it. */
export function createPanel(doc: Document, events: PanelEvents): Panel {
  const $ = <T extends HTMLElement>(selector: string) =>
    doc.querySelector<T>(selector)!;
  const canvas = $<HTMLCanvasElement>("#lcd");
  const ctx = canvas.getContext("2d");
  const lcdText = $("#lcd-text");
  const keypad = $("#keypad");
  const triesLabel = $("#tries-label");
  const leds = {
    red: $('[data-led="red"]'),
    green: $('[data-led="green"]'),
    tries: [...doc.querySelectorAll<HTMLElement>('[data-led="try"]')],
  };

  // --- Keypad ---
  const keys = new Map<string, HTMLButtonElement>();
  for (const key of KEYS) {
    const button = doc.createElement("button");
    button.type = "button";
    button.className = /[0-9]/.test(key) ? "key" : "key key-command";
    button.dataset.key = key;
    button.textContent = key;
    const command = COMMANDS[key];
    if (command) {
      // The visible text is the name ("A Change PIN"), so voice control users can say what they
      // see. The leading space separates the words for screen readers and collapses on screen.
      const caption = doc.createElement("small");
      caption.textContent = ` ${command}`;
      button.append(caption);
    } else if (key === "#") {
      button.setAttribute("aria-label", "Hash");
    }
    button.addEventListener("click", () => {
      if (button.getAttribute("aria-disabled") !== "true") events.key(key);
    });
    keys.set(key, button);
    keypad.append(button);
  }

  // A physical key flashes its button on screen, so typing feels like pressing the keypad.
  doc.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
    // Keys typed into a form field belong to that field.
    const target = event.target;
    if (target instanceof Element && target.closest("input, textarea, select"))
      return;
    const key =
      event.key === "Backspace" || event.key === "Delete"
        ? "C"
        : event.key === "Escape"
          ? "*"
          : event.key.toUpperCase();
    const button = keys.get(key);
    if (!button) return;
    event.preventDefault();
    if (button.getAttribute("aria-disabled") === "true") return;
    button.dataset.pressed = "";
    setTimeout(() => delete button.dataset.pressed, 120);
    events.key(key);
  });

  $("#lock-button").addEventListener("click", () => events.lockButton());

  // --- Bench tools ---
  const distance = $<HTMLInputElement>("#distance");
  const distanceValue = $<HTMLOutputElement>("#distance-value");
  const moveTo = (cm: number) => {
    const inRange = cm <= SENSOR_RANGE_CM;
    distanceValue.value = inRange ? `${cm} cm away` : "Nobody in range";
    events.distance(inRange ? cm : null);
  };
  distance.addEventListener("input", () => moveTo(Number(distance.value)));

  // With nobody at the safe the keypad is off. This brings the visitor back within reach.
  const away = $<HTMLParagraphElement>("#away");
  $("#step-up").addEventListener("click", () => {
    distance.value = "50";
    moveTo(50);
  });
  const temperature = $<HTMLInputElement>("#temperature");
  const temperatureValue = $<HTMLOutputElement>("#temperature-value");
  temperature.addEventListener("input", () => {
    const celsius = Number(temperature.value);
    temperatureValue.value = `${celsius} °C`;
    events.temperature(celsius);
  });
  $("#skip").addEventListener("click", () => events.skip());
  $("#reset").addEventListener("click", () => events.reset());
  const speaker = $<HTMLButtonElement>("#speaker");
  speaker.addEventListener("click", () => {
    const on = speaker.getAttribute("aria-pressed") !== "true";
    speaker.setAttribute("aria-pressed", String(on));
    events.speaker(on);
  });

  // --- Showing a snapshot ---
  let lastLcd = "";
  let lastAnnounced = "";
  let lastPin = "";
  const pins = [...doc.querySelectorAll<HTMLElement>("[data-pin]")];

  return {
    show(s) {
      const text = [
        lineText(s.lcd[0], s.customChars),
        lineText(s.lcd[1], s.customChars),
      ];
      const lcdKey = `${text.join("\n")}|${+s.backlight}`;
      if (lcdKey !== lastLcd && ctx) {
        drawLcd(
          ctx,
          s.lcd,
          canvas.width,
          canvas.height,
          lcdStyle(s.backlight),
          s.customChars,
        );
        lastLcd = lcdKey;
      }

      canvas.parentElement?.toggleAttribute("data-asleep", !s.backlight);

      // Screen readers hear words, not "star star underscore underscore".
      const first = text[0]!.trim();
      const announced = !s.backlight
        ? "The screen is asleep until someone comes near."
        : ENTRY_MODES.has(s.mode) && s.message === "none"
          ? `${first}. ${s.entered} of 4 digits entered.`
          : `${first}. ${text[1]!.trim()}`;
      if (announced !== lastAnnounced) {
        lcdText.textContent = announced;
        lastAnnounced = announced;
      }

      // The hint follows the PIN saved in the firmware's EEPROM, so a changed PIN shows here.
      if (s.pin !== lastPin) {
        for (const element of pins) element.textContent = s.pin;
        lastPin = s.pin;
      }

      toggle(leds.red, s.redLed);
      toggle(leds.green, s.greenLed);
      leds.tries.forEach((led, i) => toggle(led, i < s.triesLit));
      triesLabel.textContent =
        s.mode === "lockout"
          ? `Locked for ${s.lockoutLeft} s`
          : s.triesLeft === 1
            ? "1 try left"
            : `${s.triesLeft} tries left`;

      // The keypad is off in a lockout, and while nobody is at the safe.
      const off = String(s.mode === "lockout" || !s.present);
      for (const button of keys.values())
        if (button.getAttribute("aria-disabled") !== off)
          button.setAttribute("aria-disabled", off);
      if (away.hidden !== s.present) away.hidden = s.present;
    },
  };
}

function toggle(element: HTMLElement, on: boolean) {
  if (on) element.dataset.on = "";
  else delete element.dataset.on;
}
