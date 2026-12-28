/**
 * BrassLock emulator: Arduino.h.
 *
 * The part of the Arduino core the sketch uses, for the browser build. The sketch compiles against
 * these declarations instead of the real core, and arduino.cpp makes them work on a simulated Uno:
 * pins, a microsecond clock, analog readings, tone(), and interrupts. Not part of the safe: it only
 * lets the unchanged sketch run in the page.
 */

#ifndef BRASSLOCK_EMULATOR_ARDUINO_H
#define BRASSLOCK_EMULATOR_ARDUINO_H

#include <stddef.h>
#include <stdint.h>

typedef uint8_t byte;
typedef bool boolean;

#define LOW 0
#define HIGH 1
#define INPUT 0
#define OUTPUT 1
#define INPUT_PULLUP 2
#define CHANGE 1
#define FALLING 2
#define RISING 3

// The Uno's analog pins, numbered after D13 as on the board.
#define A0 14
#define A1 15
#define A2 16
#define A3 17
#define A4 18
#define A5 19

void pinMode(uint8_t pin, uint8_t mode);
void digitalWrite(uint8_t pin, uint8_t value);
int digitalRead(uint8_t pin);
int analogRead(uint8_t pin);

unsigned long millis();
unsigned long micros();
void delay(unsigned long ms);
void delayMicroseconds(unsigned int us);

void tone(uint8_t pin, unsigned int frequency, unsigned long duration);
void noTone(uint8_t pin);

/** On the Uno only D2 (INT0) and D3 (INT1) have external interrupts. */
inline int digitalPinToInterrupt(uint8_t pin) {
  return pin == 2 ? 0 : pin == 3 ? 1 : -1;
}
void attachInterrupt(int interrupt, void (*handler)(), int mode);
void noInterrupts();
void interrupts();

#endif
