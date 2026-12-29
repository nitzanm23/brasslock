/**
 * BrassLock: the circuit in 3D.
 *
 * Every part of the safe's circuit laid out on a cutting mat, wired with arched jumper wires
 * colored by what they carry. The wires come from the parts table (src/circuit/parts.ts), so the
 * model shows exactly the wiring the firmware expects. It is live: the LEDs, the LCD, the servo
 * horn, the bulb, and the buzzer follow the running firmware. Each part can be chosen. Its wires
 * stand out and the others fade.
 */

import { LED_GLOW } from "./palette";
import * as T from "three";
import { PARTS, WIRE_COLORS } from "../circuit/parts";
import {
  BOARD,
  BOARD_SIZE,
  MINUS_RAIL_Z,
  PLUS_RAIL_Z,
  addBoardParts,
  addBreadboard,
  addBuzzer,
  addCuttingMat,
  addKeypad,
  addLcd,
  addLight,
  addServo,
  addSonar,
  addUno,
  createKit,
  unoPin,
} from "./circuit-parts";
import type { Snapshot } from "../firmware/device";

export interface CircuitModel {
  group: T.Group;
  /** Meshes that belong to a part (userData.partId on an ancestor). */
  pickable: T.Object3D[];
  select(id: string | null): void;
  /** The middle of a part, in world space, for the camera to move toward. */
  centerOf(id: string): T.Vector3 | null;
  hover(id: string | null): void;
  show(snapshot: Snapshot): void;
  /** Makes the buzzer pulse for a sound. */
  tone(ms: number): void;
  animate(dt: number): boolean;
}

/** Builds the circuit on its mat, showing the shared live LCD texture on its LCD. */
export function createCircuit(lcdTexture: T.Texture): CircuitModel {
  const group = new T.Group();
  group.name = "circuit";
  const kit = createKit(group);
  const { anchors, partGroups, pickable } = kit;

  addCuttingMat(kit);
  addUno(kit);
  addBreadboard(kit);
  const rail = (z: number, x: number) => new T.Vector3(x, 0.052, z);
  addKeypad(kit);
  addLcd(kit, lcdTexture);
  const horn = addServo(kit);
  const buzzer = addBuzzer(kit);
  const { bulbGlass, lampLight } = addLight(kit);
  const ledMaterials = addBoardParts(kit);
  addSonar(kit);

  // --- Wires ---
  const wires: {
    part: string;
    material: T.MeshStandardMaterial;
    mesh: T.Mesh;
  }[] = [];
  for (const p of PARTS)
    for (const c of p.connections) {
      const at = anchors.get(`${p.id}:${c.pin}`);
      if (!at) continue;
      const end =
        c.to === "5V"
          ? rail(PLUS_RAIL_Z, clampToBoard(at.x))
          : c.to === "GND"
            ? rail(MINUS_RAIL_Z, clampToBoard(at.x))
            : unoPin(c.to);
      const start = p.id === "uno" ? unoPin(c.pin) : at;
      const material = new T.MeshStandardMaterial({
        color: WIRE_COLORS[c.kind],
        roughness: 0.45,
        transparent: true,
      });
      const mesh = new T.Mesh(
        new T.TubeGeometry(arc(start, end), 40, 0.009, 8),
        material,
      );
      mesh.castShadow = true;
      mesh.userData.partId = p.id;
      group.add(mesh);
      wires.push({ part: p.id, material, mesh });
    }

  // --- Selection ---
  const outline = new T.LineSegments(
    new T.EdgesGeometry(new T.BoxGeometry(1, 1, 1)),
    new T.LineBasicMaterial({ color: "#e8c77c" }),
  );
  outline.visible = false;
  group.add(outline);
  const hoverOutline = new T.LineSegments(
    outline.geometry,
    new T.LineBasicMaterial({
      color: "#e8c77c",
      transparent: true,
      opacity: 0.4,
    }),
  );
  hoverOutline.visible = false;
  group.add(hoverOutline);

  // The chosen part also gets a faint brass glow, so it stands out at a glance.
  const glowBox = new T.Mesh(
    new T.BoxGeometry(1, 1, 1),
    new T.MeshBasicMaterial({
      color: "#e8c77c",
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    }),
  );
  glowBox.visible = false;
  glowBox.raycast = () => {};
  group.add(glowBox);

  const surround = (lines: T.Object3D, id: string | null) => {
    const target = id ? partGroups.get(id) : undefined;
    lines.visible = !!target;
    if (!target) return;
    const bounds = new T.Box3().setFromObject(target).expandByScalar(0.03);
    // Bounds are in world space. The circuit group is moved beside the safe.
    bounds.getCenter(lines.position);
    group.worldToLocal(lines.position);
    bounds.getSize(lines.scale);
  };

  // --- Live state ---
  let servoAngle = 0;
  let servoTarget = 0;
  let glow = 0;
  let glowTarget = 0;
  let buzz = 0;

  return {
    group,
    pickable,

    select(id) {
      surround(outline, id);
      surround(glowBox, id);
      for (const w of wires) {
        const mine = !id || w.part === id;
        w.material.opacity = mine ? 1 : 0.16;
        w.mesh.scale.setScalar(1);
        w.material.depthWrite = mine;
      }
    },

    hover(id) {
      surround(hoverOutline, id);
    },

    centerOf(id) {
      const target = partGroups.get(id);
      return target
        ? new T.Box3().setFromObject(target).getCenter(new T.Vector3())
        : null;
    },

    show(s) {
      const states = [
        s.redLed,
        s.greenLed,
        ...[0, 1, 2].map((i) => i < s.triesLit),
      ];
      states.forEach(
        (on, i) => (ledMaterials[i]!.emissiveIntensity = on ? LED_GLOW : 0),
      );
      servoTarget = (s.servo * Math.PI) / 180;
      glowTarget = s.light ? 1 : 0;
    },

    tone(ms) {
      buzz = Math.max(buzz, Math.min(0.4, ms / 1000));
    },

    animate(dt) {
      let moving = false;
      servoAngle += (servoTarget - servoAngle) * Math.min(1, dt * 8);
      if (Math.abs(servoTarget - servoAngle) > 0.002) moving = true;
      horn.rotation.y = servoAngle;
      glow += (glowTarget - glow) * Math.min(1, dt * 6);
      if (Math.abs(glowTarget - glow) > 0.002) moving = true;
      bulbGlass.emissiveIntensity = glow * 4;
      lampLight.intensity = glow * 1.6;
      if (buzz > 0) {
        buzz = Math.max(0, buzz - dt);
        buzzer.scale.setScalar(
          1 + Math.sin(performance.now() / 18) * 0.025 * Math.min(1, buzz * 10),
        );
        moving = true;
      } else buzzer.scale.setScalar(1);
      return moving;
    },
  };
}

/** A jumper wire: up from one pin, an arch, and down into the other. */
function arc(from: T.Vector3, to: T.Vector3): T.Curve<T.Vector3> {
  const lift = 0.08 + from.distanceTo(to) * 0.22;
  return new T.CubicBezierCurve3(
    from,
    from.clone().setY(from.y + lift),
    to.clone().setY(to.y + lift),
    to,
  );
}

function clampToBoard(x: number): number {
  return Math.min(
    BOARD.x + BOARD_SIZE.w / 2 - 0.05,
    Math.max(BOARD.x - BOARD_SIZE.w / 2 + 0.05, x),
  );
}
