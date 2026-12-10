/**
 * BrassLock: pin map.
 *
 * Where every part of the circuit meets the Arduino Uno. The Uno has 20 usable pins and this safe
 * needs 21 signals, so the pins are planned:
 *  - D0 is the "safe open" line. The interior light and the green LED mean the same thing, so they
 *    share it, and the distance sensor's TRIG shares it too. Its pings are 10 µs pulses up from
 *    low, or dips down from high while the safe is open, far too short to see.
 *  - D3 takes the sensor's ECHO because it is external interrupt INT1, so the echo is timed in
 *    the background and the loop never waits for it.
 *  - D0 and D1 are the USB serial pins, so Serial is never used, and A4/A5 carry the LCD's I2C bus.
 * The browser's circuit view reads the same numbers from its own table, and a test keeps the two in
 * step.
 */

#ifndef BRASSLOCK_PINS_H
#define BRASSLOCK_PINS_H

#include <stdint.h>

namespace brasslock {
namespace pins {

// --- Outputs ---
const uint8_t openLine = 0;  // D0: interior light (via an NPN), green LED, and the sensor's TRIG
const uint8_t servo = 1;     // D1, the bolt
const uint8_t redLed = 2;    // D2
const uint8_t buzzer = 8;    // D8, piezo
const uint8_t triesLeds[3] = {10, 11, 12};  // D10-D12, one per try left

// --- Inputs ---
const uint8_t distanceEcho = 3;  // D3 (INT1), HC-SR04 ECHO
const uint8_t lockButton = 9;    // D9, pressed = HIGH (10 kΩ pull-down)
// 4x4 keypad, rows top to bottom and columns left to right. The bottom row (* 0 # D) is on D13, so
// the temperature sensor can have an analog pin
const uint8_t keypadRows[4] = {14, 15, 16, 13};  // A0, A1, A2, D13
const uint8_t keypadCols[4] = {7, 6, 5, 4};
const uint8_t temperature = 17;  // A3, TMP36 output

// --- I2C (fixed by the Uno's hardware) ---
const uint8_t lcdAddress = 0x27;  // 16x2 LCD with a PCF8574 backpack, on A4 (SDA) and A5 (SCL)

}  // namespace pins
}  // namespace brasslock

#endif
