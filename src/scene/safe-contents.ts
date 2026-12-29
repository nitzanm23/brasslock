/**
 * BrassLock: what the safe keeps.
 *
 * Gold bars and a leather case on the shelf, a ring in an open box, a pocket watch on its chain,
 * and, below the shelf, banknotes in paper bands, stacks of coins, and a sealed envelope. The
 * watch's hands are drawn on a canvas, so they can show the time the safe was opened.
 */

import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/** A rounded box, the shape most parts of the safe are made of. */
export const roundedBox = (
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

/** Where the contents sit, in the body's coordinates. */
export interface ContentsLayout {
  /** The body's height; the shelf is at 45% of it. */
  height: number;
  /** The thickness of the walls, which is also the top of the floor. */
  wall: number;
}

export interface SafeContents {
  group: T.Group;
  /** Sets the watch's hands to a time. */
  setWatch(date: Date): void;
}

/** Builds everything inside the safe, with the watch showing the current time. */
export function createContents({
  height: H,
  wall: WALL,
}: ContentsLayout): SafeContents {
  const contents = new T.Group();
  const box = roundedBox;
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
    contents.add(bar);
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
  contents.add(caseBox);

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
  contents.add(ringBox);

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
  contents.add(watch);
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
  contents.add(chain);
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
    contents.add(bundle);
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
      contents.add(coin);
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
  contents.add(envelope);

  return { group: contents, setWatch };
}
