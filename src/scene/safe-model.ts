/**
 * BrassLock: the safe in 3D.
 *
 * A small steel safe in green enamel with brass fittings, built from Three.js primitives. Its door
 * carries everything the firmware drives: the live LCD, the five LEDs, the keypad (each key can be
 * pressed), the lock button, the distance sensor, and a wheel handle. Inside, three brass bolts
 * slide with the servo, a bulb lights when the safe is open, and the velvet-lined shelves hold what
 * a safe keeps: gold bars, a ring in its box, a pocket watch set to the time it was opened,
 * banknotes, coins, and a sealed envelope. The door opens only after the bolts have pulled back,
 * and the bolts go out only once the door is shut, as on a real safe.
 */

import { LED_COLORS, LED_GLOW, ledMaterial } from "./palette";
import * as T from "three";
import type { Snapshot } from "../firmware/device";
import { createContents, roundedBox } from "./safe-contents";
import { createKeypad, createSensor, createWheel } from "./safe-fittings";

const W = 1.0; // body width
const H = 1.2; // body height
const D = 0.9; // body depth
const WALL = 0.06;
const DOOR_OPEN = -1.95; // radians, about 112°

export interface SafeModel {
  group: T.Group;
  /** Meshes the pointer can press: keys (userData.key) and the lock button (userData.lock). */
  pressable: T.Object3D[];
  show(snapshot: Snapshot): void;
  /** Sinks a key for a moment, for a click or a typed key. */
  press(key: string): void;
  /** Advances the door, bolts, and keys. Returns true while anything is still moving. */
  animate(dt: number): boolean;
}

/** Builds the safe, with the live LCD texture on its door and the lettering painted on it. */
export function createSafe(
  lcdTexture: T.Texture,
  lettering: HTMLCanvasElement,
): SafeModel {
  const group = new T.Group();
  group.name = "safe";

  // --- Materials ---
  const enamel = new T.MeshPhysicalMaterial({
    color: "#173a2d",
    roughness: 0.42,
    metalness: 0.35,
    clearcoat: 1,
    clearcoatRoughness: 0.18,
  });
  const brass = new T.MeshStandardMaterial({
    color: "#c9a259",
    roughness: 0.28,
    metalness: 1,
  });
  const steel = new T.MeshStandardMaterial({
    color: "#8d9693",
    roughness: 0.35,
    metalness: 1,
  });
  const velvet = new T.MeshStandardMaterial({
    color: "#3a1219",
    roughness: 0.95,
  });
  const dark = new T.MeshStandardMaterial({ color: "#0b1210", roughness: 0.6 });

  const box = roundedBox;

  // --- Body: five walls, open at the front ---
  const body = new T.Group();
  const walls: [number, number, number, number, number, number][] = [
    [W, H, WALL, 0, H / 2, -D / 2 + WALL / 2], // back
    [WALL, H, D, -W / 2 + WALL / 2, H / 2, 0], // left
    [WALL, H, D, W / 2 - WALL / 2, H / 2, 0], // right
    [W, WALL, D, 0, H - WALL / 2, 0], // top
    [W, WALL, D, 0, WALL / 2, 0], // bottom
  ];
  for (const [w, h, d, x, y, z] of walls) {
    const wall = box(w, h, d, enamel, 0.02);
    wall.position.set(x, y, z);
    wall.castShadow = wall.receiveShadow = true;
    body.add(wall);
  }
  // Velvet lining and a shelf.
  const lining = box(W - WALL * 2 - 0.004, H - WALL * 2 - 0.004, 0.01, velvet);
  lining.position.set(0, H / 2, -D / 2 + WALL + 0.006);
  body.add(lining);
  const shelf = box(W - WALL * 2 - 0.01, 0.025, D - WALL - 0.1, velvet);
  shelf.position.set(0, H * 0.45, -0.03);
  shelf.receiveShadow = true;
  body.add(shelf);
  const contents = createContents({ height: H, wall: WALL });
  body.add(contents.group);
  // The four feet, one under each corner.
  for (const x of [-W / 2 + 0.1, W / 2 - 0.1])
    for (const z of [-D / 2 + 0.1, D / 2 - 0.1]) {
      const foot = new T.Mesh(
        new T.CylinderGeometry(0.04, 0.05, 0.05, 20),
        brass,
      );
      foot.position.set(x, -0.025, z);
      body.add(foot);
    }
  body.position.y = 0.05;
  group.add(body);

  // --- Interior light ---
  const bulbMaterial = new T.MeshStandardMaterial({
    color: "#fff6dd",
    emissive: "#ffd27a",
    emissiveIntensity: 0,
  });
  const bulb = new T.Mesh(new T.SphereGeometry(0.035, 20, 16), bulbMaterial);
  bulb.position.set(0, H - WALL - 0.04, -0.1);
  body.add(bulb);
  const lamp = new T.PointLight("#ffcf7a", 0, 2.2, 1.6);
  lamp.position.copy(bulb.position).add(new T.Vector3(0, -0.06, 0.1));
  body.add(lamp);

  // --- Door, hinged on the left ---
  const hinge = new T.Group();
  // In front of the body's edge, so the closed door covers the opening.
  hinge.position.set(-W / 2 + 0.01, 0.05 + H / 2, D / 2 + 0.04);
  group.add(hinge);
  const door = new T.Group();
  door.position.x = W / 2 - 0.01; // the door's center, measured from the hinge
  hinge.add(door);

  const DW = W - 0.02;
  const DH = H - 0.02;
  const slab = box(DW, DH, 0.07, enamel, 0.025);
  slab.castShadow = true;
  door.add(slab);
  const doorInside = box(DW - 0.12, DH - 0.12, 0.01, steel);
  doorInside.position.z = -0.04;
  door.add(doorInside);

  // Brass pinstripe and lettering, painted on a transparent panel just in front.
  const face = new T.Mesh(
    new T.PlaneGeometry(DW, DH),
    new T.MeshStandardMaterial({
      map: new T.CanvasTexture(lettering),
      transparent: true,
      roughness: 0.4,
      metalness: 0.6,
    }),
  );
  (face.material.map as T.Texture).colorSpace = T.SRGBColorSpace;
  face.position.z = 0.0355;
  door.add(face);

  // The two hinge barrels, near the top and the bottom of the door.
  for (const y of [-DH / 2 + 0.18, DH / 2 - 0.18]) {
    const barrel = new T.Mesh(
      new T.CylinderGeometry(0.025, 0.025, 0.14, 20),
      brass,
    );
    barrel.position.set(-0.01, y, 0.03);
    hinge.add(barrel);
  }

  // --- LCD ---
  const bezel = box(0.5, 0.17, 0.02, dark, 0.01);
  bezel.position.set(0, 0.29, 0.04);
  door.add(bezel);
  const screen = new T.Mesh(
    new T.PlaneGeometry(0.46, 0.108),
    new T.MeshBasicMaterial({ map: lcdTexture, toneMapped: false }),
  );
  screen.position.set(0, 0.29, 0.0515);
  door.add(screen);

  // --- LEDs: red, green, and three tries ---
  const ledColors = [
    LED_COLORS.red,
    LED_COLORS.green,
    LED_COLORS.blue,
    LED_COLORS.blue,
    LED_COLORS.blue,
  ];
  const leds = ledColors.map((color, i) => {
    const material = ledMaterial(color);
    const led = new T.Mesh(new T.SphereGeometry(0.014, 16, 12), material);
    led.position.set(-0.2 + i * 0.07 + (i > 1 ? 0.05 : 0), 0.17, 0.045);
    door.add(led);
    return material;
  });

  // --- Keypad, distance sensor, and wheel handle ---
  const keypad = createKeypad(dark);
  door.add(keypad.group);
  door.add(createSensor(steel));
  const wheel = createWheel(brass);
  door.add(wheel);

  // --- Lock button ---
  const lockButton = new T.Mesh(
    new T.CylinderGeometry(0.028, 0.03, 0.03, 28),
    new T.MeshStandardMaterial({ color: "#c9341f", roughness: 0.35 }),
  );
  lockButton.rotation.x = Math.PI / 2;
  lockButton.position.set(0.3, -0.42, 0.05);
  lockButton.userData.lock = true;
  door.add(lockButton);
  const collar = new T.Mesh(new T.TorusGeometry(0.034, 0.007, 10, 28), brass);
  collar.position.set(0.3, -0.42, 0.038);
  door.add(collar);

  // --- Bolts, driven by the servo ---
  const bolts = new T.Group();
  door.add(bolts);
  // Behind the door, reaching into the right wall when bolted.
  for (const y of [-0.32, 0, 0.32]) {
    const bolt = new T.Mesh(
      new T.CylinderGeometry(0.022, 0.022, 0.14, 20),
      brass,
    );
    bolt.rotation.z = Math.PI / 2;
    bolt.position.set(0.4, y, -0.075);
    bolts.add(bolt);
  }

  // --- State ---
  let servo = 0; // what the firmware asks for
  let boltOut = 1; // 1 bolted, 0 pulled back
  let doorAngle = 0;
  let lit = 0;
  let litTarget = 0;

  return {
    group,
    pressable: [...keypad.keys, lockButton],

    show(s) {
      servo = s.servo;
      if (s.light && litTarget === 0) contents.setWatch(new Date());
      litTarget = s.light ? 1 : 0;
      const states = [
        s.redLed,
        s.greenLed,
        ...[0, 1, 2].map((i) => i < s.triesLit),
      ];
      states.forEach(
        (on, i) => (leds[i]!.emissiveIntensity = on ? LED_GLOW : 0),
      );
    },

    press(key) {
      keypad.press(key);
    },

    animate(dt) {
      let moving = false;
      const ease = (value: number, target: number, rate: number) => {
        const next = value + (target - value) * Math.min(1, dt * rate);
        if (Math.abs(target - next) > 0.002) moving = true;
        return Math.abs(target - next) < 0.002 ? target : next;
      };

      // Bolts pull back as soon as the servo turns. They go out only when the door is shut.
      const boltTarget = servo >= 45 ? 0 : doorAngle > -0.02 ? 1 : 0;
      boltOut = ease(boltOut, boltTarget, 9);
      bolts.position.x = (boltOut - 1) * 0.1;
      // The door swings open once the bolts are clear, and closes when the servo locks.
      const doorTarget =
        servo >= 45 && boltOut < 0.05 ? DOOR_OPEN : servo < 45 ? 0 : doorAngle;
      doorAngle = ease(doorAngle, doorTarget, 3.2);
      hinge.rotation.y = doorAngle;
      wheel.rotation.z = (1 - boltOut) * (Math.PI / 2);

      lit = ease(lit, litTarget, 6);
      bulbMaterial.emissiveIntensity = lit * 3;
      lamp.intensity = lit * 2.4;

      if (keypad.animate(dt)) moving = true;
      return moving;
    },
  };
}

/** The door's brass pinstripe and the maker's lettering, on a transparent canvas. */
export function paintLettering(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 980;
  canvas.height = 1180;
  const ctx = canvas.getContext("2d")!;
  const brass = "#d9b569";
  ctx.strokeStyle = brass;
  // A double pinstripe, set in from the edge.
  for (const [inset, width] of [
    [38, 5],
    [52, 2],
  ] as const) {
    ctx.lineWidth = width;
    roundRect(
      ctx,
      inset,
      inset,
      canvas.width - inset * 2,
      canvas.height - inset * 2,
      36,
    );
    ctx.stroke();
  }
  // Corner flourishes: a small diamond in each corner.
  ctx.fillStyle = brass;
  for (const [x, y] of [
    [80, 80],
    [canvas.width - 80, 80],
    [80, canvas.height - 80],
    [canvas.width - 80, canvas.height - 80],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(x, y - 12);
    ctx.lineTo(x + 12, y);
    ctx.lineTo(x, y + 12);
    ctx.lineTo(x - 12, y);
    ctx.fill();
  }
  ctx.textAlign = "center";
  ctx.font = '600 76px "Zilla Slab", Rockwell, Georgia, serif';
  ctx.fillText("BRASSLOCK", canvas.width / 2, 132);
  ctx.font = '600 26px "Zilla Slab", Rockwell, Georgia, serif';
  ctx.fillText("ARDUINO  UNO", canvas.width / 2, canvas.height - 92);
  return canvas;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
