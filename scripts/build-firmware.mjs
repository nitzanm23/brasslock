/**
 * BrassLock: firmware build.
 *
 * Compiles the Arduino sketch to WebAssembly so the page runs it: firmware/brasslock/brasslock.ino,
 * unchanged, together with the emulator in firmware/emulator/, which stands in for the Arduino
 * core, the libraries, and the parts around the board. The result is src/firmware/brasslock.wasm.
 *
 * Needs clang and wasm-ld. The .wasm is committed, so the site builds without them, and CI rebuilds
 * it and fails if it differs from the sources.
 */

import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const emulator = join(root, "firmware/emulator");
const out = join(root, "src/firmware/brasslock.wasm");

mkdirSync(dirname(out), { recursive: true });
execFileSync(
  "clang++",
  [
    "--target=wasm32",
    // The Arduino AVR core compiles sketches as GNU C++11.
    "-std=gnu++11",
    "-O2",
    "-nostdlib",
    "-ffreestanding",
    "-fno-exceptions",
    "-fno-rtti",
    "-Wall",
    "-Wextra",
    "-Werror",
    // Like the Arduino IDE, include Arduino.h before the sketch.
    `-I${emulator}`,
    "-include",
    "Arduino.h",
    "-Wl,--no-entry",
    "-Wl,--strip-all",
    "-Wl,--export-memory",
    "-o",
    out,
    "-x",
    "c++",
    join(root, "firmware/brasslock/brasslock.ino"),
    join(emulator, "arduino.cpp"),
    join(emulator, "bench.cpp"),
  ],
  { stdio: "inherit" },
);
chmodSync(out, 0o644); // a data file, not a program, whatever mode the linker gave it
console.log(`Built ${out}`);
