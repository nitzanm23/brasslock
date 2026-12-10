/**
 * BrassLock: saved settings.
 *
 * What must survive a power cut: the PIN, silent mode, and the failed tries so far (so pulling the
 * plug cannot reset the lockout). They are stored as one 10-byte record: a "BL" tag, a version, the
 * four PIN digits, the failures, the silent flag, and a CRC-8 over the rest. A record that does not
 * check out (a new board, a different sketch, a write cut short) is ignored and the factory
 * settings apply. Pure bytes in, bytes out: the Arduino keeps the record in EEPROM, the browser in
 * localStorage.
 *
 * Code style for every firmware header: no free functions, and member functions are declared in
 * their class and defined after it (inline Type Class::name). Tinkercad's sketch preprocessor scans
 * the one-file sketch line by line and writes a prototype for every function body it finds, at the
 * top of the file, before these types exist. Definitions qualified with Class:: are the ones it
 * leaves alone.
 */

#ifndef BRASSLOCK_SETTINGS_H
#define BRASSLOCK_SETTINGS_H

#include <stdint.h>

namespace brasslock {

const uint8_t PIN_LENGTH = 4;
const uint8_t RECORD_SIZE = 10;
const uint8_t RECORD_VERSION = 1;

/**
 * The saved settings, and how they become a record and back.
 */
struct Settings {
  char pin[PIN_LENGTH];
  uint8_t failures;
  bool silent;

  /** The factory settings: PIN 1234, sound on, no failures. */
  static Settings factory();

  /** CRC-8 (polynomial 0x07), the checksum used by SMBus. */
  static uint8_t crc8(const uint8_t *data, uint8_t length);

  /** Writes these settings as a record into `out` (RECORD_SIZE bytes). */
  void encode(uint8_t *out) const;

  /** Reads a record. Returns false, leaving these settings alone, unless it is whole and valid. */
  bool decode(const uint8_t *in);
};

// --- Settings ---
inline Settings Settings::factory() {
  Settings s;
  for (uint8_t i = 0; i < PIN_LENGTH; i++) s.pin[i] = char('1' + i);
  s.failures = 0;
  s.silent = false;
  return s;
}

inline uint8_t Settings::crc8(const uint8_t *data, uint8_t length) {
  uint8_t crc = 0;
  for (uint8_t i = 0; i < length; i++) {
    crc ^= data[i];
    for (uint8_t bit = 0; bit < 8; bit++)
      crc = (crc & 0x80) ? uint8_t((crc << 1) ^ 0x07) : uint8_t(crc << 1);
  }
  return crc;
}

inline void Settings::encode(uint8_t *out) const {
  out[0] = 'B';
  out[1] = 'L';
  out[2] = RECORD_VERSION;
  for (uint8_t i = 0; i < PIN_LENGTH; i++) out[3 + i] = uint8_t(pin[i]);
  out[7] = failures;
  out[8] = silent ? 1 : 0;
  out[9] = crc8(out, RECORD_SIZE - 1);
}

inline bool Settings::decode(const uint8_t *in) {
  if (in[0] != 'B' || in[1] != 'L' || in[2] != RECORD_VERSION) return false;
  if (crc8(in, RECORD_SIZE - 1) != in[9]) return false;
  for (uint8_t i = 0; i < PIN_LENGTH; i++)
    if (in[3 + i] < '0' || in[3 + i] > '9') return false;
  if (in[7] > 3 || in[8] > 1) return false;
  for (uint8_t i = 0; i < PIN_LENGTH; i++) pin[i] = char(in[3 + i]);
  failures = in[7];
  silent = in[8] == 1;
  return true;
}

}  // namespace brasslock

#endif
