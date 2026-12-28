/**
 * BrassLock emulator: the simulated board.
 *
 * What a Uno holds while the sketch runs: the clock, the level and mode of each pin, the analog
 * readings, the interrupt handlers, the EEPROM, and the parts the libraries drive (the LCD and the
 * servo). arduino.cpp changes it as the sketch calls the Arduino functions, and bench.cpp, the
 * circuit around the board, reads it and sets the inputs.
 */

#ifndef BRASSLOCK_EMULATOR_BOARD_H
#define BRASSLOCK_EMULATOR_BOARD_H

#include <stdint.h>

const uint8_t PIN_COUNT = 20;
const uint16_t EEPROM_SIZE = 1024;
const uint8_t LCD_ROWS = 2;
const uint8_t LCD_MEMORY = 40;  // an HD44780 keeps 40 characters per row, 16 of them visible
const uint8_t TONE_LOG = 16;

struct Board {
  uint64_t microseconds;  // time since power-on
  uint8_t level[PIN_COUNT];
  uint8_t mode[PIN_COUNT];
  uint16_t analog[6];
  void (*interrupt[2])();
  uint8_t eeprom[EEPROM_SIZE];
  bool eepromWritten;
  char pressedKey;

  // The LCD.
  uint8_t lcd[LCD_ROWS][LCD_MEMORY];
  uint8_t customChars[64];
  uint8_t cursorColumn, cursorRow;
  bool backlight;

  int servoAngle;

  // Sounds the sketch played with tone(), oldest first, until the page takes them.
  uint32_t tones[TONE_LOG];
  uint8_t toneCount;
};

extern Board board;

/** Sets an input pin as the circuit drives it, running the pin's interrupt handler on a change. */
void setInput(uint8_t pin, uint8_t level);

/** Called by digitalWrite whenever an output pin changes, so the circuit can react (bench.cpp). */
void outputChanged(uint8_t pin, uint8_t level);

#endif
