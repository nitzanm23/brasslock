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
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Snapshot } from "../firmware/device";
import { KEYS } from "../firmware/device";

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

  const box = (
    w: number,
    h: number,
    d: number,
    material: T.Material,
    r = 0.012,
  ) =>
    new T.Mesh(
      new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2)),
      material,
    );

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
  // What is kept inside: two gold bars and a small leather case.
  const gold = new T.MeshStandardMaterial({
    color: "#e3b54a",
    roughness: 0.22,
    metalness: 1,
  });
  for (const [x, z] of [
    [-0.18, -0.12],
    [-0.12, 0.02],
  ] as const) {
    const bar = new T.Mesh(
      new T.CylinderGeometry(0.05, 0.07, 0.05, 4, 1),
      gold,
    );
    bar.rotation.y = Math.PI / 4;
    bar.scale.set(1.9, 1, 1);
    bar.position.set(x, H * 0.45 + 0.04, z);
    bar.castShadow = true;
    body.add(bar);
  }
  const caseBox = box(
    0.22,
    0.09,
    0.16,
    new T.MeshStandardMaterial({ color: "#5b3a22", roughness: 0.6 }),
    0.02,
  );
  caseBox.position.set(0.2, H * 0.45 + 0.06, -0.14);
  caseBox.castShadow = true;
  body.add(caseBox);

  const SHELF_TOP = H * 0.45 + 0.0125;
  const FLOOR_TOP = WALL;
  const paper = new T.MeshStandardMaterial({
    color: "#efe4c8",
    roughness: 0.9,
  });

  // A ring in an open box, its ruby catching the interior light.
  const ringBox = new T.Group();
  ringBox.position.set(0.3, SHELF_TOP, 0.14);
  ringBox.rotation.y = -0.5;
  const navy = new T.MeshStandardMaterial({
    color: "#1b2650",
    roughness: 0.85,
  });
  const base = box(0.09, 0.045, 0.08, navy, 0.008);
  base.position.y = 0.0225;
  const lid = box(0.09, 0.03, 0.08, navy, 0.008);
  lid.geometry.translate(0, 0, -0.04);
  lid.position.set(0, 0.048, -0.0);
  lid.rotation.x = -1.9;
  const ring = new T.Mesh(new T.TorusGeometry(0.019, 0.004, 12, 32), gold);
  ring.position.set(0, 0.062, 0.004);
  const ruby = new T.Mesh(
    new T.OctahedronGeometry(0.011, 0),
    new T.MeshStandardMaterial({
      color: "#c5102f",
      emissive: "#5a0012",
      roughness: 0.05,
      metalness: 0.35,
      flatShading: true,
    }),
  );
  ruby.position.set(0, 0.086, 0.004);
  ruby.scale.y = 0.8;
  ringBox.add(base, lid, ring, ruby);
  for (const part of ringBox.children) part.castShadow = true;
  body.add(ringBox);

  // A pocket watch, propped up to face the door. Its hands show when the safe was opened.
  const watchFace = document.createElement("canvas");
  watchFace.width = watchFace.height = 256;
  const watchTexture = new T.CanvasTexture(watchFace);
  watchTexture.colorSpace = T.SRGBColorSpace;
  const watch = new T.Group();
  watch.position.set(0.03, SHELF_TOP + 0.062, 0.2);
  watch.rotation.set(-0.38, -0.12, 0);
  const watchCase = new T.Mesh(
    new T.CylinderGeometry(0.06, 0.06, 0.02, 40),
    gold,
  );
  watchCase.rotation.x = Math.PI / 2;
  const dial = new T.Mesh(
    new T.CircleGeometry(0.052, 40),
    new T.MeshStandardMaterial({ map: watchTexture, roughness: 0.35 }),
  );
  dial.position.z = 0.0105;
  const crown = new T.Mesh(
    new T.CylinderGeometry(0.008, 0.008, 0.018, 16),
    gold,
  );
  crown.position.y = 0.068;
  const bow = new T.Mesh(new T.TorusGeometry(0.014, 0.003, 8, 24), gold);
  bow.position.y = 0.086;
  watch.add(watchCase, dial, crown, bow);
  watchCase.castShadow = true;
  body.add(watch);
  // Its chain, draped over the shelf.
  const chain = new T.Mesh(
    new T.TubeGeometry(
      new T.CatmullRomCurve3([
        new T.Vector3(0.035, SHELF_TOP + 0.15, 0.19),
        new T.Vector3(0.08, SHELF_TOP + 0.03, 0.24),
        new T.Vector3(0.13, SHELF_TOP + 0.004, 0.22),
        new T.Vector3(0.17, SHELF_TOP + 0.004, 0.16),
      ]),
      40,
      0.0025,
      6,
    ),
    gold,
  );
  body.add(chain);
  const setWatch = (date: Date) => {
    const ctx = watchFace.getContext("2d");
    if (!ctx) return;
    const c = 128;
    ctx.fillStyle = "#f6efdc";
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = "#2a2116";
    ctx.lineCap = "round";
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const inner = i % 5 === 0 ? 96 : 108;
      ctx.lineWidth = i % 5 === 0 ? 6 : 2;
      ctx.beginPath();
      ctx.moveTo(c + Math.sin(a) * inner, c - Math.cos(a) * inner);
      ctx.lineTo(c + Math.sin(a) * 118, c - Math.cos(a) * 118);
      ctx.stroke();
    }
    const hand = (turns: number, length: number, width: number) => {
      const a = turns * Math.PI * 2;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(c, c);
      ctx.lineTo(c + Math.sin(a) * length, c - Math.cos(a) * length);
      ctx.stroke();
    };
    const minutes = date.getMinutes() + date.getSeconds() / 60;
    hand(((date.getHours() % 12) + minutes / 60) / 12, 58, 9);
    hand(minutes / 60, 88, 5);
    ctx.fillStyle = "#2a2116";
    ctx.beginPath();
    ctx.arc(c, c, 8, 0, Math.PI * 2);
    ctx.fill();
    watchTexture.needsUpdate = true;
  };
  setWatch(new Date());

  // Below the shelf: banknotes in paper bands, stacks of coins, and a sealed envelope.
  const notes = new T.MeshStandardMaterial({
    color: "#7f9e6c",
    roughness: 0.95,
  });
  const band = new T.MeshStandardMaterial({ color: "#d9c48a", roughness: 0.7 });
  for (let i = 0; i < 3; i++) {
    const bundle = new T.Group();
    bundle.position.set(
      -0.2 + (i === 2 ? 0.03 : 0),
      FLOOR_TOP + 0.018 + i * 0.036,
      0.04,
    );
    bundle.rotation.y = [0.05, -0.08, 0.14][i]!;
    const stack = box(0.25, 0.034, 0.115, notes, 0.004);
    const wrap = box(0.045, 0.036, 0.118, band, 0.002);
    bundle.add(stack, wrap);
    stack.castShadow = true;
    body.add(bundle);
  }
  [
    [0.06, 0.2, 9],
    [0.12, 0.16, 6],
    [0.09, 0.09, 12],
  ].forEach(([x, z, count]) => {
    for (let i = 0; i < count!; i++) {
      const coin = new T.Mesh(
        new T.CylinderGeometry(0.03, 0.03, 0.0075, 28),
        gold,
      );
      coin.position.set(
        x! + (i % 3) * 0.0012,
        FLOOR_TOP + 0.004 + i * 0.0078,
        z!,
      );
      coin.castShadow = true;
      body.add(coin);
    }
  });
  const envelope = new T.Group();
  envelope.position.set(0.14, FLOOR_TOP + 0.14, -0.33);
  envelope.rotation.set(-0.16, 0.1, -0.05);
  const sheet = box(0.2, 0.27, 0.008, paper, 0.003);
  const seal = new T.Mesh(
    new T.CylinderGeometry(0.024, 0.026, 0.008, 24),
    new T.MeshStandardMaterial({ color: "#8e1622", roughness: 0.45 }),
  );
  seal.rotation.x = Math.PI / 2;
  seal.position.z = 0.008;
  envelope.add(sheet, seal);
  sheet.castShadow = true;
  body.add(envelope);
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

  // --- Keypad ---
  const pad = box(0.31, 0.31, 0.016, dark, 0.012);
  pad.position.set(-0.13, -0.08, 0.042);
  door.add(pad);
  const keyLabels = labelAtlas();
  const keyMeshes = new Map<string, T.Mesh>();
  const keyDepth = new Map<string, number>();
  [...KEYS].forEach((key, i) => {
    const row = Math.floor(i / 4);
    const col = i % 4;
    const command = /[A-D*#]/.test(key);
    const material = [
      new T.MeshStandardMaterial({
        color: command ? "#c9a259" : "#e6dfcb",
        roughness: 0.5,
        metalness: command ? 0.6 : 0,
      }),
    ];
    const cap = new T.Mesh(
      new RoundedBoxGeometry(0.062, 0.062, 0.022, 2, 0.008),
      material[0],
    );
    cap.position.set(
      -0.13 - 0.105 + col * 0.07,
      -0.08 + 0.105 - row * 0.07,
      0.058,
    );
    cap.userData.key = key;
    cap.castShadow = true;
    // The legend: one cell of the label atlas on the key's face.
    const legend = new T.Mesh(
      new T.PlaneGeometry(0.05, 0.05),
      new T.MeshBasicMaterial({
        map: keyLabels.texture(key),
        transparent: true,
        toneMapped: false,
      }),
    );
    legend.position.z = 0.0115;
    legend.raycast = () => {}; // presses land on the cap
    cap.add(legend);
    door.add(cap);
    keyMeshes.set(key, cap);
    keyDepth.set(key, 0);
  });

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

  // --- Distance sensor: the HC-SR04's two transducers look out below the keypad ---
  const sensor = new T.Group();
  sensor.position.set(-0.13, -0.385, 0.04);
  const pcb = box(
    0.2,
    0.085,
    0.012,
    new T.MeshStandardMaterial({ color: "#1d4f8f", roughness: 0.55 }),
    0.006,
  );
  sensor.add(pcb);
  const mesh = new T.MeshStandardMaterial({ color: "#2a2d2f", roughness: 0.9 });
  for (const x of [-0.055, 0.055]) {
    const can = new T.Mesh(
      new T.CylinderGeometry(0.034, 0.034, 0.03, 32),
      steel,
    );
    can.rotation.x = Math.PI / 2;
    can.position.set(x, 0, 0.02);
    const grille = new T.Mesh(new T.CircleGeometry(0.028, 32), mesh);
    grille.position.set(x, 0, 0.0352);
    sensor.add(can, grille);
  }
  door.add(sensor);

  // --- Wheel handle ---
  const wheel = new T.Group();
  wheel.position.set(0.28, -0.08, 0.06);
  door.add(wheel);
  const hub = new T.Mesh(new T.CylinderGeometry(0.045, 0.05, 0.05, 32), brass);
  hub.rotation.x = Math.PI / 2;
  wheel.add(hub);
  for (let i = 0; i < 3; i++) {
    const spoke = new T.Group();
    spoke.rotation.z = (i * Math.PI * 2) / 3;
    const arm = new T.Mesh(
      new T.CylinderGeometry(0.011, 0.011, 0.13, 14),
      brass,
    );
    arm.position.y = 0.065;
    const knob = new T.Mesh(new T.SphereGeometry(0.02, 18, 14), brass);
    knob.position.y = 0.13;
    spoke.add(arm, knob);
    spoke.position.z = 0.02;
    wheel.add(spoke);
  }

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
    pressable: [...keyMeshes.values(), lockButton],

    show(s) {
      servo = s.servo;
      if (s.light && litTarget === 0) setWatch(new Date());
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
      if (keyMeshes.has(key)) keyDepth.set(key, 1);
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

      for (const [key, depth] of keyDepth) {
        if (!depth) continue;
        const next = Math.max(0, depth - dt * 7);
        keyDepth.set(key, next);
        keyMeshes.get(key)!.position.z =
          0.058 - Math.sin(next * Math.PI) * 0.008;
        moving = true;
      }
      return moving;
    },
  };
}

/** The key legends, drawn once on a canvas: one texture per key, each a cell of the atlas. */
function labelAtlas() {
  const cell = 64;
  const canvas = document.createElement("canvas");
  canvas.width = cell * 4;
  canvas.height = cell * 4;
  const ctx = canvas.getContext("2d")!;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  [...KEYS].forEach((key, i) => {
    ctx.fillStyle = /[A-D*#]/.test(key) ? "#2a1d08" : "#17241d";
    ctx.font =
      '700 40px "Atkinson Hyperlegible Next Variable", system-ui, sans-serif';
    ctx.fillText(
      key,
      (i % 4) * cell + cell / 2,
      Math.floor(i / 4) * cell + cell / 2 + 2,
    );
  });
  const textures = new Map<string, T.Texture>();
  return {
    texture(key: string) {
      const i = KEYS.indexOf(key);
      const texture = new T.CanvasTexture(canvas);
      texture.colorSpace = T.SRGBColorSpace;
      texture.repeat.set(0.25, 0.25);
      texture.offset.set((i % 4) * 0.25, 0.75 - Math.floor(i / 4) * 0.25);
      textures.set(key, texture);
      return texture;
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
