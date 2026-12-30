<a id="top"></a>

<div align="center">

  <img src="./public/brand/logo.svg" alt="BrassLock logo" width="420" />

  <h1>🔐 BrassLock</h1>

  <h3>An Arduino keypad safe whose own sketch runs in the browser through WebAssembly, with a 3D safe and an interactive circuit, built with Three.js and TypeScript.</h3>

  <p>
    <a href="https://nitzanm23.github.io/brasslock/">
      <img src="https://img.shields.io/badge/🌐_Live_Demo-Visit-4CAF50?style=for-the-badge" alt="Open the live demo" />
    </a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/Arduino-00878F?logo=arduino&logoColor=white" alt="Arduino" />
    <img src="https://img.shields.io/badge/C++-00599C?logo=cplusplus&logoColor=white" alt="C++" />
    <img src="https://img.shields.io/badge/WebAssembly-654FF0?logo=webassembly&logoColor=white" alt="WebAssembly" />
    <img src="https://img.shields.io/badge/Three.js-000000?logo=threedotjs&logoColor=white" alt="Three.js" />
    <img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white" alt="Vite" />
    <img src="https://img.shields.io/badge/Tinkercad-1477D1?logo=autodesk&logoColor=white" alt="Tinkercad" />
    <img src="https://img.shields.io/badge/Tests-Vitest-6E9F18?logo=vitest&logoColor=white" alt="Tested with Vitest" />
    <a href="https://github.com/nitzanm23/brasslock/actions/workflows/ci.yml">
      <img src="https://github.com/nitzanm23/brasslock/actions/workflows/ci.yml/badge.svg" alt="CI status" />
    </a>
  </p>

</div>

<p align="center">
  <img src="./docs/demo.gif" alt="BrassLock demo on desktop: typing 1234 opens the 3D safe, the circuit view explains the distance sensor, the LCD, and the servo with their wires, and D locks the safe again" width="640" />
</p>

---

## 🎯 Overview

**BrassLock** is an Arduino Uno keypad safe that anyone can try without the hardware. The page runs the **same Arduino sketch** that goes on the board: clang compiles it, together with a small emulator of the Arduino core and libraries, to a 14.5 KB WebAssembly module, and the page stands in for the keypad, the two sensors, the EEPROM, and the speaker. Every line on the LCD and every beep comes from that sketch.

Around it is a 3D safe you open with the keypad, and a 3D model of its circuit: choose any of its 12 parts to see what it does and where each wire goes. The same sketch runs in a [public Tinkercad circuit](https://www.tinkercad.com/things/51fdZuPJhyM-brasslock), and CI compiles it for a real Uno on every push.

> **Scope:** A portfolio demonstration. The Arduino sketch is meant for real hardware and is compiled in CI, but this repository does not ship a board. The PIN is `1234` until you change it. The browser version saves its EEPROM in `localStorage` on your device.

---

## 🧭 How It Works

1. Type **1234** on the keypad (or your keyboard). The bolts retract, the door swings open, the light comes on, and the LCD shows the temperature inside.
2. Press **D** or the red **lock button** to close it. Three wrong PINs lock the keypad for a minute, and unplugging does not reset that.
3. Press **A** to change the PIN: the current one first, then the new one twice. **B** turns the sound off and on, **C** deletes a digit, and **\*** cancels.
4. Walk away: under **On the bench**, move "Someone at the safe" past 80 cm. 3 seconds later the screen goes dark and the keypad stops answering. Leave the safe open and it sounds an alarm instead. Come back, or press **Step up to the safe**, and it wakes.
5. Switch to **Circuit** to see the breadboard. Choose a part, on the mat or in the list, to read its role and follow its wires to the Uno's pins.
6. Open the [Tinkercad circuit](https://www.tinkercad.com/things/51fdZuPJhyM-brasslock) to run the same code in a simulator, or follow **Build it** to wire your own.

---

## ✨ Features

- **The real sketch, live:** The Arduino sketch runs unchanged in the page through WebAssembly, on an emulated Uno. TypeScript only passes inputs in and draws the outputs.
- **A 3D safe:** Enamel, brass, and a working door. Bolts retract before the door swings, keys press in 3D as you type, and inside are gold bars, a ring in its box, banknotes, coins, a sealed envelope, and a pocket watch set to the moment the safe was opened.
- **A safe that knows you are there:** An HC-SR04 ultrasonic sensor on the door wakes the LCD and the keypad when someone comes within 80 cm. 3 seconds after they leave, both sleep and anything half-typed is dropped. A safe left open shows "Safe left open", blinks its red LED, and beeps every 4 seconds until someone comes back. The lock button always works, so a broken sensor can never keep the owner out.
- **A 3D circuit you can read:** All 12 parts on a breadboard, every wire colored by what it carries (5 V, ground, keypad rows and columns, I2C, signals). Choosing a part highlights it, dims the other wires, and flies the camera closer. **Whole circuit**, or a click on the empty mat, returns to the overview.
- **Free camera:** Drag to turn, right-drag, Shift-drag, or two fingers to move, scroll or pinch to zoom, and **Reset view** to return. The view stays near the model, so it is never lost.
- **A faithful device panel:** A 16x2 LCD drawn with the HD44780's dot-matrix font (dark when its backlight sleeps), the red, green, and try LEDs, the 4x4 keypad, and the lock button. The PIN hint follows the PIN saved in the sketch's EEPROM.
- **A bench for the world around it:** Move someone toward or away from the safe, set the temperature the sensor reads, skip ahead a minute to test the lockout or the open-door reminder, mute the speaker, or reset to factory settings.
- **Accessible controls:** Full keyboard use (Backspace for C, Escape for \*), screen-reader announcements in words rather than stars, key names that match their labels, visible focus, and reduced motion respected.

---

## 🧠 Technical Highlights

- **One sketch, three places:** `brasslock.ino` is a plain Arduino sketch in one file, with `setup()`, `loop()`, functions, and `millis()`. The same file goes on the Uno, is pasted into Tinkercad as it is, and compiles to WebAssembly for the page, so a fix reaches all three.
- **An emulated Uno for the browser:** `firmware/emulator/` stands in for `Arduino.h` and the five libraries, and plays the parts around the board: the pins and the clock, the interrupt on D3, the LCD's memory, the HC-SR04 answering each ping, the lock button, and the TMP36. It runs `loop()` once per simulated millisecond. It is not part of the safe. It only lets the sketch run unchanged.
- **No runtime:** clang compiles the sketch and the emulator for `wasm32` as GNU C++11, like the Arduino AVR core, with no standard library and no Emscripten runtime (`-nostdlib -ffreestanding`).
- **21 signals on 20 pins:** The Uno has 20 I/O pins and the safe needs 21 signals. The interior light and the green LED mean the same thing, so they share D0, and the sensor's TRIG rides that line too. The sensor pings when TRIG falls after 10 µs high, so the sketch sends a 10 µs pulse up while D0 is low and a 10 µs dip down while it is high. Both are far too short to see. ECHO takes D3, freed by the green LED.
- **Never blocking:** The sketch has no `delay()`. ECHO is timed by interrupt INT1 on D3, sounds wait in a short queue, and messages expire on their own, so a key is never missed.
- **Saved safely:** The PIN, silent mode, and failed tries are stored as a 10-byte EEPROM record with a version and a checksum, written only where bytes changed. A damaged or foreign record is ignored, and a lockout survives a power cut.
- **Honest sensor math:** The TMP36 reading uses integer math in tenths of a degree, with the 10-bit converter's steps, so 22 °C reads 21.7 °C exactly as on the board. Distance is the echo's length divided by 58 µs per centimeter.
- **Tinkercad-ready as it is:** Tinkercad accepts only the headers of its own libraries, and writes a declaration for every function at the top of the file, before anything else. The sketch includes exactly the five libraries and declares no types of its own, so it pastes in unchanged. A test enforces both, and CI compiles the same file for the Uno.
- **The LCD's degree sign everywhere:** The HD44780's degree sign (`0xDF`) exists only in its common character ROM, so the sketch stores it as a custom character, which looks the same on any LCD, in Tinkercad, and on the page.
- **The generated file kept honest:** The `.wasm` is committed so the site builds without clang. CI rebuilds it from the sketch and the emulator, byte for byte, and fails if it differs.
- **The 3D view stays light:** Three.js loads in its own chunk at the first sign of a visitor (a pointer, touch, key, scroll, or focus). Until then a render of the same safe (a portrait one on phones) holds the stage, and the controls already run it. Frames render only when something moves, and shaders compile in parallel where the browser supports it. Lighthouse scores 99 to 100 in every category. Without WebGL, the controls still run the safe.

---

## 🏗️ Architecture

```mermaid
flowchart LR
    sketch["firmware/brasslock/brasslock.ino<br/>the Arduino sketch"] --> uno["Arduino Uno"]
    sketch --> tinkercad["Tinkercad<br/>pasted as it is"]
    sketch --> wasm["brasslock.wasm"]
    emulator["firmware/emulator<br/>Arduino core, libraries, parts"] --> wasm
    wasm --> device["src/firmware/device.ts<br/>clock, storage, sensors"]
    device --> panel["src/ui/panel.ts<br/>LCD, LEDs, keypad"]
    device --> stage["src/scene/*<br/>3D safe and circuit"]
    parts["src/circuit/parts.ts<br/>parts and wiring"] --> stage
    parts --> circuitUi["src/ui/circuit.ts<br/>inspector, Build it table"]
```

| Part                    | Responsibility                                                                         | Runs on                      |
| ----------------------- | -------------------------------------------------------------------------------------- | ---------------------------- |
| `firmware/brasslock/`   | The Arduino sketch: the safe's rules, the screen, the sensors, the EEPROM, the pins    | Arduino Uno, Tinkercad, wasm |
| `firmware/emulator/`    | `Arduino.h`, the five libraries, and the parts around the board, for the browser build | Browser                      |
| `src/firmware/`         | Loads the module, feeds it time, keys, and both sensors. Draws the dot-matrix LCD      | Browser                      |
| `src/circuit/`          | Every part, its role, and its connections. Checked against the sketch's pins in tests  | Browser, tests               |
| `src/scene/`            | The Three.js stage, the safe and circuit models with their parts, and the LED colors   | Browser (lazy)               |
| `src/ui/`, `src/audio/` | The device panel, the circuit inspector, and the buzzer sound                          | Browser                      |

---

## 🔌 Wiring

| Uno pin    | Part                                          | Notes                                        |
| ---------- | --------------------------------------------- | -------------------------------------------- |
| D0         | Interior light (NPN), green LED, HC-SR04 TRIG | The "safe open" line, with 10 µs pings on it |
| D1         | Micro servo                                   | The bolt                                     |
| D2         | Red LED (220 Ω)                               |                                              |
| D3         | HC-SR04 ECHO                                  | Interrupt INT1                               |
| D4-D7      | Keypad columns C4-C1                          |                                              |
| D8         | Piezo buzzer                                  |                                              |
| D9         | Lock button (10 kΩ pull-down)                 | Pressed = HIGH                               |
| D10-D12    | Three try LEDs (220 Ω each)                   |                                              |
| D13, A0-A2 | Keypad rows R4, R1-R3                         |                                              |
| A3         | TMP36 output                                  | Needs an analog pin                          |
| A4, A5     | LCD I2C backpack (SDA, SCL), address 0x27     | The Uno's fixed I2C pins                     |

The same table, part by part, is on the page under **Build it**, generated from `src/circuit/parts.ts`.

---

## 🧪 Testing

The project has **48 tests** written with [Vitest](https://vitest.dev/). They run the compiled `brasslock.wasm` itself, so they test the sketch that ships, not a copy of it:

```bash
npm test
```

| File                     | What it checks                                                                                                                                                                                                                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tests/firmware.test.ts` | The sketch through WebAssembly: opening, locking, the lockout and its countdown, PIN changes, timeouts, silent mode, reminders, the TMP36, the distance sensor (the screen and keypad waking and sleeping, the left-open alarm, the lock button as a backup), EEPROM records, factory reset                              |
| `tests/circuit.test.ts`  | The 3D circuit's pins match the sketch, all 20 Uno pins are used and only D0 is shared, every connection is real, and the sketch stays one file with only Tinkercad's libraries and no types of its own                                                                                                                  |
| `tests/page.test.ts`     | The real page in a simulated browser ([happy-dom](https://github.com/capricorn86/happy-dom)): the keypad and keyboard, screen-reader text, LEDs, the PIN hint, the bench tools, the keypad turning off with nobody near, the circuit inspector, the wiring table, the source link's name on narrow screens, and metadata |
| `tests/menu.test.ts`     | The masthead's Menu button on narrow screens: starts closed, opens with focus on the first link, closes on Escape, a link, or a click outside                                                                                                                                                                            |

`npm run check` runs the type check, ESLint, Prettier, and the tests together. CI also compiles the sketch for the Arduino Uno, checks the C++ with `clang-format`, and rebuilds the WebAssembly module. The built page was checked in Chrome from 320 px to 1440 px, with `html-validate`, and with Lighthouse.

---

## 🧰 Tech Stack

- **Arduino Uno** sketch in Arduino C++, with the Keypad, LiquidCrystal I2C, Servo, Wire, and EEPROM libraries
- **Parts:** 4x4 keypad, 16x2 I2C LCD, micro servo, HC-SR04 ultrasonic sensor, TMP36, piezo buzzer, LEDs, a push button, and a bulb with an NPN transistor
- **clang + wasm-ld** to build the WebAssembly module from the sketch and a small Arduino emulator, with no Emscripten runtime
- **TypeScript 6.0 (strict)** and **Vite 8**, with no UI framework
- **Three.js 0.187:** the 3D safe and circuit, OrbitControls, RoomEnvironment lighting
- **Web APIs:** WebAssembly, Canvas 2D for the LCD and the watch face, Web Audio for the buzzer, `localStorage` for the EEPROM
- **Fonts:** Zilla Slab and Atkinson Hyperlegible Next, self-hosted with Fontsource. The LCD uses a 5x7 dot-matrix font
- **Vitest** with **happy-dom** for the page tests
- **ESLint 10 + typescript-eslint, Prettier**, and **clang-format** (Google style, 100 columns) for the C++
- **GitHub Actions:** Arduino compile (`arduino/compile-sketches`), firmware rebuild check, site checks, HTML validation, Lighthouse CI, and GitHub Pages deployment

---

## 📁 Project Structure

```text
brasslock/
├── index.html              # the page: masthead, 3D stage, device panel, and the story sections
├── firmware/
│   ├── brasslock/          # the Arduino sketch, one file
│   └── emulator/           # Arduino.h, the libraries, and the parts, for the browser build
├── src/
│   ├── main.ts             # entry point: starts the firmware, the panel, and later the 3D stage
│   ├── firmware/           # brasslock.wasm (generated), the device wrapper, the LCD renderer
│   ├── circuit/            # parts, roles, and wiring
│   ├── scene/              # Three.js stage, safe and circuit models and their parts, LED colors
│   ├── ui/                 # device panel, circuit inspector, masthead menu
│   ├── audio/              # buzzer sound
│   └── styles/             # tokens, base, bench, story sections
├── scripts/                # build-firmware.mjs (the WebAssembly module), verify-build.mjs
├── tests/                  # firmware, circuit, and page tests
├── public/                 # logo, icons, posters, social preview, manifest, sitemap
├── docs/                   # README screenshots, demo GIF, signatures
├── .clang-format           # C++ style for the sketch and the emulator
└── .github/                # CI workflow, Dependabot, html-validate, and Lighthouse settings
```

---

## 🚀 Getting Started

### Run locally

Requires Node.js 24 (see `.nvmrc`) or 22.13+:

```bash
npm ci
npm run dev
```

Then open the address Vite prints (usually `http://localhost:5173`).

| Command                  | Purpose                                                            |
| ------------------------ | ------------------------------------------------------------------ |
| `npm run dev`            | Development server with hot reload                                 |
| `npm test`               | Run the test suite once                                            |
| `npm run check`          | Type check, ESLint, Prettier check, and tests                      |
| `npm run build`          | Type check, production build to `dist/`, and build verification    |
| `npm run build:firmware` | Rebuild `brasslock.wasm` from the sketch (needs clang and wasm-ld) |
| `npm run preview`        | Serve the production build                                         |
| `npm run format`         | Format every file with Prettier                                    |

### In Tinkercad

Open the [BrassLock circuit](https://www.tinkercad.com/things/51fdZuPJhyM-brasslock) and choose **Copy and Tinker** for your own copy. The code is already in it. Start the simulation and enter 1234. While it runs:

- Click the **distance sensor** and drag its target within 80 cm before you type: with nobody near, the screen sleeps and the keypad is off. Drag it away while the safe is open to hear the left-open alarm.
- Click the **TMP36** and move its slider to set the temperature. The LCD shows it while the safe is open. Tinkercad starts the sensor at room temperature, so the number stays the same until you move it.

<p align="center">
  <img src="./docs/screenshots/tinkercad.png" alt="The BrassLock circuit in Tinkercad: an Arduino Uno and a breadboard wired to the keypad, the LCD showing Enter your PIN, the servo, the bulb, the LEDs, the buzzer, the TMP36, the lock button, and the HC-SR04" width="70%" />
</p>

After changing the sketch, paste [`firmware/brasslock/brasslock.ino`](firmware/brasslock/brasslock.ino) into **Code → Text** as it is.

### On a real Arduino Uno

1. Wire the parts as in the [Wiring](#-wiring) table (or the page's circuit view).
2. In the Arduino IDE, install **Keypad** (Mark Stanley, Alexander Brevig) and **LiquidCrystal I2C** (Frank de Brabander) from the Library Manager. Servo, Wire, and EEPROM come with the IDE.
3. Open `firmware/brasslock/brasslock.ino`, choose **Arduino Uno**, and upload.

D0 and D1 are also the USB serial pins, and the parts on D0 load the line the upload uses. Disconnect the D0 wire while uploading, then plug it back in.

### CI & deployment

Every push and pull request runs [`ci.yml`](.github/workflows/ci.yml) with three jobs: the sketch is compiled for `arduino:avr:uno`. The C++ formatting is checked and the WebAssembly module is rebuilt with clang and compared with the committed one. And the site runs `npm run check`, the production build with `DEPLOY_BASE=/brasslock/`, `html-validate`, and Lighthouse CI, which fails the run if Accessibility, Best Practices, or SEO drop below 95, if Performance drops below 80 on the median of three runs, or if a page's JavaScript outgrows its budget. Pushes to `main` that pass all three publish that same `dist/` folder to GitHub Pages. Dependabot opens grouped quarterly updates for npm packages and the workflow's actions.

---

## 📸 Screenshots

<table>
  <tr>
    <td width="64%" valign="top"><img src="./docs/screenshots/desktop.png" alt="BrassLock on desktop: the safe open in 3D, the LCD showing Safe open and the inside temperature, and the keypad" width="100%" /></td>
    <td width="18%" valign="top"><img src="./docs/screenshots/mobile.png" alt="BrassLock on mobile with the closed safe and its distance sensor below the keypad" width="100%" /></td>
    <td width="18%" valign="top"><img src="./docs/screenshots/mobile-open.png" alt="The safe open on mobile, its door swung wide and the shelves lit" width="100%" /></td>
  </tr>
</table>

<details>
  <summary>More views (inside the safe, circuit, the distance sensor, PIN change, lockout, Build it)</summary>
  <br />
  <img src="./docs/screenshots/page-inside.jpg" alt="Inside the open safe: gold bars, a pocket watch, a ring box, banknotes, coins, and a sealed envelope" width="49%" />
  <img src="./docs/screenshots/page-circuit.jpg" alt="Circuit view: all parts on the breadboard with the wire color legend" width="49%" />
  <img src="./docs/screenshots/page-part.jpg" alt="The HC-SR04 distance sensor chosen: its role, its four wires, and the camera closer" width="49%" />
  <img src="./docs/screenshots/page-change-pin.jpg" alt="Changing the PIN: the LCD asks to repeat the new PIN" width="49%" />
  <img src="./docs/screenshots/page-lockout.jpg" alt="Lockout after three wrong PINs: the red LED on and the LCD counting down" width="49%" />
  <img src="./docs/screenshots/page-build.jpg" alt="Build it: the wiring table and the Tinkercad steps" width="49%" />
</details>

<details>
  <summary>Mobile: keypad and circuit</summary>
  <br />
  <img src="./docs/screenshots/mobile-keypad.png" alt="The keypad on mobile, two digits entered" width="24%" />
  <img src="./docs/screenshots/mobile-circuit.png" alt="The circuit view on mobile" width="24%" />
  <img src="./docs/screenshots/mobile-part.png" alt="The LCD part explained on mobile" width="24%" />
</details>

---

## 🔭 Possible Improvements

- Add browser end-to-end tests (for example Playwright) that open the safe in the 3D view in CI.
- Move the keypad to an I2C expander (PCF8574), freeing seven pins so D0 and D1 can return to the serial port for debugging.
- Let the camera's distance from the 3D safe drive the distance sensor, so walking up to it on screen wakes the LCD.

---

## 🙏 Credits & License

- **Artwork and 3D models:** The logo, icons, and both 3D models are my own design, built in code.
- **LCD font:** [oled-font-5x7](https://github.com/noopkat/oled-font-5x7) by Suz Hinton (MIT).
- **Fonts & libraries:** Zilla Slab and Atkinson Hyperlegible Next (OFL 1.1, self-hosted with [Fontsource](https://fontsource.org/)), Three.js (MIT). The Arduino libraries (Keypad, LiquidCrystal I2C, Servo, Wire, EEPROM) are used, not included.
- **License:** My own code is released under the [MIT License](LICENSE). Third-party assets above keep their own terms.

---

## 👤 About Me

<div align="center">

  <h3>NM Dev · Nitzan Mizrachi</h3>

  <p>
    <a href="https://nm-dev.com">
      <img src="https://img.shields.io/badge/Portfolio-Visit-FF5722?style=for-the-badge&logo=google-chrome&logoColor=white" alt="Visit my portfolio" />
    </a>
    <a href="https://www.linkedin.com/in/nitzan-mizrachi/">
      <img src="https://img.shields.io/badge/LinkedIn-Connect-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white" alt="Connect on LinkedIn" />
    </a>
    <a href="mailto:nitzanm23@gmail.com">
      <img src="https://img.shields.io/badge/Email-Contact-D14836?style=for-the-badge&logo=gmail&logoColor=white" alt="Contact by email" />
    </a>
    <a href="https://github.com/nitzanm23">
      <img src="https://img.shields.io/badge/GitHub-Profile-181717?style=for-the-badge&logo=github&logoColor=white" alt="View my GitHub profile" />
    </a>
  </p>

  <table align="center">
    <tr>
      <td align="center">
        <img src="./docs/branding/ascii-signature.png" alt="NM Dev ASCII signature" width="250" />
      </td>
      <td align="center">
        <img src="./docs/branding/handwritten-signature.png" alt="Nitzan Mizrachi handwritten signature" width="250" />
      </td>
    </tr>
  </table>

  <p><a href="#top">⬆ Back to top</a></p>

</div>
