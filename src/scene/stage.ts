/**
 * BrassLock: the 3D stage.
 *
 * One Three.js scene holding two sets: the safe, and the circuit on a cutting mat beside it. The
 * camera glides between them when the view changes. In the safe view the keys and the lock button
 * can be pressed in 3D. In the circuit view a click chooses a part. It draws a frame only when
 * something changed (the camera moved, the firmware showed something new, or a part is still
 * moving), so a still page costs nothing. Loaded on its own, after the page is ready.
 */

import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { Snapshot } from "../firmware/device";
import { drawLcd, lcdStyle } from "../firmware/lcd";
import { createCircuit } from "./circuit-model";
import { createSafe, paintLettering } from "./safe-model";

export type View = "safe" | "circuit";

export interface Stage {
  show(snapshot: Snapshot): void;
  setView(view: View): void;
  select(id: string | null): void;
  /** Sinks a key on the 3D keypad, for a key pressed anywhere. */
  press(key: string): void;
  /** Lets the 3D buzzer pulse with a sound. */
  tone(ms: number): void;
  /** Flies back to the view's own shot, after turning, moving, or zooming. */
  resetView(): void;
}

export interface StageEvents {
  /** A part was chosen in the circuit view, or null for a click on no part (the whole circuit). */
  onPick(id: string | null): void;
  /** A key or the lock button was pressed on the 3D safe. */
  onKey(key: string): void;
  onLockButton(): void;
}

/** Where the circuit sits, beside the safe. */
const CIRCUIT_AT = new T.Vector3(4.2, 0, 0);

/** How far the view's center may be moved (panned), as a box around each set. */
const PAN_LIMITS: Record<View, T.Box3> = {
  safe: new T.Box3(
    new T.Vector3(-1.3, 0.1, -0.9),
    new T.Vector3(1.1, 1.3, 0.9),
  ),
  circuit: new T.Box3(
    CIRCUIT_AT.clone().add(new T.Vector3(-1.9, 0, -1.3)),
    CIRCUIT_AT.clone().add(new T.Vector3(1.9, 0.6, 1.3)),
  ),
};

type Shot = { position: T.Vector3; target: T.Vector3 };

/**
 * Where the camera stands for each view. On a wide stage the circuit sits right of the inspector
 * card that floats over it. On a narrow (portrait) stage the card is below the stage, so the
 * circuit is centered and seen from higher up to fit its width.
 */
function shot(view: View, aspect: number): Shot {
  // Both shots leave room on the left for the door to swing open. A portrait stage steps further
  // back.
  if (view === "safe")
    return aspect < 1
      ? {
          position: new T.Vector3(1.2, 1.4, 3.7),
          target: new T.Vector3(-0.52, 0.58, 0),
        }
      : {
          position: new T.Vector3(1.55, 1.35, 3.3),
          target: new T.Vector3(-0.35, 0.55, 0),
        };
  return aspect < 1
    ? {
        position: CIRCUIT_AT.clone().add(new T.Vector3(0.05, 4.6, 3.1)),
        target: CIRCUIT_AT.clone().add(new T.Vector3(0.05, 0, 0.05)),
      }
    : {
        // Shifted left, so the circuit sits clear of the inspector card on the stage's left.
        position: CIRCUIT_AT.clone().add(new T.Vector3(-0.72, 3.95, 3.2)),
        target: CIRCUIT_AT.clone().add(new T.Vector3(-0.72, 0, 0.12)),
      };
}

/** Gives the browser a turn between the heavy setup steps, so input never waits long. */
const breathe = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Builds the scene inside `host` and resolves once the first frame can be drawn. */
export async function createStage(
  host: HTMLElement,
  events: StageEvents,
): Promise<Stage> {
  // The lettering uses the page's slab serif. Wait for it so the door is painted in it.
  await document.fonts.load('600 64px "Zilla Slab"').catch(() => []);

  // Transparent, so the stage's own background shows behind the models.
  const renderer = new T.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.domElement.setAttribute("aria-hidden", "true");
  host.prepend(renderer.domElement);

  const scene = new T.Scene();
  await breathe();
  const environment = new T.PMREMGenerator(renderer).fromScene(
    new RoomEnvironment(),
    0.04,
  );
  scene.environment = environment.texture;
  scene.background = null;

  const camera = new T.PerspectiveCamera(34, 1, 0.05, 40);
  camera.position.copy(
    shot("safe", host.clientWidth / Math.max(1, host.clientHeight)).position,
  );
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(
    shot("safe", host.clientWidth / Math.max(1, host.clientHeight)).target,
  );
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  // Moving the view: right-drag, Shift-drag, or two fingers. Kept near the set by PAN_LIMITS.
  controls.enablePan = true;
  controls.screenSpacePanning = true;
  controls.panSpeed = 0.8;
  controls.minDistance = 1.6;
  controls.maxDistance = 5.5;
  controls.maxPolarAngle = Math.PI * 0.47;

  // --- Light ---
  scene.add(new T.HemisphereLight("#d9e6dc", "#0b1510", 0.55));
  const key = new T.DirectionalLight("#fff1d6", 2.2);
  key.position.set(2.5, 4.5, 3.2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -2;
  key.shadow.camera.right = 7;
  key.shadow.camera.top = 3;
  key.shadow.camera.bottom = -3;
  key.shadow.bias = -0.0004;
  scene.add(key);
  const rim = new T.DirectionalLight("#9cc7ff", 0.6);
  rim.position.set(-3, 2.5, -2.5);
  scene.add(rim);

  // A soft floor that fades into the stage's background.
  const floor = new T.Mesh(
    new T.CircleGeometry(9, 64),
    new T.ShadowMaterial({ color: "#020806", opacity: 0.45 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // --- The two sets, sharing one live LCD ---
  const lcdCanvas = document.createElement("canvas");
  lcdCanvas.width = 512;
  lcdCanvas.height = 120;
  const lcdContext = lcdCanvas.getContext("2d")!;
  const lcdTexture = new T.CanvasTexture(lcdCanvas);
  lcdTexture.colorSpace = T.SRGBColorSpace;
  lcdTexture.anisotropy = 8;

  await breathe();
  const safe = createSafe(lcdTexture, paintLettering());
  scene.add(safe.group);
  await breathe();
  const circuit = createCircuit(lcdTexture);
  circuit.group.position.copy(CIRCUIT_AT);
  scene.add(circuit.group);

  // --- Drawing on demand ---
  let dirty = true;
  const requestFrame = () => (dirty = true);
  controls.addEventListener("change", requestFrame);

  let portrait: boolean | null = null;
  const resize = () => {
    const { clientWidth: width, clientHeight: height } = host;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // A narrow stage steps back so the whole safe stays in view.
    camera.zoom = Math.min(1, camera.aspect / 1.1);
    camera.updateProjectionMatrix();
    // Turning a phone between portrait and landscape moves to the shot made for that shape.
    const nowPortrait = camera.aspect < 1;
    if (portrait !== null && nowPortrait !== portrait) fly(view);
    portrait = nowPortrait;
    requestFrame();
  };
  new ResizeObserver(resize).observe(host);
  resize();

  // --- Moving between views ---
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let view: View = "safe";
  let selected: string | null = null;
  let flight: {
    from: T.Vector3;
    fromTarget: T.Vector3;
    to: Shot;
    t: number;
  } | null = null;

  // A pan past the limits moves the camera back with its center, so the angle never changes.
  const clamped = new T.Vector3();
  controls.addEventListener("change", () => {
    if (flight) return;
    PAN_LIMITS[view].clampPoint(controls.target, clamped);
    if (clamped.equals(controls.target)) return;
    camera.position.add(clamped.sub(controls.target));
    controls.target.add(clamped);
  });

  const timer = new T.Timer();
  const loop = (time: number) => {
    timer.update(time);
    const dt = Math.min(timer.getDelta(), 0.1);
    let moving = safe.animate(dt);
    moving = circuit.animate(dt) || moving;
    if (flight) {
      flight.t = Math.min(1, flight.t + dt / 1.1);
      const e =
        flight.t < 0.5 ? 4 * flight.t ** 3 : 1 - (-2 * flight.t + 2) ** 3 / 2;
      camera.position.lerpVectors(flight.from, flight.to.position, e);
      controls.target.lerpVectors(flight.fromTarget, flight.to.target, e);
      if (flight.t >= 1) flight = null;
      moving = true;
    }
    if (controls.update()) moving = true;
    if (moving || dirty) {
      renderer.render(scene, camera);
      dirty = false;
    }
    requestAnimationFrame(loop);
  };
  // Where the browser can compile shaders in parallel, they compile before the first frame without
  // freezing the page. The poster stays up until then. Elsewhere the first frame compiles them.
  if (renderer.extensions.has("KHR_parallel_shader_compile"))
    await renderer.compileAsync(scene, camera);
  requestAnimationFrame(loop);

  // --- Pointer ---
  const ray = new T.Raycaster();
  const pointer = new T.Vector2();
  let down: { x: number; y: number } | null = null;

  const hit = (event: PointerEvent) => {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    ray.setFromCamera(pointer, camera);
    const targets = view === "safe" ? safe.pressable : circuit.pickable;
    return ray.intersectObjects(targets, true)[0]?.object;
  };
  const partOf = (object: T.Object3D | undefined) => {
    for (let o = object; o; o = o.parent ?? undefined)
      if (typeof o.userData.partId === "string")
        return o.userData.partId as string;
    return null;
  };

  renderer.domElement.addEventListener("pointermove", (event) => {
    if (flight || event.buttons) return;
    const object = hit(event);
    if (view === "circuit") {
      const id = partOf(object);
      circuit.hover(id);
      renderer.domElement.style.cursor = id ? "pointer" : "";
    } else {
      renderer.domElement.style.cursor = object ? "pointer" : "";
    }
    requestFrame();
  });
  renderer.domElement.addEventListener("pointerdown", (event) => {
    down = { x: event.clientX, y: event.clientY };
  });
  renderer.domElement.addEventListener("pointerup", (event) => {
    // A drag turns the view. Only a click (a pointer that barely moved) presses or chooses.
    if (!down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6)
      return;
    down = null;
    const object = hit(event);
    if (view === "circuit") {
      events.onPick(partOf(object));
    } else if (object?.userData.key) {
      events.onKey(object.userData.key as string);
    } else if (object?.userData.lock) {
      events.onLockButton();
    }
  });

  /**
   * Moves the camera to the view's shot. With a part chosen in the circuit view, the camera comes
   * closer, keeping its angle, with the part where the whole circuit's center was.
   */
  function fly(next: View) {
    let to = shot(next, camera.aspect);
    const center =
      next === "circuit" && selected ? circuit.centerOf(selected) : null;
    if (center) {
      const offset = to.target.clone().sub(CIRCUIT_AT.clone().setY(0));
      const target = center.clone().setY(0).add(offset.multiplyScalar(0.45));
      const back = to.position.clone().sub(to.target).multiplyScalar(0.62);
      to = { target, position: target.clone().add(back) };
    }
    if (still.matches) {
      camera.position.copy(to.position);
      controls.target.copy(to.target);
      requestFrame();
    } else {
      flight = {
        from: camera.position.clone(),
        fromTarget: controls.target.clone(),
        to,
        t: 0,
      };
    }
  }

  let lastLcd = "";
  let lastOutputs = "";
  return {
    show(snapshot) {
      // Called on every frame. Anything is redrawn only when the firmware shows something new.
      const lcdKey = `${snapshot.lcd[0].join()}|${snapshot.lcd[1].join()}|${+snapshot.backlight}`;
      if (lcdKey !== lastLcd) {
        drawLcd(
          lcdContext,
          snapshot.lcd,
          lcdCanvas.width,
          lcdCanvas.height,
          lcdStyle(snapshot.backlight),
          snapshot.customChars,
        );
        lcdTexture.needsUpdate = true;
        lastLcd = lcdKey;
        requestFrame();
      }
      const { redLed, greenLed, light, triesLit, servo } = snapshot;
      const outputs = `${+redLed}${+greenLed}${+light}${triesLit}${servo}`;
      if (outputs !== lastOutputs) {
        lastOutputs = outputs;
        safe.show(snapshot);
        circuit.show(snapshot);
        requestFrame();
      }
    },
    setView(next) {
      if (next === view && !flight) return;
      view = next;
      circuit.hover(null);
      renderer.domElement.style.cursor = "";
      fly(next);
    },
    select(id) {
      circuit.select(id);
      selected = id;
      if (view === "circuit") fly(view);
      requestFrame();
    },
    press(keyName) {
      safe.press(keyName);
    },
    tone(ms) {
      circuit.tone(ms);
    },
    resetView() {
      fly(view);
    },
  };
}
