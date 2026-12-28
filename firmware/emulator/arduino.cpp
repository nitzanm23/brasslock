/**
 * BrassLock emulator: the Arduino functions and libraries.
 *
 * Makes Arduino.h and the library headers in this folder work on the simulated board in board.h.
 * Built with clang for wasm32 with no standard library, so it also supplies the two memory
 * functions the compiler may call.
 */

#include "Arduino.h"

#include "EEPROM.h"
#include "Keypad.h"
#include "LiquidCrystal_I2C.h"
#include "Servo.h"
#include "Wire.h"
#include "board.h"

Board board;
TwoWire Wire;
EEPROMClass EEPROM;

extern "C" {
void *memcpy(void *to, const void *from, size_t n) {
  unsigned char *d = static_cast<unsigned char *>(to);
  const unsigned char *s = static_cast<const unsigned char *>(from);
  while (n--) *d++ = *s++;
  return to;
}
void *memset(void *to, int value, size_t n) {
  unsigned char *d = static_cast<unsigned char *>(to);
  while (n--) *d++ = static_cast<unsigned char>(value);
  return to;
}
}

// --- Pins ---
void pinMode(uint8_t pin, uint8_t mode) {
  if (pin < PIN_COUNT) board.mode[pin] = mode;
}

void digitalWrite(uint8_t pin, uint8_t value) {
  if (pin >= PIN_COUNT) return;
  const uint8_t level = value ? HIGH : LOW;
  if (board.level[pin] == level) return;
  board.level[pin] = level;
  outputChanged(pin, level);
}

int digitalRead(uint8_t pin) {
  return pin < PIN_COUNT ? board.level[pin] : LOW;
}

int analogRead(uint8_t pin) {
  if (pin >= A0) pin -= A0;
  return pin < 6 ? board.analog[pin] : 0;
}

void setInput(uint8_t pin, uint8_t level) {
  if (pin >= PIN_COUNT || board.level[pin] == level) return;
  board.level[pin] = level;
  const int interrupt = digitalPinToInterrupt(pin);
  if (interrupt >= 0 && board.interrupt[interrupt]) board.interrupt[interrupt]();
}

void attachInterrupt(int interrupt, void (*handler)(), int mode) {
  // Only CHANGE is simulated, the one mode the sketch uses.
  if (interrupt >= 0 && interrupt < 2 && mode == CHANGE) board.interrupt[interrupt] = handler;
}

// Interrupts run between passes of loop(), never in the middle of one, so these need do nothing.
void noInterrupts() {
}
void interrupts() {
}

// --- Time ---
unsigned long millis() {
  return static_cast<unsigned long>(board.microseconds / 1000);
}

unsigned long micros() {
  return static_cast<unsigned long>(board.microseconds);
}

void delay(unsigned long ms) {
  board.microseconds += static_cast<uint64_t>(ms) * 1000;
}

void delayMicroseconds(unsigned int us) {
  board.microseconds += us;
}

// --- Sound ---
void tone(uint8_t pin, unsigned int frequency, unsigned long duration) {
  (void)pin;
  if (board.toneCount == TONE_LOG) {
    for (uint8_t i = 1; i < TONE_LOG; i++) board.tones[i - 1] = board.tones[i];
    board.toneCount--;
  }
  board.tones[board.toneCount++] = (static_cast<uint32_t>(frequency) << 16) | (duration & 0xffff);
}

void noTone(uint8_t pin) {
  (void)pin;
}

// --- Keypad ---
char Keypad::getKey() {
  const char key = board.pressedKey;
  board.pressedKey = NO_KEY;
  for (byte i = 0; i < size_; i++)
    if (keymap_[i] == key) return key;
  return NO_KEY;
}

// --- LCD ---
void LiquidCrystal_I2C::init() {
  clear();
}

void LiquidCrystal_I2C::clear() {
  for (uint8_t row = 0; row < LCD_ROWS; row++)
    for (uint8_t i = 0; i < LCD_MEMORY; i++) board.lcd[row][i] = ' ';
  board.cursorColumn = 0;
  board.cursorRow = 0;
}

void LiquidCrystal_I2C::backlight() {
  board.backlight = true;
}

void LiquidCrystal_I2C::noBacklight() {
  board.backlight = false;
}

void LiquidCrystal_I2C::setCursor(uint8_t column, uint8_t row) {
  board.cursorColumn = column;
  board.cursorRow = row < LCD_ROWS ? row : LCD_ROWS - 1;
}

void LiquidCrystal_I2C::createChar(uint8_t slot, uint8_t rows[]) {
  for (uint8_t i = 0; i < 8; i++) board.customChars[(slot & 7) * 8 + i] = rows[i] & 0x1f;
}

size_t LiquidCrystal_I2C::print(const char *text) {
  size_t count = 0;
  for (; text[count]; count++) {
    if (board.cursorColumn < LCD_MEMORY)
      board.lcd[board.cursorRow][board.cursorColumn] = static_cast<uint8_t>(text[count]);
    board.cursorColumn++;
  }
  return count;
}

// --- Servo ---
uint8_t Servo::attach(int pin) {
  (void)pin;
  return 0;
}

void Servo::write(int angle) {
  board.servoAngle = angle < 0 ? 0 : angle > 180 ? 180 : angle;
}

int Servo::read() {
  return board.servoAngle;
}

// --- EEPROM ---
uint8_t EEPROMClass::read(int address) {
  return address >= 0 && address < EEPROM_SIZE ? board.eeprom[address] : 0xff;
}

void EEPROMClass::write(int address, uint8_t value) {
  if (address < 0 || address >= EEPROM_SIZE) return;
  board.eeprom[address] = value;
  board.eepromWritten = true;
}
