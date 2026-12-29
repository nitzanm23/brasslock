/**
 * BrassLock: the parts of the circuit in 3D.
 *
 * Each part is built at its place on the cutting mat and registered with the kit: its meshes
 * join the part's group so it can be chosen, and the points where its wires land are recorded as
 * anchors ("partId:pin"). The circuit model (circuit-model.ts) adds the wires between them.
 */

import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { LED_COLORS, ledMaterial } from "./palette";

// --- Layout (meters, 1 unit = 10 cm) ---
export const UNO = new T.Vector3(-0.62, 0, 0.62);
export const BOARD = new T.Vector3(0.05, 0, -0.1); // breadboard center
export const BOARD_SIZE = { w: 1.7, d: 0.56 };
export const PLUS_RAIL_Z = BOARD.z - BOARD_SIZE.d / 2 + 0.05;
export const MINUS_RAIL_Z = BOARD.z - BOARD_SIZE.d / 2 + 0.1;

/** Where each Arduino pin sits on the Uno's headers. */
export function unoPin(name: string): T.Vector3 {
  const digital = name.match(/^D(\d+)$/);
  if (digital)
    return new T.Vector3(
      UNO.x + 0.3 - Number(digital[1]) * 0.026,
      0.05,
      UNO.z - 0.245,
    );
  const analog = name.match(/^A(\d)$/);
  if (analog)
    return new T.Vector3(
      UNO.x + 0.15 + Number(analog[1]) * 0.026,
      0.05,
      UNO.z + 0.245,
    );
  if (name === "5V") return new T.Vector3(UNO.x - 0.02, 0.05, UNO.z + 0.245);
  return new T.Vector3(UNO.x + 0.02, 0.05, UNO.z + 0.245); // GND
}

/** What every part builder uses: materials, shapes, and where to register meshes and anchors. */
export interface PartKit {
  group: T.Group;
  /** "partId:pin" -> where its wire lands. */
  anchors: Map<string, T.Vector3>;
  partGroups: Map<string, T.Group>;
  pickable: T.Object3D[];
  mat: (
    color: string,
    extra?: T.MeshStandardMaterialParameters,
  ) => T.MeshStandardMaterial;
  box: (
    w: number,
    h: number,
    d: number,
    material: T.Material,
    r?: number,
  ) => T.Mesh;
  placed: (mesh: T.Mesh, at: T.Vector3) => T.Mesh;
  /** Adds a mesh to a part's group, casting and receiving shadows, and makes it pickable. */
  add: (id: string, object: T.Object3D) => T.Object3D;
}

/** A kit that builds into `group`. */
export function createKit(group: T.Group): PartKit {
  const anchors = new Map<string, T.Vector3>(); // "partId:pin" -> where its wire lands
  const partGroups = new Map<string, T.Group>();
  const pickable: T.Object3D[] = [];

  const mat = (color: string, extra: T.MeshStandardMaterialParameters = {}) =>
    new T.MeshStandardMaterial({ color, roughness: 0.55, ...extra });
  const box = (
    w: number,
    h: number,
    d: number,
    material: T.Material,
    r = 0.006,
  ) =>
    new T.Mesh(
      new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2)),
      material,
    );
  /** A mesh moved to `at` (position is read-only on Object3D, so it is copied into). */
  const placed = (mesh: T.Mesh, at: T.Vector3) => {
    mesh.position.copy(at);
    return mesh;
  };
  const add = (id: string, object: T.Object3D) => {
    let partGroup = partGroups.get(id);
    if (!partGroup) {
      partGroup = new T.Group();
      partGroup.userData.partId = id;
      partGroups.set(id, partGroup);
      group.add(partGroup);
    }
    object.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    partGroup.add(object);
    pickable.push(object);
    return object;
  };
  return { group, anchors, partGroups, pickable, mat, box, placed, add };
}

/** The green cutting mat with its grid, under everything. */
export function addCuttingMat({ group }: PartKit): void {
  const matCanvas = document.createElement("canvas");
  matCanvas.width = matCanvas.height = 1024;
  const g = matCanvas.getContext("2d")!;
  g.fillStyle = "#1c3a2f";
  g.fillRect(0, 0, 1024, 1024);
  g.strokeStyle = "rgba(225, 240, 228, 0.13)";
  for (let i = 0; i <= 1024; i += 32) {
    g.lineWidth = i % 160 === 0 ? 2 : 1;
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i, 1024);
    g.moveTo(0, i);
    g.lineTo(1024, i);
    g.stroke();
  }
  const matTexture = new T.CanvasTexture(matCanvas);
  matTexture.colorSpace = T.SRGBColorSpace;
  const cuttingMat = new T.Mesh(
    new T.BoxGeometry(3.4, 0.01, 2.4),
    new T.MeshStandardMaterial({ map: matTexture, roughness: 0.9 }),
  );
  cuttingMat.position.y = -0.005;
  cuttingMat.receiveShadow = true;
  group.add(cuttingMat);
}

/** The Arduino Uno: board, chip, USB socket, and headers. Its 5V and GND feed the rails. */
export function addUno({ add, box, mat, anchors }: PartKit): void {
  const pcb = box(0.686, 0.016, 0.534, mat("#1b6aa0", { roughness: 0.45 }));
  pcb.position.set(UNO.x, 0.008, UNO.z);
  add("uno", pcb);
  const chip = box(0.36, 0.03, 0.08, mat("#111"));
  chip.position.set(UNO.x + 0.05, 0.03, UNO.z + 0.08);
  add("uno", chip);
  const usb = box(
    0.12,
    0.1,
    0.14,
    mat("#b9c0c4", { metalness: 0.9, roughness: 0.3 }),
  );
  usb.position.set(UNO.x - 0.33, 0.06, UNO.z - 0.12);
  add("uno", usb);
  for (const z of [UNO.z - 0.245, UNO.z + 0.245]) {
    const header = box(0.42, 0.06, 0.03, mat("#141414"));
    header.position.set(UNO.x + 0.13, 0.04, z);
    add("uno", header);
  }
  // The Uno's own power pins feed the rails.
  anchors.set("uno:5V", unoPin("5V"));
  anchors.set("uno:GND", unoPin("GND"));
}

/** The breadboard, with its red and blue power rails printed on top. */
export function addBreadboard({ group, mat }: PartKit): void {
  const holes = document.createElement("canvas");
  holes.width = 1024;
  holes.height = 340;
  const h = holes.getContext("2d")!;
  h.fillStyle = "#ece9e1";
  h.fillRect(0, 0, 1024, 340);
  h.fillStyle = "#c33";
  h.fillRect(20, 18, 984, 4);
  h.fillStyle = "#35c";
  h.fillRect(20, 62, 984, 4);
  h.fillStyle = "#5d5a52";
  for (let x = 26; x < 1000; x += 16)
    for (const y of [
      30,
      44,
      ...Array.from({ length: 10 }, (_, i) => 100 + i * 20 + (i > 4 ? 20 : 0)),
    ])
      h.fillRect(x, y, 6, 6);
  const boardTexture = new T.CanvasTexture(holes);
  boardTexture.colorSpace = T.SRGBColorSpace;
  const breadboard = new T.Mesh(
    new T.BoxGeometry(BOARD_SIZE.w, 0.05, BOARD_SIZE.d),
    [
      mat("#e2ded4"),
      mat("#e2ded4"),
      new T.MeshStandardMaterial({ map: boardTexture, roughness: 0.7 }),
      mat("#e2ded4"),
      mat("#e2ded4"),
      mat("#e2ded4"),
    ],
  );
  breadboard.position.set(BOARD.x, 0.025, BOARD.z);
  breadboard.receiveShadow = true;
  group.add(breadboard);
}

/** The 4 x 4 membrane keypad and its ribbon cable. */
export function addKeypad({ add, box, mat, placed, anchors }: PartKit): void {
  const KEYPAD = new T.Vector3(1.05, 0, 0.62);
  add(
    "keypad",
    placed(box(0.7, 0.012, 0.78, mat("#1b1b1d")), KEYPAD.clone().setY(0.006)),
  );
  for (let i = 0; i < 16; i++) {
    const letter = i % 4 === 3 || i >= 12;
    const key = box(
      0.13,
      0.014,
      0.13,
      mat(letter ? "#df7e86" : "#8fc4e8"),
      0.02,
    );
    key.position.set(
      KEYPAD.x - 0.24 + (i % 4) * 0.16,
      0.018,
      KEYPAD.z - 0.22 + Math.floor(i / 4) * 0.16,
    );
    add("keypad", key);
  }
  const ribbon = box(0.26, 0.004, 0.2, mat("#cfc6b0"));
  ribbon.position.set(KEYPAD.x, 0.004, KEYPAD.z - 0.49);
  add("keypad", ribbon);
  ["R1", "R2", "R3", "R4", "C1", "C2", "C3", "C4"].forEach((pin, i) =>
    anchors.set(
      `keypad:${pin}`,
      new T.Vector3(KEYPAD.x - 0.105 + i * 0.03, 0.02, KEYPAD.z - 0.58),
    ),
  );
}

/** The LCD with its I2C backpack, showing the live LCD texture. */
export function addLcd(
  { add, box, mat, placed, anchors }: PartKit,
  lcdTexture: T.Texture,
): void {
  const LCD = new T.Vector3(1.02, 0, -0.86);
  add(
    "lcd",
    placed(box(0.8, 0.02, 0.36, mat("#2a7a3a")), LCD.clone().setY(0.04)),
  );
  const frame = box(0.7, 0.03, 0.22, mat("#0d0f12"));
  frame.position.set(LCD.x, 0.06, LCD.z);
  add("lcd", frame);
  const screen = new T.Mesh(
    new T.PlaneGeometry(0.62, 0.15),
    new T.MeshBasicMaterial({ map: lcdTexture, toneMapped: false }),
  );
  screen.rotation.x = -Math.PI / 2;
  screen.position.set(LCD.x, 0.0765, LCD.z);
  add("lcd", screen);
  ["GND", "VCC", "SDA", "SCL"].forEach((pin, i) =>
    anchors.set(
      `lcd:${pin}`,
      new T.Vector3(LCD.x - 0.36, 0.05, LCD.z - 0.06 + i * 0.04),
    ),
  );
}

/** The servo. Returns its horn, which turns with the servo's angle. */
export function addServo({ add, box, mat, placed, anchors }: PartKit): T.Group {
  const SERVO = new T.Vector3(-0.32, 0, -0.88);
  add(
    "servo",
    placed(
      box(0.23, 0.2, 0.12, mat("#2f73c9", { roughness: 0.4 })),
      SERVO.clone().setY(0.1),
    ),
  );
  const horn = new T.Group();
  horn.position.set(SERVO.x + 0.05, 0.21, SERVO.z);
  const hornArm = box(0.2, 0.012, 0.035, mat("#f2f0ea"));
  hornArm.position.x = 0.06;
  horn.add(hornArm);
  add("servo", horn);
  ["Signal", "Power", "Ground"].forEach((pin, i) =>
    anchors.set(
      `servo:${pin}`,
      new T.Vector3(SERVO.x - 0.03 + i * 0.03, 0.02, SERVO.z + 0.08),
    ),
  );
  return horn;
}

/** The buzzer. Returns it, so it can pulse when it sounds. */
export function addBuzzer({ add, mat, anchors }: PartKit): T.Mesh {
  const BUZZER = new T.Vector3(0.28, 0, -0.88);
  const buzzer = new T.Mesh(
    new T.CylinderGeometry(0.11, 0.11, 0.08, 40),
    mat("#141516", { roughness: 0.4 }),
  );
  buzzer.position.set(BUZZER.x, 0.04, BUZZER.z);
  add("buzzer", buzzer);
  anchors.set(
    "buzzer:+",
    new T.Vector3(BUZZER.x - 0.04, 0.02, BUZZER.z + 0.11),
  );
  anchors.set(
    "buzzer:−",
    new T.Vector3(BUZZER.x + 0.04, 0.02, BUZZER.z + 0.11),
  );
  return buzzer;
}

/** The interior light: a bulb switched by a transistor, with the light it gives. */
export function addLight({ group, add, mat, anchors }: PartKit) {
  const BULB = new T.Vector3(-1.08, 0, -0.82);
  const bulbGlass = new T.MeshPhysicalMaterial({
    color: "#fff8e6",
    emissive: "#ffcf6e",
    emissiveIntensity: 0,
    roughness: 0.1,
    transmission: 0.4,
    thickness: 0.05,
  });
  const bulb = new T.Mesh(new T.SphereGeometry(0.1, 32, 24), bulbGlass);
  bulb.position.set(BULB.x, 0.2, BULB.z);
  add("light", bulb);
  const socket = new T.Mesh(
    new T.CylinderGeometry(0.05, 0.06, 0.1, 24),
    mat("#a99a7a", { metalness: 0.8, roughness: 0.35 }),
  );
  socket.position.set(BULB.x, 0.06, BULB.z);
  add("light", socket);
  const transistor = new T.Mesh(
    new T.CylinderGeometry(0.03, 0.03, 0.06, 20, 1, false, 0, Math.PI),
    mat("#151515"),
  );
  transistor.position.set(BULB.x + 0.2, 0.03, BULB.z + 0.12);
  add("light", transistor);
  const lampLight = new T.PointLight("#ffcf7a", 0, 1.6, 1.8);
  lampLight.position.set(BULB.x, 0.35, BULB.z);
  group.add(lampLight);
  anchors.set("light:Base", transistor.position.clone().setY(0.06));
  anchors.set("light:Bulb", new T.Vector3(BULB.x - 0.05, 0.02, BULB.z + 0.08));
  anchors.set(
    "light:Emitter",
    transistor.position.clone().add(new T.Vector3(0.03, 0.03, 0)),
  );
  return { bulbGlass, lampLight };
}

/**
 * On the breadboard: the TMP36, the five LEDs with their resistors, and the lock button. Returns
 * the LEDs' materials, in the order red, green, and the three tries.
 */
export function addBoardParts({
  add,
  box,
  mat,
  anchors,
}: PartKit): T.MeshStandardMaterial[] {
  const onBoard = (x: number) => new T.Vector3(x, 0.05, BOARD.z + 0.04);
  const TMP = onBoard(-0.62);
  const tmp36 = new T.Mesh(
    new T.CylinderGeometry(0.035, 0.035, 0.07, 20, 1, false, 0, Math.PI),
    mat("#161616"),
  );
  tmp36.position.copy(TMP).setY(0.09);
  add("tmp36", tmp36);
  anchors.set("tmp36:+Vs", TMP.clone().add(new T.Vector3(-0.03, 0, 0.06)));
  anchors.set("tmp36:Vout", TMP.clone().add(new T.Vector3(0, 0, 0.06)));
  anchors.set("tmp36:GND", TMP.clone().add(new T.Vector3(0.03, 0, 0.06)));

  const ledMaterials: T.MeshStandardMaterial[] = [];
  const led = (id: string, x: number, color: string) => {
    const material = ledMaterial(color, { transparent: true, opacity: 0.9 });
    const body = new T.Mesh(
      new T.CylinderGeometry(0.028, 0.028, 0.05, 20),
      material,
    );
    body.position.set(x, 0.1, BOARD.z + 0.04);
    const dome = new T.Mesh(
      new T.SphereGeometry(0.028, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      material,
    );
    dome.position.y = 0.025;
    body.add(dome);
    add(id, body);
    // Its resistor, between the LED and the row the Arduino wire lands on.
    const resistor = new T.Mesh(
      new T.CylinderGeometry(0.012, 0.012, 0.07, 12),
      mat("#d8c49a"),
    );
    resistor.rotation.x = Math.PI / 2;
    resistor.position.set(x, 0.065, BOARD.z + 0.13);
    add(id, resistor);
    ledMaterials.push(material);
    return new T.Vector3(x, 0.05, BOARD.z + 0.19);
  };
  anchors.set("red-led:Anode", led("red-led", -0.4, LED_COLORS.red));
  anchors.set(
    "red-led:Cathode",
    new T.Vector3(-0.4 + 0.03, 0.05, BOARD.z + 0.04),
  );
  anchors.set("green-led:Anode", led("green-led", -0.24, LED_COLORS.green));
  anchors.set(
    "green-led:Cathode",
    new T.Vector3(-0.24 + 0.03, 0.05, BOARD.z + 0.04),
  );
  [0, 1, 2].forEach((i) =>
    anchors.set(
      `tries-leds:Try ${i + 1}`,
      led("tries-leds", -0.02 + i * 0.13, LED_COLORS.blue),
    ),
  );
  anchors.set("tries-leds:Cathodes", new T.Vector3(0.12, 0.05, BOARD.z + 0.04));

  const BUTTON = onBoard(0.55);
  const buttonBase = box(0.12, 0.04, 0.12, mat("#2b2b2b"));
  buttonBase.position.copy(BUTTON).setY(0.07);
  add("lock-button", buttonBase);
  const cap = new T.Mesh(
    new T.CylinderGeometry(0.035, 0.035, 0.03, 24),
    mat("#c9341f"),
  );
  cap.position.copy(BUTTON).setY(0.1);
  add("lock-button", cap);
  anchors.set(
    "lock-button:Leg 1",
    BUTTON.clone().add(new T.Vector3(-0.05, 0, -0.07)),
  );
  anchors.set(
    "lock-button:Leg 2",
    BUTTON.clone().add(new T.Vector3(0.05, 0, 0.1)),
  );
  return ledMaterials;
}

/** The HC-SR04 distance sensor, standing at the front and looking out. */
export function addSonar({ add, box, mat, placed, anchors }: PartKit): void {
  const SONAR = new T.Vector3(0.24, 0, 0.78);
  add(
    "distance",
    placed(
      box(0.45, 0.2, 0.016, mat("#1d4f8f", { roughness: 0.5 })),
      SONAR.clone().setY(0.12),
    ),
  );
  const crystal = box(0.1, 0.035, 0.03, mat("#c9ccd0", { metalness: 0.8 }));
  crystal.position.set(SONAR.x, 0.2, SONAR.z + 0.015);
  add("distance", crystal);
  for (const dx of [-0.135, 0.135]) {
    const can = new T.Mesh(
      new T.CylinderGeometry(0.08, 0.08, 0.12, 36),
      mat("#c9ccd0", { metalness: 0.85, roughness: 0.3 }),
    );
    can.rotation.x = Math.PI / 2;
    can.position.set(SONAR.x + dx, 0.12, SONAR.z + 0.068);
    add("distance", can);
    const grille = new T.Mesh(
      new T.CircleGeometry(0.066, 36),
      mat("#2a2d2f", { roughness: 0.95 }),
    );
    grille.position.set(SONAR.x + dx, 0.12, SONAR.z + 0.1285);
    add("distance", grille);
  }
  ["VCC", "TRIG", "ECHO", "GND"].forEach((pin, i) =>
    anchors.set(
      `distance:${pin}`,
      new T.Vector3(SONAR.x - 0.045 + i * 0.03, 0.03, SONAR.z - 0.02),
    ),
  );
}
