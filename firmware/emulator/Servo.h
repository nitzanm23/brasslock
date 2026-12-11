/**
 * BrassLock emulator: Servo.h.
 *
 * Stands in for the Servo library in the browser build. It remembers the angle last written, which
 * the page shows as the bolt.
 */

#ifndef BRASSLOCK_EMULATOR_SERVO_H
#define BRASSLOCK_EMULATOR_SERVO_H

#include "Arduino.h"

class Servo {
 public:
  uint8_t attach(int pin);
  void write(int angle);
  int read();
};

#endif
