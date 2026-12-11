/**
 * BrassLock emulator: Keypad.h.
 *
 * Stands in for the Keypad library (Mark Stanley, Alexander Brevig) in the browser build. The real
 * library scans the rows and columns. Here the page presses a key, and getKey() returns it once,
 * as the library does for one press.
 */

#ifndef BRASSLOCK_EMULATOR_KEYPAD_H
#define BRASSLOCK_EMULATOR_KEYPAD_H

#include "Arduino.h"

#define NO_KEY '\0'
#define makeKeymap(x) ((char *)x)

class Keypad {
 public:
  Keypad(char *keymap, byte *rowPins, byte *colPins, byte rows, byte cols)
      : keymap_(keymap), size_(rows * cols) {
    (void)rowPins;
    (void)colPins;
  }

  /** The key pressed since the last call, or NO_KEY. */
  char getKey();

 private:
  char *keymap_;
  byte size_;
};

#endif
