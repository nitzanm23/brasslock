/**
 * BrassLock emulator: LiquidCrystal_I2C.h.
 *
 * Stands in for the LiquidCrystal I2C library (Frank de Brabander) in the browser build. It keeps
 * what an HD44780 display holds: the characters in each row, the eight custom characters, the
 * cursor, and the backlight. The page reads them to draw the LCD.
 */

#ifndef BRASSLOCK_EMULATOR_LIQUIDCRYSTAL_I2C_H
#define BRASSLOCK_EMULATOR_LIQUIDCRYSTAL_I2C_H

#include "Arduino.h"

class LiquidCrystal_I2C {
 public:
  LiquidCrystal_I2C(uint8_t address, uint8_t columns, uint8_t rows) {
    (void)address;
    (void)columns;
    (void)rows;
  }

  void init();
  void clear();
  void backlight();
  void noBacklight();
  void setCursor(uint8_t column, uint8_t row);
  /** Defines custom character `slot` (0-7) from eight rows of five dots. */
  void createChar(uint8_t slot, uint8_t rows[]);
  size_t print(const char *text);
};

#endif
