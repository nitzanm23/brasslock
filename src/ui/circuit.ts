/**
 * BrassLock: the circuit, in words.
 *
 * The parts list over the stage, the inspector that explains the chosen part (its role, how it
 * works, and where each pin goes), and the wiring table in the Build it section. All of it comes
 * from the same parts table the 3D view draws.
 */

import {
  PARTS,
  WIRE_COLORS,
  WIRE_NAMES,
  part,
  type Part,
} from "../circuit/parts";

export interface CircuitUi {
  /** Shows the part in the inspector and marks it in the list, or the whole circuit for null. */
  select(id: string | null): void;
  setVisible(visible: boolean): void;
}

/** Fills the parts list and the wiring table. `onSelect` hears each choice (null: the whole). */
export function createCircuitUi(
  doc: Document,
  onSelect: (id: string | null) => void,
): CircuitUi {
  const inspector = doc.querySelector<HTMLElement>("#inspector")!;
  const list = doc.querySelector<HTMLElement>("#parts")!;

  // --- Parts list ---
  // The first entry is the whole circuit, so the overview is always one press away.
  const buttons = new Map<string | null, HTMLButtonElement>();
  for (const entry of [
    { id: null, name: "Whole circuit" },
    ...PARTS.map((p) => ({ id: p.id, name: p.name })),
  ]) {
    const button = doc.createElement("button");
    button.type = "button";
    button.textContent = entry.name;
    button.setAttribute("aria-pressed", String(entry.id === null));
    button.addEventListener("click", () => onSelect(entry.id));
    buttons.set(entry.id, button);
    list.append(button);
  }

  fillWiringTable(doc);

  return {
    select(id) {
      const chosen = id ? part(id) : undefined;
      inspector.replaceChildren(
        ...(chosen ? describe(doc, chosen) : overview(doc)),
      );
      const current = chosen?.id ?? null;
      for (const [key, button] of buttons)
        button.setAttribute("aria-pressed", String(key === current));
      if (chosen && !list.hidden)
        buttons
          .get(current)
          ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    },
    setVisible(visible) {
      inspector.hidden = !visible;
      list.hidden = !visible;
    },
  };
}

/** A connection's far end in words: the breadboard's rails by name, Arduino pins as printed. */
function destination(to: string): string {
  return to === "5V" ? "5V rail" : to === "GND" ? "ground rail" : to;
}

/** The inspector before a part is chosen: the circuit as a whole, and the colors of its wires. */
function overview(doc: Document): Node[] {
  const heading = doc.createElement("h2");
  heading.textContent = "The circuit";
  const role = doc.createElement("p");
  role.className = "role";
  role.textContent = `${PARTS.length} parts around one Arduino Uno, using all 20 of its pins.`;
  const detail = doc.createElement("p");
  detail.className = "detail";
  detail.textContent =
    "It runs live: the LEDs, the screen, the servo, and the bulb follow the firmware as you use the keypad. Choose a part, on the mat or in the list below, to see what it does and where each wire goes. Whole circuit, or a click on the empty mat, brings you back here.";
  const legend = doc.createElement("ul");
  legend.className = "legend";
  legend.setAttribute("aria-label", "Wire colors");
  for (const kind of Object.keys(WIRE_COLORS) as (keyof typeof WIRE_COLORS)[]) {
    const item = doc.createElement("li");
    const swatch = doc.createElement("span");
    swatch.className = "swatch";
    swatch.style.background = WIRE_COLORS[kind];
    const name = doc.createElement("span");
    name.textContent = WIRE_NAMES[kind];
    item.append(swatch, name);
    legend.append(item);
  }
  return [heading, role, detail, legend];
}

/** The inspector's contents for a part. */
function describe(doc: Document, p: Part): Node[] {
  const heading = doc.createElement("h2");
  heading.textContent = p.name;
  const role = doc.createElement("p");
  role.className = "role";
  role.textContent = p.role;
  const detail = doc.createElement("p");
  detail.className = "detail";
  detail.textContent = p.detail;
  const pins = doc.createElement("ul");
  pins.className = "pin-list";
  pins.setAttribute("aria-label", "Connections");
  for (const c of p.connections) {
    const item = doc.createElement("li");
    const swatch = doc.createElement("span");
    swatch.className = "swatch";
    swatch.style.background = WIRE_COLORS[c.kind];
    swatch.title = WIRE_NAMES[c.kind];
    const from = doc.createElement("span");
    from.textContent = c.pin;
    const to = doc.createElement("b");
    to.textContent = `→ ${destination(c.to)}`;
    item.append(swatch, from, to);
    if (c.via) {
      const via = doc.createElement("span");
      via.className = "via";
      via.textContent = `through a ${c.via}`;
      item.append(via);
    }
    pins.append(item);
  }
  return [heading, role, detail, pins];
}

/** One row per part in the Build it table. */
function fillWiringTable(doc: Document) {
  const body = doc.querySelector("#wiring tbody");
  if (!body) return;
  for (const p of PARTS) {
    const row = doc.createElement("tr");
    const name = doc.createElement("th");
    name.scope = "row";
    name.textContent = p.name;
    const cell = doc.createElement("td");
    const list = doc.createElement("ul");
    for (const c of p.connections) {
      const item = doc.createElement("li");
      const swatch = doc.createElement("span");
      swatch.className = "swatch";
      swatch.style.background = WIRE_COLORS[c.kind];
      swatch.setAttribute("aria-hidden", "true");
      item.append(
        swatch,
        `${c.pin} → ${destination(c.to)}${c.via ? ` (${c.via})` : ""}`,
      );
      list.append(item);
    }
    cell.append(list);
    row.append(name, cell);
    body.append(row);
  }
}
