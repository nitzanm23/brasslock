/**
 * BrassLock emulator: the circuit around the board, and what the page can call.
 *
 * Plays the parts the sketch talks to through its pins: the HC-SR04 that answers a ping on D0 with
 * an echo on D3, the lock button on D9, and the TMP36 on A3. It runs the sketch's loop() once for
 * every simulated millisecond, and hands the page what the board shows: the LCD, the LEDs, the
 * light, the servo, the sounds, and the EEPROM.
 *
 * A few of the sketch's own variables are also read here (its mode, message, and saved PIN), so the
 * page can describe the safe in words for screen readers. They are read, never changed.
 *
 * Output buffer (OUT_SIZE bytes):
 *   0-15 LCD row 1, 16-31 LCD row 2 (HD44780 character codes)
 *   32 backlight, 33 red LED, 34 open line (interior light and green LED), 35 try LEDs lit,
 *   36 servo degrees, 37 mode, 38 message, 39 silent, 40 digits entered, 41 lockout seconds left,
 *   42-45 the saved PIN (ASCII digits), 46 someone at the safe, 48-111 the eight custom characters
 */

#include "Arduino.h"
#include "board.h"

#define EXPORT(name) extern "C" __attribute__((export_name(#name)))

// --- The sketch ---
void setup();
void loop();
extern uint8_t mode;
extern uint8_t message;
extern bool silentMode;
extern uint8_t entered;
extern char savedPin[4];
bool someoneHere(unsigned long now);
unsigned long lockoutSecondsLeft(unsigned long now);

namespace {
// The parts, wired as in the sketch.
const uint8_t TRIG = 0, ECHO = 3, LOCK_BUTTON = 9, TEMPERATURE = 3;  // TMP36 on A3
const uint8_t RED_LED = 2, OPEN_LINE = 0, TRIES_LEDS[3] = {10, 11, 12};
const uint8_t MODE_LOCKOUT = 2;

// The HC-SR04: a falling TRIG after at least 10 us high sends a burst, and ECHO goes high about
// 0.45 ms later for 58 us per centimeter. With nothing in range it gives up after 38 ms.
const uint32_t BURST_US = 450, US_PER_CM = 58, NOTHING_US = 38000;
const uint16_t RANGE_CM = 400;
uint16_t targetCm = 0;
uint64_t trigRose = 0;
uint64_t echoRise = 0, echoFall = 0;
bool echoPending = false, echoHigh = false;

const uint8_t OUT_SIZE = 112;
uint8_t out[OUT_SIZE];

/** Raises and lowers ECHO at the moments they fall due, up to `until` microseconds. */
void echoUntil(uint64_t until) {
  if (!echoPending) return;
  if (!echoHigh && echoRise <= until) {
    if (board.microseconds < echoRise) board.microseconds = echoRise;
    echoHigh = true;
    setInput(ECHO, HIGH);
  }
  if (echoHigh && echoFall <= until) {
    if (board.microseconds < echoFall) board.microseconds = echoFall;
    echoHigh = false;
    echoPending = false;
    setInput(ECHO, LOW);
  }
}
}  // namespace

void outputChanged(uint8_t pin, uint8_t level) {
  if (pin != TRIG) return;
  if (level == HIGH) {
    trigRose = board.microseconds;
  } else if (board.microseconds - trigRose >= 10 && !echoPending) {
    const bool inRange = targetCm > 0 && targetCm <= RANGE_CM;
    echoRise = board.microseconds + BURST_US;
    echoFall = echoRise + (inRange ? targetCm * US_PER_CM : NOTHING_US);
    echoPending = true;
  }
}

// --- Power ---

/** The EEPROM. The page fills it before power-on and saves it after a write. */
EXPORT(bl_eeprom) uint8_t *eeprom() {
  return board.eeprom;
}

/** 1 if the sketch wrote to the EEPROM since the last call. */
EXPORT(bl_eeprom_written) int eepromWritten() {
  const bool written = board.eepromWritten;
  board.eepromWritten = false;
  return written;
}

/** Runs setup() at time 0. The page gives the module fresh memory before each power-on. */
EXPORT(bl_power_on) void powerOn() {
  board.microseconds = 0;
  setup();
}

/**
 * Runs the sketch up to `ms` milliseconds after power-on: loop() once per millisecond, with the
 * sensor's echo arriving in between. With no time to catch up, loop() runs once, as the board runs
 * it many times every millisecond.
 */
EXPORT(bl_run) void run(uint32_t ms) {
  const uint64_t target = static_cast<uint64_t>(ms) * 1000;
  if (target <= board.microseconds) {
    echoUntil(board.microseconds);
    loop();
    return;
  }
  while (board.microseconds < target) {
    uint64_t next = (board.microseconds / 1000 + 1) * 1000;
    if (next > target) next = target;
    echoUntil(next);
    if (board.microseconds < next) board.microseconds = next;
    loop();
  }
}

// --- Inputs ---
EXPORT(bl_key) void key(int code) {
  board.pressedKey = static_cast<char>(code);
}

EXPORT(bl_button) void button(int pressed) {
  setInput(LOCK_BUTTON, pressed ? HIGH : LOW);
}

/** The TMP36's analog reading (0-1023). */
EXPORT(bl_temperature) void temperature(int reading) {
  board.analog[TEMPERATURE] = reading < 0 ? 0 : reading > 1023 ? 1023 : reading;
}

/** How far the person is from the sensor, in centimeters, with 0 for nobody in range. */
EXPORT(bl_distance) void distance(int cm) {
  targetCm = cm < 0 ? 0 : cm > 0xffff ? 0xffff : cm;
}

// --- Outputs ---

/** The oldest sound not yet taken, as (hertz << 16) | milliseconds, or 0. */
EXPORT(bl_tone) uint32_t nextTone() {
  if (!board.toneCount) return 0;
  const uint32_t t = board.tones[0];
  for (uint8_t i = 1; i < board.toneCount; i++) board.tones[i - 1] = board.tones[i];
  board.toneCount--;
  return t;
}

EXPORT(bl_output) uint8_t *output() {
  return out;
}

/** Fills the output buffer with what the board shows now. */
EXPORT(bl_read) void read() {
  const unsigned long now = millis();
  for (uint8_t row = 0; row < LCD_ROWS; row++)
    for (uint8_t i = 0; i < 16; i++) out[row * 16 + i] = board.lcd[row][i];
  out[32] = board.backlight;
  out[33] = board.level[RED_LED];
  out[34] = board.level[OPEN_LINE];
  out[35] = 0;
  for (uint8_t i = 0; i < 3; i++) out[35] += board.level[TRIES_LEDS[i]];
  out[36] = static_cast<uint8_t>(board.servoAngle);
  out[37] = mode;
  out[38] = message;
  out[39] = silentMode;
  out[40] = entered;
  out[41] = mode == MODE_LOCKOUT ? static_cast<uint8_t>(lockoutSecondsLeft(now)) : 0;
  for (uint8_t i = 0; i < 4; i++) out[42 + i] = static_cast<uint8_t>(savedPin[i]);
  out[46] = someoneHere(now);
  for (uint8_t i = 0; i < 64; i++) out[48 + i] = board.customChars[i];
}
