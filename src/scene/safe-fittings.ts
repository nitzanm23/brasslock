/**
 * BrassLock: the fittings on the safe's door.
 *
 * The 4 x 4 keypad, whose keys can be pressed and sink for a moment, the HC-SR04 distance sensor
 * below it, and the brass wheel handle. Positions are in the door's coordinates.
 */

import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { KEYS } from "../firmware/device";
import { roundedBox as box } from "./safe-contents";

/** The keypad: its pad and keys, ready to add to the door. */
export interface Keypad {
  group: T.Group;
  /** The key caps, each with its key in userData.key. */
  keys: T.Mesh[];
  /** Sinks a key for a moment. */
  press(key: string): void;
  /** Moves pressed keys back up. Returns true while any key is still moving. */
  animate(dt: number): boolean;
}

/** Builds the keypad on a pad of `dark`, with the legends drawn on its keys. */
export function createKeypad(dark: T.Material): Keypad {
  const group = new T.Group();
  const pad = box(0.31, 0.31, 0.016, dark, 0.012);
  pad.position.set(-0.13, -0.08, 0.042);
  group.add(pad);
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
    group.add(cap);
    keyMeshes.set(key, cap);
    keyDepth.set(key, 0);
  });

  return {
    group,
    keys: [...keyMeshes.values()],
    press(key) {
      if (keyMeshes.has(key)) keyDepth.set(key, 1);
    },
    animate(dt) {
      let moving = false;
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

/** The distance sensor: the HC-SR04's two transducers look out below the keypad. */
export function createSensor(steel: T.Material): T.Group {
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
  return sensor;
}

/** The wheel handle: a hub and three spokes, turned by the bolts. */
export function createWheel(brass: T.Material): T.Group {
  const wheel = new T.Group();
  wheel.position.set(0.28, -0.08, 0.06);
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
  return wheel;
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
