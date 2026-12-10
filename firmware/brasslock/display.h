/**
 * BrassLock: display.
 *
 * What the safe shows at any moment, worked out from the controller alone: the two lines of the
 * 16x2 LCD and its backlight, the LEDs, the interior light, and the servo angle. A pure function,
 * so the Arduino and the browser draw exactly the same screen, and tests can read it as text. Also
 * the TMP36 reading, turned into tenths of a degree without floating point.
 */

#ifndef BRASSLOCK_DISPLAY_H
#define BRASSLOCK_DISPLAY_H

#include <stdint.h>

#include "controller.h"

namespace brasslock {

const uint8_t LCD_COLUMNS = 16;
/** The HD44780 LCD's own degree sign. */
const char DEGREE = char(0xDF);
const uint8_t SERVO_LOCKED = 0;
const uint8_t SERVO_OPEN = 90;

/** Writing text into a 16-column LCD line. */
struct LcdText {
  static void blank(char *line);

  static uint8_t length(const char *text);

  /** Writes text centered on the line. */
  static void center(char *line, const char *text);

  /** Appends a whole number to a small buffer, returning the new end. */
  static char *number(char *at, int32_t value);

  static char *text(char *at, const char *words);

  /** The four PIN places: entered digits as *, the rest as _, spaced out. */
  static void slots(char *line, uint8_t entered);
};

// --- LcdText ---
inline void LcdText::blank(char *line) {
  for (uint8_t i = 0; i < LCD_COLUMNS; i++) line[i] = ' ';
  line[LCD_COLUMNS] = 0;
}

inline uint8_t LcdText::length(const char *text) {
  uint8_t n = 0;
  while (text[n] && n < LCD_COLUMNS) n++;
  return n;
}

inline void LcdText::center(char *line, const char *text) {
  blank(line);
  const uint8_t n = length(text);
  const uint8_t start = uint8_t((LCD_COLUMNS - n) / 2);
  for (uint8_t i = 0; i < n; i++) line[start + i] = text[i];
}

inline char *LcdText::number(char *at, int32_t value) {
  if (value < 0) {
    *at++ = '-';
    value = -value;
  }
  char digits[10];
  uint8_t n = 0;
  do {
    digits[n++] = char('0' + value % 10);
    value /= 10;
  } while (value && n < 10);
  while (n) *at++ = digits[--n];
  return at;
}

inline char *LcdText::text(char *at, const char *words) {
  while (*words) *at++ = *words++;
  return at;
}

inline void LcdText::slots(char *line, uint8_t entered) {
  blank(line);
  for (uint8_t i = 0; i < PIN_LENGTH; i++) line[5 + i * 2] = i < entered ? '*' : '_';
}

/**
 * Everything the safe shows at one moment, and how it is worked out.
 */
struct Frame {
  char line[2][LCD_COLUMNS + 1];
  bool backlight;
  bool redLed;
  bool open;         // D0: the interior light and the green LED
  uint8_t triesLit;  // how many of the three try LEDs are on
  uint8_t servo;     // degrees

  /**
   * Tenths of a degree Celsius from a TMP36 on a 10-bit analog pin with a 5 V reference: the sensor
   * gives 500 mV at 0 °C and 10 mV per degree, so tenths of a degree are millivolts minus 500.
   */
  static int16_t tmp36Tenths(uint16_t reading);

  /** Everything the safe shows at `now`, with the interior temperature in tenths of a degree. */
  static Frame render(const Controller &c, uint32_t now, int16_t tenths);
};

// --- Frame ---
inline int16_t Frame::tmp36Tenths(uint16_t reading) {
  const int32_t millivolts = (int32_t(reading) * 5000L) / 1024L;
  return int16_t(millivolts - 500);
}

inline Frame Frame::render(const Controller &c, uint32_t now, int16_t tenths) {
  Frame f;
  char buffer[LCD_COLUMNS + 1];
  char *end;
  const Mode mode = c.mode();
  const Message message = c.message();

  f.backlight = c.awake(now);
  f.open = mode == Mode::Open;
  f.servo = mode == Mode::Open ? SERVO_OPEN : SERVO_LOCKED;
  f.triesLit = c.triesLeft();
  // The red LED also blinks once a second while a safe is left open
  f.redLed = mode == Mode::Lockout || message == Message::WrongPin ||
             message == Message::PinsDiffer || c.keyFlash(now) ||
             (c.leftOpen(now) && now % 1000 < 500);

  // --- A message, for a moment ---
  if (message != Message::None) {
    switch (message) {
      case Message::WrongPin:
        LcdText::center(f.line[0], "Wrong PIN");
        end = LcdText::number(buffer, c.triesLeft());
        end = LcdText::text(end, c.triesLeft() == 1 ? " try left" : " tries left");
        *end = 0;
        LcdText::center(f.line[1], buffer);
        break;
      case Message::PinChanged:
        LcdText::center(f.line[0], "PIN changed");
        LcdText::center(f.line[1], "Saved");
        break;
      case Message::PinsDiffer:
        LcdText::center(f.line[0], "PINs differ");
        LcdText::center(f.line[1], "Nothing changed");
        break;
      case Message::AlreadyLocked:
        LcdText::center(f.line[0], "Already locked");
        LcdText::center(f.line[1], "Enter your PIN");
        break;
      case Message::SoundOn:
        LcdText::center(f.line[0], "Sound on");
        LcdText::center(f.line[1], "B to switch");
        break;
      case Message::SoundOff:
        LcdText::center(f.line[0], "Silent mode");
        LcdText::center(f.line[1], "B to switch");
        break;
      case Message::SafeLocked:
        LcdText::center(f.line[0], "Safe locked");
        LcdText::center(f.line[1], "Bolt closed");
        break;
      case Message::TimedOut:
        LcdText::center(f.line[0], "Timed out");
        LcdText::center(f.line[1], "Start again");
        break;
      default:  // Cancelled
        LcdText::center(f.line[0], "Cancelled");
        LcdText::blank(f.line[1]);
        break;
    }
    return f;
  }

  // --- The screen for the mode ---
  switch (mode) {
    case Mode::Open: {
      const uint32_t minutes = c.inMode(now) / 60000UL;
      if (c.leftOpen(now)) {
        LcdText::center(f.line[0], "Safe left open");
        end = LcdText::text(buffer, "Please lock it");
      } else if (c.inMode(now) >= OPEN_WARNING_MS) {
        LcdText::center(f.line[0], "Close the door");
        end = LcdText::text(buffer, "Open ");
        end = LcdText::number(end, int32_t(minutes));
        end = LcdText::text(end, " min");
      } else {
        LcdText::center(f.line[0], "Safe open");
        const int16_t size = tenths < 0 ? int16_t(-tenths) : tenths;
        end = LcdText::text(buffer, "Inside ");
        // The sign goes first, also for -0.5, which has no whole degrees to carry it
        if (tenths < 0) *end++ = '-';
        end = LcdText::number(end, size / 10);
        *end++ = '.';
        *end++ = char('0' + size % 10);
        *end++ = DEGREE;
        *end++ = 'C';
      }
      *end = 0;
      LcdText::center(f.line[1], buffer);
      break;
    }
    case Mode::Lockout: {
      const uint32_t left = (LOCKOUT_MS - c.inMode(now) + 999) / 1000;
      LcdText::center(f.line[0], "Locked out");
      end = LcdText::text(buffer, "Wait ");
      end = LcdText::number(end, int32_t(left));
      end = LcdText::text(end, " s");
      *end = 0;
      LcdText::center(f.line[1], buffer);
      break;
    }
    case Mode::CurrentPin:
      LcdText::center(f.line[0], "Current PIN");
      LcdText::slots(f.line[1], c.entered());
      break;
    case Mode::NewPin:
      LcdText::center(f.line[0], "New PIN");
      LcdText::slots(f.line[1], c.entered());
      break;
    case Mode::ConfirmPin:
      LcdText::center(f.line[0], "Repeat new PIN");
      LcdText::slots(f.line[1], c.entered());
      break;
    default:
      LcdText::center(f.line[0], "Enter your PIN");
      LcdText::slots(f.line[1], c.entered());
      break;
  }
  return f;
}

}  // namespace brasslock

#endif
