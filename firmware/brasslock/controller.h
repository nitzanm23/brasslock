/**
 * BrassLock: controller.
 *
 * Every rule of the safe, with no hardware in it: entering the PIN, opening and locking, three
 * tries before a one-minute lockout, changing the PIN (current PIN first, then the new one twice),
 * silent mode, a timeout for half-typed input, and knowing whether anyone is at the safe. The
 * sketch feeds it key presses, the lock button, the distance sensor, and the time. It answers with
 * a mode, a message, the sounds to play, and settings to save. The same file runs on the Arduino
 * and, compiled to WebAssembly, in the browser.
 *
 * Someone is at the safe while the distance sensor sees them within 80 cm, and for 3 seconds after
 * it last did. With nobody there, the screen sleeps, the keypad is off, and half-typed input is
 * dropped. A safe left open raises an alarm until someone comes back. The lock button always
 * works and wakes the screen: a press proves someone is there, so a sensor that fails or misses
 * them can never keep the owner out.
 *
 * Times are milliseconds from millis(). They are compared by subtraction, so the counter wrapping
 * around after 49 days changes nothing.
 */

#ifndef BRASSLOCK_CONTROLLER_H
#define BRASSLOCK_CONTROLLER_H

#include <stdint.h>

#include "settings.h"

namespace brasslock {

enum class Mode : uint8_t { Locked, Open, Lockout, CurrentPin, NewPin, ConfirmPin };

/** A short message that replaces the screen for a moment. */
enum class Message : uint8_t {
  None,
  WrongPin,
  PinChanged,
  PinsDiffer,
  AlreadyLocked,
  SoundOn,
  SoundOff,
  SafeLocked,
  TimedOut,
  Cancelled
};

struct Tone {
  uint16_t hz;
  uint16_t ms;
};

const uint8_t MAX_TRIES = 3;
const uint32_t LOCKOUT_MS = 60000;        // after three wrong PINs
const uint32_t INPUT_TIMEOUT_MS = 15000;  // half-typed input is cleared
const uint32_t OPEN_WARNING_MS = 300000;  // open for five minutes with someone there: remind
const uint32_t MESSAGE_MS = 2000;
const uint32_t KEY_FLASH_MS = 80;          // the red LED blinks with each key
const uint16_t NEAR_CM = 80;               // someone standing at the safe
const uint32_t AWAY_MS = 3000;             // nobody near for this long: they have left
const uint32_t LEFT_OPEN_ALARM_MS = 4000;  // a safe left open sounds its alarm this often

class Controller {
 public:
  /** Starts from saved settings. A lockout cut short by a power cut starts again in full. */
  void begin(const Settings &saved, uint32_t now);

  // --- Inputs ---
  /** A key on the keypad. Ignored while nobody is at the safe. */
  void key(char k, uint32_t now);

  /** The lock button by the door: locks an open safe, and wakes a sleeping screen. */
  void lockButton(uint32_t now);

  /** The distance sensor's latest reading in centimeters; 0 when nothing is in range. */
  void distance(uint16_t cm, uint32_t now);

  /** Called on every pass of the loop: timers, the lockout, someone leaving, and alarms. */
  void tick(uint32_t now);

  // --- Outputs ---
  Mode mode() const;
  Message message() const;
  uint8_t entered() const;
  uint8_t triesLeft() const;
  bool silent() const;
  bool keyFlash(uint32_t now) const;
  uint16_t distance() const;
  /** Someone is at the safe: the sensor sees them within NEAR_CM now, or did, or they pressed a
   *  key or the lock button, less than AWAY_MS ago. A sensor that stops answering changes nothing,
   *  so the last reading stands. */
  bool present(uint32_t now) const;
  /** The safe is open and nobody is at it. */
  bool leftOpen(uint32_t now) const;
  /** The screen is lit while someone is at the safe, and always while it is open or locked out. */
  bool awake(uint32_t now) const;
  /** Milliseconds in the current mode (how long the safe has been open, or locked out). */
  uint32_t inMode(uint32_t now) const;

  /** Takes the oldest sound waiting to be played, or returns false when there is none. */
  bool takeTone(Tone &out);

  /** The settings, and whether they changed since the last save. */
  const Settings &settings() const;
  bool settingsChanged() const;
  void settingsSaved();

 private:
  Settings settings_;
  Mode mode_ = Mode::Locked;
  Message message_ = Message::None;
  char input_[PIN_LENGTH + 1] = {};
  char candidate_[PIN_LENGTH] = {};
  uint8_t length_ = 0;
  uint32_t modeSince_ = 0, inputSince_ = 0, messageSince_ = 0, lastBeep_ = 0, keyFlashUntil_ = 0;
  uint32_t lastSeen_ = 0;  // the last sign of someone at the safe
  uint16_t distance_ = 0;
  bool near_ = true;  // the latest reading was within NEAR_CM
  bool alarm_ = false;
  Tone tones_[4] = {};
  uint8_t toneCount_ = 0;
  bool dirty_ = false;

  void submit(uint32_t now);
  void open(uint32_t now);
  void lock(uint32_t now);
  void fail(uint32_t now);
  void resetFailures();
  bool matches(const char *pin) const;
  void setMode(Mode next, uint32_t now);
  void clearInput(uint32_t now);
  void show(Message m, uint32_t now);
  void flash(uint32_t now);
  /** Queues a sound unless the safe is silent. A full queue drops its oldest sound: the newest
   *  (a door opening after four quick keys) is the one that matters. */
  void play(uint16_t hz, uint16_t ms);
};

// --- Controller ---
inline void Controller::begin(const Settings &saved, uint32_t now) {
  settings_ = saved;
  if (settings_.failures > MAX_TRIES) settings_.failures = MAX_TRIES;
  mode_ = settings_.failures >= MAX_TRIES ? Mode::Lockout : Mode::Locked;
  modeSince_ = now;
  lastBeep_ = now;
  message_ = Message::None;
  keyFlashUntil_ = now;
  lastSeen_ = now;
  distance_ = 0;
  near_ = true;  // whoever switched it on is there until the sensor says otherwise
  alarm_ = false;
  toneCount_ = 0;
  dirty_ = false;
  clearInput(now);
}

inline void Controller::key(char k, uint32_t now) {
  if (!present(now)) return;
  lastSeen_ = now;
  if (mode_ == Mode::Lockout) return;
  if (k == 'B') {
    settings_.silent = !settings_.silent;
    dirty_ = true;
    show(settings_.silent ? Message::SoundOff : Message::SoundOn, now);
    play(1500, 150);  // heard only when the sound has just come back on
    return;
  }
  if (mode_ == Mode::Open) {
    if (k == 'D') lock(now);
    return;
  }
  flash(now);
  if (k == '*') {
    if (length_ || mode_ != Mode::Locked) {
      setMode(Mode::Locked, now);
      show(Message::Cancelled, now);
      play(600, 120);
    }
    return;
  }
  if (k == 'C') {
    if (length_) input_[--length_] = 0;
    inputSince_ = now;
    play(900, 50);
    return;
  }
  if (k == 'A') {
    if (mode_ == Mode::Locked) {
      setMode(Mode::CurrentPin, now);
      play(1000, 60);
    }
    return;
  }
  if (k == 'D') {
    show(Message::AlreadyLocked, now);
    return;
  }
  if (k < '0' || k > '9') return;
  message_ = Message::None;
  inputSince_ = now;
  input_[length_++] = k;
  play(1000, 60);
  if (length_ == PIN_LENGTH) submit(now);
}

inline void Controller::lockButton(uint32_t now) {
  const bool waking = !present(now);
  lastSeen_ = now;
  if (mode_ == Mode::Open)
    lock(now);
  else if (mode_ != Mode::Lockout && !waking)
    show(Message::AlreadyLocked, now);
}

inline void Controller::distance(uint16_t cm, uint32_t now) {
  distance_ = cm;
  near_ = cm && cm <= NEAR_CM;
  if (near_) lastSeen_ = now;
}

inline void Controller::tick(uint32_t now) {
  if (message_ != Message::None && now - messageSince_ >= MESSAGE_MS) message_ = Message::None;

  if (mode_ == Mode::Lockout) {
    if (now - modeSince_ >= LOCKOUT_MS) {
      settings_.failures = 0;
      dirty_ = true;
      setMode(Mode::Locked, now);
    } else if (now - lastBeep_ >= 2000) {
      lastBeep_ = now;
      play(1000, 200);
    }
    return;
  }

  // A safe left open: a two-tone alarm at once, then every LEFT_OPEN_ALARM_MS until someone is back
  if (leftOpen(now)) {
    if (!alarm_ || now - lastBeep_ >= LEFT_OPEN_ALARM_MS) {
      alarm_ = true;
      lastBeep_ = now;
      play(2000, 150);
      play(1500, 150);
    }
    return;
  }
  alarm_ = false;

  if (mode_ == Mode::Open && now - modeSince_ >= OPEN_WARNING_MS && now - lastBeep_ >= 1000) {
    lastBeep_ = now;
    play(2000, 100);
  }

  // Whoever was typing has left: drop what they typed, so the next person starts clean
  const bool changing =
      mode_ == Mode::CurrentPin || mode_ == Mode::NewPin || mode_ == Mode::ConfirmPin;
  if ((length_ || changing) && !present(now)) {
    setMode(Mode::Locked, now);
    return;
  }
  if ((length_ || changing) && now - inputSince_ >= INPUT_TIMEOUT_MS) {
    setMode(Mode::Locked, now);
    show(Message::TimedOut, now);
  }
}

inline Mode Controller::mode() const {
  return mode_;
}

inline Message Controller::message() const {
  return message_;
}

inline uint8_t Controller::entered() const {
  return length_;
}

inline uint8_t Controller::triesLeft() const {
  return uint8_t(MAX_TRIES - settings_.failures);
}

inline bool Controller::silent() const {
  return settings_.silent;
}

inline bool Controller::keyFlash(uint32_t now) const {
  return int32_t(keyFlashUntil_ - now) > 0;
}

inline uint16_t Controller::distance() const {
  return distance_;
}

inline bool Controller::present(uint32_t now) const {
  return near_ || now - lastSeen_ < AWAY_MS;
}

inline bool Controller::leftOpen(uint32_t now) const {
  return mode_ == Mode::Open && !present(now);
}

inline bool Controller::awake(uint32_t now) const {
  return mode_ == Mode::Open || mode_ == Mode::Lockout || present(now);
}

inline uint32_t Controller::inMode(uint32_t now) const {
  return now - modeSince_;
}

inline bool Controller::takeTone(Tone &out) {
  if (!toneCount_) return false;
  out = tones_[0];
  for (uint8_t i = 1; i < toneCount_; i++) tones_[i - 1] = tones_[i];
  toneCount_--;
  return true;
}

inline const Settings &Controller::settings() const {
  return settings_;
}

inline bool Controller::settingsChanged() const {
  return dirty_;
}

inline void Controller::settingsSaved() {
  dirty_ = false;
}

inline void Controller::submit(uint32_t now) {
  switch (mode_) {
    case Mode::Locked:
      if (matches(settings_.pin))
        open(now);
      else
        fail(now);
      break;
    case Mode::CurrentPin:
      if (matches(settings_.pin)) {
        resetFailures();
        setMode(Mode::NewPin, now);
      } else {
        fail(now);
      }
      break;
    case Mode::NewPin:
      for (uint8_t i = 0; i < PIN_LENGTH; i++) candidate_[i] = input_[i];
      setMode(Mode::ConfirmPin, now);
      break;
    case Mode::ConfirmPin:
      if (matches(candidate_)) {
        for (uint8_t i = 0; i < PIN_LENGTH; i++) settings_.pin[i] = candidate_[i];
        dirty_ = true;
        setMode(Mode::Locked, now);
        show(Message::PinChanged, now);
        play(1500, 400);
      } else {
        setMode(Mode::Locked, now);
        show(Message::PinsDiffer, now);
        play(400, 400);
      }
      break;
    default:
      break;
  }
}

inline void Controller::open(uint32_t now) {
  resetFailures();
  setMode(Mode::Open, now);
  lastBeep_ = now;
  play(1500, 400);
}

inline void Controller::lock(uint32_t now) {
  setMode(Mode::Locked, now);
  show(Message::SafeLocked, now);
  play(800, 300);
}

inline void Controller::fail(uint32_t now) {
  settings_.failures++;
  dirty_ = true;
  play(400, 500);
  if (settings_.failures >= MAX_TRIES) {
    setMode(Mode::Lockout, now);
    lastBeep_ = now;
    message_ = Message::None;
  } else {
    setMode(Mode::Locked, now);
    show(Message::WrongPin, now);
  }
}

inline void Controller::resetFailures() {
  if (settings_.failures) {
    settings_.failures = 0;
    dirty_ = true;
  }
}

inline bool Controller::matches(const char *pin) const {
  for (uint8_t i = 0; i < PIN_LENGTH; i++)
    if (input_[i] != pin[i]) return false;
  return true;
}

inline void Controller::setMode(Mode next, uint32_t now) {
  mode_ = next;
  modeSince_ = now;
  clearInput(now);
}

inline void Controller::clearInput(uint32_t now) {
  for (uint8_t i = 0; i <= PIN_LENGTH; i++) input_[i] = 0;
  length_ = 0;
  inputSince_ = now;
}

inline void Controller::show(Message m, uint32_t now) {
  message_ = m;
  messageSince_ = now;
}

inline void Controller::flash(uint32_t now) {
  keyFlashUntil_ = now + KEY_FLASH_MS;
}

inline void Controller::play(uint16_t hz, uint16_t ms) {
  if (settings_.silent) return;
  if (toneCount_ == 4) {
    for (uint8_t i = 1; i < 4; i++) tones_[i - 1] = tones_[i];
    toneCount_--;
  }
  tones_[toneCount_].hz = hz;
  tones_[toneCount_].ms = ms;
  toneCount_++;
}

}  // namespace brasslock

#endif
