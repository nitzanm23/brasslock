/**
 * BrassLock emulator: Wire.h.
 *
 * Stands in for the Wire (I2C) library in the browser build. The LCD is simulated directly, so the
 * bus itself has nothing to do.
 */

#ifndef BRASSLOCK_EMULATOR_WIRE_H
#define BRASSLOCK_EMULATOR_WIRE_H

#include "Arduino.h"

class TwoWire {
 public:
  void begin() {
  }
};

extern TwoWire Wire;

#endif
