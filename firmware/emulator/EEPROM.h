/**
 * BrassLock emulator: EEPROM.h.
 *
 * Stands in for the EEPROM library in the browser build: the Uno's 1 KB of EEPROM, which the page
 * keeps in localStorage between visits.
 */

#ifndef BRASSLOCK_EMULATOR_EEPROM_H
#define BRASSLOCK_EMULATOR_EEPROM_H

#include "Arduino.h"

class EEPROMClass {
 public:
  uint8_t read(int address);
  void write(int address, uint8_t value);
};

extern EEPROMClass EEPROM;

#endif
