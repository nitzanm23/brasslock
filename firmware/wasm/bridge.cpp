/**
 * BrassLock: WebAssembly bridge.
 *
 * Lets the browser run the firmware itself. The controller and the display are the very headers the
 * Arduino sketch includes. This file only stands in for the hardware around them: a 10-byte EEPROM
 * the page keeps in localStorage, the analog reading of the temperature sensor, and a flat output
 * buffer the page reads the LCD, LEDs, and servo from. Built with clang for wasm32, with no
 * standard library (scripts/build-firmware.mjs).
 *
 * Output buffer (OUT_SIZE bytes):
 *   0-15 LCD line 1, 16-31 LCD line 2 (HD44780 character codes)
 *   32 backlight, 33 red LED, 34 open line (interior light and green LED), 35 try LEDs lit,
 *   36 servo degrees, 37 mode, 38 message, 39 tries left, 40 silent, 41 digits entered,
 *   42 lockout seconds left, 43-46 the saved PIN (ASCII digits), 47 someone at the safe
 */

#include "../brasslock/display.h"

using namespace brasslock;

#define EXPORT(name) extern "C" __attribute__((export_name(#name)))

// --- The freestanding C library the compiler may call for copies ---
extern "C" {
void *memcpy(void *to, const void *from, unsigned long n) {
  unsigned char *d = static_cast<unsigned char *>(to);
  const unsigned char *s = static_cast<const unsigned char *>(from);
  while (n--) *d++ = *s++;
  return to;
}
void *memset(void *to, int value, unsigned long n) {
  unsigned char *d = static_cast<unsigned char *>(to);
  while (n--) *d++ = static_cast<unsigned char>(value);
  return to;
}
}

namespace {
const uint8_t OUT_SIZE = 48;
Controller safe;
uint8_t eeprom[RECORD_SIZE];
uint8_t out[OUT_SIZE];
uint16_t reading = 0;
}  // namespace

/** Where the page puts the saved record before begin, and reads it back after save. */
EXPORT(bl_eeprom) uint8_t *eepromBuffer() {
  return eeprom;
}
EXPORT(bl_output) uint8_t *outputBuffer() {
  return out;
}

/** Powers the safe on, reading the settings from the EEPROM buffer (factory ones if invalid). */
EXPORT(bl_begin) void begin(uint32_t now) {
  Settings s = Settings::factory();
  s.decode(eeprom);  // leaves the factory settings when the record is not valid
  safe.begin(s, now);
}

EXPORT(bl_key) void key(int code, uint32_t now) {
  safe.key(char(code), now);
}
EXPORT(bl_lock_button) void lockButton(uint32_t now) {
  safe.lockButton(now);
}

/** Sets the temperature sensor's analog reading (0-1023), as analogRead() would return it. */
EXPORT(bl_sensor) void sensor(uint16_t value) {
  reading = value > 1023 ? 1023 : value;
}

/** The distance sensor's reading in centimeters (0 = nothing in range), as the sketch gives it. */
EXPORT(bl_distance) void distance(uint16_t cm, uint32_t now) {
  safe.distance(cm, now);
}

EXPORT(bl_tick) void tick(uint32_t now) {
  safe.tick(now);
}

/** Writes the settings into the EEPROM buffer when they changed. Returns 1 if it did. */
EXPORT(bl_save) int save() {
  if (!safe.settingsChanged()) return 0;
  safe.settings().encode(eeprom);
  safe.settingsSaved();
  return 1;
}

/** The next queued sound as (hertz << 16) | milliseconds, or 0. */
EXPORT(bl_tone) uint32_t nextTone() {
  Tone t;
  return safe.takeTone(t) ? (uint32_t(t.hz) << 16) | t.ms : 0;
}

/** Fills the output buffer with what the safe shows at `now`. */
EXPORT(bl_render) void renderAt(uint32_t now) {
  const Frame f = Frame::render(safe, now, Frame::tmp36Tenths(reading));
  for (uint8_t row = 0; row < 2; row++)
    for (uint8_t i = 0; i < LCD_COLUMNS; i++) out[row * LCD_COLUMNS + i] = uint8_t(f.line[row][i]);
  out[32] = f.backlight;
  out[33] = f.redLed;
  out[34] = f.open;
  out[35] = f.triesLit;
  out[36] = f.servo;
  out[37] = uint8_t(safe.mode());
  out[38] = uint8_t(safe.message());
  out[39] = safe.triesLeft();
  out[40] = safe.silent();
  out[41] = safe.entered();
  out[42] =
      safe.mode() == Mode::Lockout ? uint8_t((LOCKOUT_MS - safe.inMode(now) + 999) / 1000) : 0;
  for (uint8_t i = 0; i < PIN_LENGTH; i++) out[43 + i] = uint8_t(safe.settings().pin[i]);
  out[47] = safe.present(now);
}
