/**
 * BrassLock: an Arduino keypad safe.
 *
 * Enter the 4-digit PIN on the keypad to open the bolt. Three wrong PINs lock the keypad for a
 * minute. A changes the PIN (the current PIN first, then the new one twice), B switches the sound
 * on and off, C deletes a digit, * cancels, and D or the lock button locks the safe again. The PIN,
 * the sound setting, and the failed tries are kept in EEPROM, so they survive a power cut.
 *
 * A distance sensor knows when someone is at the safe: within 80 cm, and for 3 seconds after they
 * step away. With nobody there the screen sleeps and the keypad is off. A safe left open blinks its
 * red LED and beeps until someone comes back. The lock button always works, so a sensor that fails
 * can never keep the owner out.
 *
 * Nothing waits with delay(). Each pass of loop() reads the inputs, updates the safe, and shows the
 * result, so a key is never missed while a sound plays or a message shows.
 *
 * Board: Arduino Uno. Libraries: Keypad (Mark Stanley, Alexander Brevig), LiquidCrystal I2C (Frank
 * de Brabander), Servo, Wire, and EEPROM. This one file also runs as it is in Tinkercad, and in the
 * browser through firmware/emulator/.
 */

#include <EEPROM.h>
#include <Keypad.h>
#include <LiquidCrystal_I2C.h>
#include <Servo.h>
#include <Wire.h>

// --- Pins ---
// The Uno has 20 usable pins and the safe needs 21 signals. The interior light and the green LED
// mean the same thing ("open"), so they share D0, and so does the distance sensor's TRIG. D0 and D1
// are the USB serial pins, so Serial is never used. A4 and A5 carry the LCD's I2C bus.
const byte PIN_OPEN_LINE = 0;                 // interior light (via an NPN), green LED, sensor TRIG
const byte PIN_SERVO = 1;                     // the bolt
const byte PIN_RED_LED = 2;                   // a lockout, a wrong PIN, and each key
const byte PIN_ECHO = 3;                      // sensor ECHO, on interrupt INT1
const byte PIN_BUZZER = 8;                    // piezo
const byte PIN_LOCK_BUTTON = 9;               // pressed = HIGH, with a 10 kOhm pull-down
const byte PIN_TRIES_LEDS[3] = {10, 11, 12};  // one LED per try left
const byte PIN_TEMPERATURE = A3;              // TMP36 output
// Keypad rows top to bottom and columns left to right. The bottom row (* 0 # D) is on D13, so the
// temperature sensor can have an analog pin.
byte rowPins[4] = {A0, A1, A2, 13};
byte colPins[4] = {7, 6, 5, 4};
const byte LCD_ADDRESS = 0x27;  // 16x2 LCD with a PCF8574 backpack

// --- Rules ---
const byte PIN_LENGTH = 4;
const byte MAX_TRIES = 3;
const unsigned long LOCKOUT_MS = 60000;         // after three wrong PINs
const unsigned long INPUT_TIMEOUT_MS = 15000;   // half-typed input is cleared
const unsigned long OPEN_WARNING_MS = 300000;   // open for five minutes with someone there: remind
const unsigned long MESSAGE_MS = 2000;          // how long a message stays on the screen
const unsigned long KEY_FLASH_MS = 80;          // the red LED blinks with each key
const unsigned int NEAR_CM = 80;                // someone standing at the safe
const unsigned long AWAY_MS = 3000;             // nobody near for this long: they have left
const unsigned long LEFT_OPEN_ALARM_MS = 4000;  // a safe left open sounds its alarm this often

// --- Modes ---
const byte MODE_LOCKED = 0;
const byte MODE_OPEN = 1;
const byte MODE_LOCKOUT = 2;
const byte MODE_CURRENT_PIN = 3;  // changing the PIN: the current one first
const byte MODE_NEW_PIN = 4;
const byte MODE_CONFIRM_PIN = 5;  // the new PIN once more

// --- Messages that replace the screen for a moment ---
const byte MESSAGE_NONE = 0;
const byte MESSAGE_WRONG_PIN = 1;
const byte MESSAGE_PIN_CHANGED = 2;
const byte MESSAGE_PINS_DIFFER = 3;
const byte MESSAGE_ALREADY_LOCKED = 4;
const byte MESSAGE_SOUND_ON = 5;
const byte MESSAGE_SOUND_OFF = 6;
const byte MESSAGE_SAFE_LOCKED = 7;
const byte MESSAGE_TIMED_OUT = 8;
const byte MESSAGE_CANCELLED = 9;

// --- Parts ---
char keymap[4][4] = {
    {'1', '2', '3', 'A'},
    {'4', '5', '6', 'B'},
    {'7', '8', '9', 'C'},
    {'*', '0', '#', 'D'},
};
Keypad keypad(makeKeymap(keymap), rowPins, colPins, 4, 4);
LiquidCrystal_I2C lcd(LCD_ADDRESS, 16, 2);
Servo bolt;

// --- Saved settings ---
char savedPin[PIN_LENGTH] = {'1', '2', '3', '4'};
byte failures = 0;  // wrong PINs in a row, saved so pulling the plug cannot end a lockout
bool silentMode = false;
bool settingsChanged = false;

// --- The safe now ---
byte mode = MODE_LOCKED;
byte message = MESSAGE_NONE;
char typed[PIN_LENGTH];  // the digits entered so far
byte entered = 0;
char newPin[PIN_LENGTH];  // the new PIN, kept while it is typed a second time
unsigned long modeSince = 0;
unsigned long typedSince = 0;
unsigned long messageSince = 0;
unsigned long lastBeep = 0;
unsigned long keyFlashUntil = 0;
unsigned long lastSeen = 0;  // the last sign of someone at the safe
bool someoneNear = true;     // the latest distance reading was within NEAR_CM
bool alarmOn = false;

// --- Sounds wait here and play one after another ---
unsigned int toneHz[4];
unsigned int toneMs[4];
byte toneCount = 0;
unsigned long toneUntil = 0;

/** Queues a sound unless the safe is silent. A full queue drops its oldest sound. */
void playTone(unsigned int hz, unsigned int ms) {
  if (silentMode) return;
  if (toneCount == 4) {
    for (byte i = 1; i < 4; i++) {
      toneHz[i - 1] = toneHz[i];
      toneMs[i - 1] = toneMs[i];
    }
    toneCount--;
  }
  toneHz[toneCount] = hz;
  toneMs[toneCount] = ms;
  toneCount++;
}

/** Plays the next queued sound once the one before it has finished. */
void playSounds(unsigned long now) {
  if (toneCount == 0 || long(now - toneUntil) < 0) return;
  tone(PIN_BUZZER, toneHz[0], toneMs[0]);
  toneUntil = now + toneMs[0] + 20;
  for (byte i = 1; i < toneCount; i++) {
    toneHz[i - 1] = toneHz[i];
    toneMs[i - 1] = toneMs[i];
  }
  toneCount--;
}

// --- Someone at the safe ---

/** True while the sensor sees someone within NEAR_CM, or saw them, or they pressed something, less
 * than AWAY_MS ago. */
bool someoneHere(unsigned long now) {
  return someoneNear || now - lastSeen < AWAY_MS;
}

/** True when the safe is open and nobody is at it. */
bool leftOpen(unsigned long now) {
  return mode == MODE_OPEN && !someoneHere(now);
}

/** The screen is lit while someone is at the safe, and always while it is open or locked out. */
bool screenAwake(unsigned long now) {
  return mode == MODE_OPEN || mode == MODE_LOCKOUT || someoneHere(now);
}

/** Seconds left in a lockout, rounded up as a countdown should be. */
unsigned long lockoutSecondsLeft(unsigned long now) {
  return (LOCKOUT_MS - (now - modeSince) + 999) / 1000;
}

// --- Changing state ---

void clearTyped(unsigned long now) {
  for (byte i = 0; i < PIN_LENGTH; i++) typed[i] = 0;
  entered = 0;
  typedSince = now;
}

void setMode(byte next, unsigned long now) {
  mode = next;
  modeSince = now;
  clearTyped(now);
}

void showMessage(byte m, unsigned long now) {
  message = m;
  messageSince = now;
}

bool typedMatches(const char *pin) {
  for (byte i = 0; i < PIN_LENGTH; i++) {
    if (typed[i] != pin[i]) return false;
  }
  return true;
}

void resetFailures() {
  if (failures > 0) {
    failures = 0;
    settingsChanged = true;
  }
}

void openSafe(unsigned long now) {
  resetFailures();
  setMode(MODE_OPEN, now);
  lastBeep = now;
  playTone(1500, 400);
}

void lockSafe(unsigned long now) {
  setMode(MODE_LOCKED, now);
  showMessage(MESSAGE_SAFE_LOCKED, now);
  playTone(800, 300);
}

void wrongPin(unsigned long now) {
  failures++;
  settingsChanged = true;
  playTone(400, 500);
  if (failures >= MAX_TRIES) {
    setMode(MODE_LOCKOUT, now);
    lastBeep = now;
    message = MESSAGE_NONE;
  } else {
    setMode(MODE_LOCKED, now);
    showMessage(MESSAGE_WRONG_PIN, now);
  }
}

/** Runs when the fourth digit is typed: what it means depends on the mode. */
void checkTypedPin(unsigned long now) {
  if (mode == MODE_LOCKED) {
    if (typedMatches(savedPin)) {
      openSafe(now);
    } else {
      wrongPin(now);
    }
  } else if (mode == MODE_CURRENT_PIN) {
    if (typedMatches(savedPin)) {
      resetFailures();
      setMode(MODE_NEW_PIN, now);
    } else {
      wrongPin(now);
    }
  } else if (mode == MODE_NEW_PIN) {
    for (byte i = 0; i < PIN_LENGTH; i++) newPin[i] = typed[i];
    setMode(MODE_CONFIRM_PIN, now);
  } else if (mode == MODE_CONFIRM_PIN) {
    if (typedMatches(newPin)) {
      for (byte i = 0; i < PIN_LENGTH; i++) savedPin[i] = newPin[i];
      settingsChanged = true;
      setMode(MODE_LOCKED, now);
      showMessage(MESSAGE_PIN_CHANGED, now);
      playTone(1500, 400);
    } else {
      setMode(MODE_LOCKED, now);
      showMessage(MESSAGE_PINS_DIFFER, now);
      playTone(400, 400);
    }
  }
}

// --- Inputs ---

/** A key on the keypad. Ignored while nobody is at the safe. */
void pressKey(char key, unsigned long now) {
  if (!someoneHere(now)) return;
  lastSeen = now;
  if (mode == MODE_LOCKOUT) return;

  if (key == 'B') {
    silentMode = !silentMode;
    settingsChanged = true;
    showMessage(silentMode ? MESSAGE_SOUND_OFF : MESSAGE_SOUND_ON, now);
    playTone(1500, 150);  // heard only when the sound has just come back on
    return;
  }
  if (mode == MODE_OPEN) {
    if (key == 'D') lockSafe(now);
    return;
  }

  keyFlashUntil = now + KEY_FLASH_MS;
  if (key == '*') {
    if (entered > 0 || mode != MODE_LOCKED) {
      setMode(MODE_LOCKED, now);
      showMessage(MESSAGE_CANCELLED, now);
      playTone(600, 120);
    }
  } else if (key == 'C') {
    if (entered > 0) {
      entered--;
      typed[entered] = 0;
    }
    typedSince = now;
    playTone(900, 50);
  } else if (key == 'A') {
    if (mode == MODE_LOCKED) {
      setMode(MODE_CURRENT_PIN, now);
      playTone(1000, 60);
    }
  } else if (key == 'D') {
    showMessage(MESSAGE_ALREADY_LOCKED, now);
  } else if (key >= '0' && key <= '9') {
    message = MESSAGE_NONE;
    typedSince = now;
    typed[entered] = key;
    entered++;
    playTone(1000, 60);
    if (entered == PIN_LENGTH) checkTypedPin(now);
  }
}

/** The lock button: locks an open safe, and wakes a sleeping screen. */
void pressLockButton(unsigned long now) {
  bool waking = !someoneHere(now);
  lastSeen = now;
  if (mode == MODE_OPEN) {
    lockSafe(now);
  } else if (mode != MODE_LOCKOUT && !waking) {
    showMessage(MESSAGE_ALREADY_LOCKED, now);
  }
}

/** A distance reading in centimeters, 0 when nothing is in range. */
void distanceReading(unsigned int cm, unsigned long now) {
  someoneNear = cm > 0 && cm <= NEAR_CM;
  if (someoneNear) lastSeen = now;
}

/** Called on every pass of the loop: timers, the lockout, someone leaving, and alarms. */
void updateTimers(unsigned long now) {
  if (message != MESSAGE_NONE && now - messageSince >= MESSAGE_MS) message = MESSAGE_NONE;

  if (mode == MODE_LOCKOUT) {
    if (now - modeSince >= LOCKOUT_MS) {
      failures = 0;
      settingsChanged = true;
      setMode(MODE_LOCKED, now);
    } else if (now - lastBeep >= 2000) {
      lastBeep = now;
      playTone(1000, 200);
    }
    return;
  }

  // A safe left open: a two-tone alarm at once, then every LEFT_OPEN_ALARM_MS until someone
  // is back.
  if (leftOpen(now)) {
    if (!alarmOn || now - lastBeep >= LEFT_OPEN_ALARM_MS) {
      alarmOn = true;
      lastBeep = now;
      playTone(2000, 150);
      playTone(1500, 150);
    }
    return;
  }
  alarmOn = false;

  if (mode == MODE_OPEN && now - modeSince >= OPEN_WARNING_MS && now - lastBeep >= 1000) {
    lastBeep = now;
    playTone(2000, 100);
  }

  // Whoever was typing has left: drop what they typed, so the next person starts clean.
  bool changingPin = mode == MODE_CURRENT_PIN || mode == MODE_NEW_PIN || mode == MODE_CONFIRM_PIN;
  if ((entered > 0 || changingPin) && !someoneHere(now)) {
    setMode(MODE_LOCKED, now);
    return;
  }
  if ((entered > 0 || changingPin) && now - typedSince >= INPUT_TIMEOUT_MS) {
    setMode(MODE_LOCKED, now);
    showMessage(MESSAGE_TIMED_OUT, now);
  }
}

// --- Lock button ---
const unsigned long DEBOUNCE_MS = 30;
bool buttonStable = false;
bool buttonLast = false;
unsigned long buttonChanged = 0;

/** True once per press of the lock button, after it has been steady for DEBOUNCE_MS. */
bool lockButtonPressed(unsigned long now) {
  bool reading = digitalRead(PIN_LOCK_BUTTON) == HIGH;
  if (reading != buttonLast) {
    buttonLast = reading;
    buttonChanged = now;
  }
  if (now - buttonChanged >= DEBOUNCE_MS && reading != buttonStable) {
    buttonStable = reading;
    return buttonStable;
  }
  return false;
}

// --- Temperature (TMP36) ---

/** Tenths of a degree Celsius, averaged over the last eight readings. The TMP36 gives 500 mV at 0
 * degrees and 10 mV per degree, so tenths of a degree are millivolts minus 500. */
int temperatureTenths() {
  static int readings[8];
  static byte next = 0;
  static bool filled = false;
  readings[next] = analogRead(PIN_TEMPERATURE);
  next = (next + 1) % 8;
  if (next == 0) filled = true;
  byte count = filled ? 8 : next;
  long sum = 0;
  for (byte i = 0; i < count; i++) sum += readings[i];
  long millivolts = (sum / count) * 5000L / 1024L;
  return int(millivolts - 500);
}

// --- Distance sensor (HC-SR04) ---
// TRIG shares D0 with the light and the green LED. The module pings when TRIG falls after at least
// 10 us high, so a closed safe (D0 low) pings with a 10 us pulse up, and an open one (D0 high) with
// a 10 us dip down. Both are far too short for the light or the LED to show. ECHO stays high for as
// long as the sound takes to come back: 58 us per centimeter there and back.
const unsigned long PING_EVERY_MS = 100;
const unsigned long ECHO_TIMEOUT_US = 30000;  // past 4 m the sensor reports nothing
volatile unsigned long echoRise = 0;
volatile unsigned long echoWidth = 0;
volatile bool echoDone = false;
unsigned long lastPing = 0;
unsigned long pingSentUs = 0;
bool pingWaiting = false;
bool openLineHigh = false;  // what D0 shows between pings

/** Times the echo pulse in the background (interrupt INT1 on D3). */
void onEcho() {
  if (digitalRead(PIN_ECHO) == HIGH) {
    echoRise = micros();
  } else {
    echoWidth = micros() - echoRise;
    echoDone = true;
  }
}

/** Sends a ping when one is due, and passes on any finished reading. */
void readDistance(unsigned long now) {
  if (echoDone) {
    noInterrupts();
    unsigned long width = echoWidth;
    echoDone = false;
    interrupts();
    pingWaiting = false;
    // Under 30 ms the reading is at most 517 cm, so it fits an unsigned int.
    distanceReading(width < ECHO_TIMEOUT_US ? (unsigned int)(width / 58) : 0, now);
  } else if (pingWaiting && micros() - pingSentUs > ECHO_TIMEOUT_US + 10000UL) {
    pingWaiting = false;
    // No echo at all. A closed safe takes that as nothing in range. An open one keeps its last
    // reading, so a dip the sensor missed can never set off the left-open alarm.
    if (!openLineHigh) distanceReading(0, now);
  }

  if (pingWaiting || now - lastPing < PING_EVERY_MS) return;
  lastPing = now;
  digitalWrite(PIN_OPEN_LINE, openLineHigh ? LOW : HIGH);
  delayMicroseconds(10);
  digitalWrite(PIN_OPEN_LINE, openLineHigh ? HIGH : LOW);
  pingSentUs = micros();
  pingWaiting = true;
}

// --- Saved settings (EEPROM) ---
// One 10-byte record: "BL", a version, the four PIN digits, the failures, the silent flag, and a
// checksum. A record that does not check out (a new board, another sketch, a write cut short) is
// ignored and the factory settings apply: PIN 1234, sound on.
const byte RECORD_SIZE = 10;
const byte RECORD_VERSION = 1;

/** The sum of the first nine bytes of a record, to catch one that was damaged. */
byte recordChecksum(const byte *record) {
  byte sum = 0;
  for (byte i = 0; i < RECORD_SIZE - 1; i++) sum += record[i];
  return sum;
}

void loadSettings() {
  byte record[RECORD_SIZE];
  for (byte i = 0; i < RECORD_SIZE; i++) record[i] = EEPROM.read(i);
  if (record[0] != 'B' || record[1] != 'L' || record[2] != RECORD_VERSION) return;
  if (record[9] != recordChecksum(record)) return;
  for (byte i = 0; i < PIN_LENGTH; i++) {
    if (record[3 + i] < '0' || record[3 + i] > '9') return;
  }
  if (record[7] > MAX_TRIES || record[8] > 1) return;
  for (byte i = 0; i < PIN_LENGTH; i++) savedPin[i] = record[3 + i];
  failures = record[7];
  silentMode = record[8] == 1;
}

/** Writes the settings, only the bytes that changed, sparing the EEPROM's limited write cycles. */
void saveSettings() {
  byte record[RECORD_SIZE];
  record[0] = 'B';
  record[1] = 'L';
  record[2] = RECORD_VERSION;
  for (byte i = 0; i < PIN_LENGTH; i++) record[3 + i] = savedPin[i];
  record[7] = failures;
  record[8] = silentMode ? 1 : 0;
  record[9] = recordChecksum(record);
  for (byte i = 0; i < RECORD_SIZE; i++) {
    if (EEPROM.read(i) != record[i]) EEPROM.write(i, record[i]);
  }
}

// --- The screen ---
// The degree sign is code 0xDF only in some LCDs' character sets. Kept as custom character 1, it
// looks the same on every HD44780 and in Tinkercad.
const char DEGREE = 1;
byte degreeGlyph[8] = {0b00110, 0b01001, 0b01001, 0b00110, 0, 0, 0, 0};
char line1[17];
char line2[17];
char shown1[17];
char shown2[17];
bool backlightOn = true;
int servoAngle = -1;

/** Writes `text` centered on a 16-character line. */
void centerText(char *line, const char *text) {
  for (byte i = 0; i < 16; i++) line[i] = ' ';
  line[16] = 0;
  byte length = 0;
  while (text[length] != 0 && length < 16) length++;
  byte start = (16 - length) / 2;
  for (byte i = 0; i < length; i++) line[start + i] = text[i];
}

/** Appends a whole number to a text, returning where the text now ends. */
char *appendNumber(char *at, long value) {
  if (value < 0) {
    *at++ = '-';
    value = -value;
  }
  char digits[10];
  byte count = 0;
  do {
    digits[count++] = '0' + value % 10;
    value /= 10;
  } while (value > 0 && count < 10);
  while (count > 0) *at++ = digits[--count];
  return at;
}

/** Appends words to a text, returning where the text now ends. */
char *appendText(char *at, const char *words) {
  while (*words != 0) *at++ = *words++;
  return at;
}

/** The four PIN places: typed digits as *, the rest as _, spaced out. */
void pinSlots(char *line) {
  for (byte i = 0; i < 16; i++) line[i] = ' ';
  line[16] = 0;
  for (byte i = 0; i < PIN_LENGTH; i++) line[5 + i * 2] = i < entered ? '*' : '_';
}

/** Works out the two lines of the LCD at `now`. */
void buildScreen(unsigned long now, int tenths) {
  char text[17];
  char *end = text;

  if (message != MESSAGE_NONE) {
    if (message == MESSAGE_WRONG_PIN) {
      centerText(line1, "Wrong PIN");
      end = appendNumber(text, MAX_TRIES - failures);
      end = appendText(end, MAX_TRIES - failures == 1 ? " try left" : " tries left");
      *end = 0;
      centerText(line2, text);
    } else if (message == MESSAGE_PIN_CHANGED) {
      centerText(line1, "PIN changed");
      centerText(line2, "Saved");
    } else if (message == MESSAGE_PINS_DIFFER) {
      centerText(line1, "PINs differ");
      centerText(line2, "Nothing changed");
    } else if (message == MESSAGE_ALREADY_LOCKED) {
      centerText(line1, "Already locked");
      centerText(line2, "Enter your PIN");
    } else if (message == MESSAGE_SOUND_ON) {
      centerText(line1, "Sound on");
      centerText(line2, "B to switch");
    } else if (message == MESSAGE_SOUND_OFF) {
      centerText(line1, "Silent mode");
      centerText(line2, "B to switch");
    } else if (message == MESSAGE_SAFE_LOCKED) {
      centerText(line1, "Safe locked");
      centerText(line2, "Bolt closed");
    } else if (message == MESSAGE_TIMED_OUT) {
      centerText(line1, "Timed out");
      centerText(line2, "Start again");
    } else {
      centerText(line1, "Cancelled");
      centerText(line2, "");
    }
    return;
  }

  if (mode == MODE_OPEN) {
    if (leftOpen(now)) {
      centerText(line1, "Safe left open");
      end = appendText(text, "Please lock it");
    } else if (now - modeSince >= OPEN_WARNING_MS) {
      centerText(line1, "Close the door");
      end = appendText(text, "Open ");
      end = appendNumber(end, (now - modeSince) / 60000UL);
      end = appendText(end, " min");
    } else {
      centerText(line1, "Safe open");
      int size = tenths < 0 ? -tenths : tenths;
      end = appendText(text, "Inside ");
      // The sign goes first, also for -0.5, which has no whole degrees to carry it.
      if (tenths < 0) *end++ = '-';
      end = appendNumber(end, size / 10);
      *end++ = '.';
      *end++ = '0' + size % 10;
      *end++ = DEGREE;
      *end++ = 'C';
    }
    *end = 0;
    centerText(line2, text);
  } else if (mode == MODE_LOCKOUT) {
    centerText(line1, "Locked out");
    end = appendText(text, "Wait ");
    end = appendNumber(end, lockoutSecondsLeft(now));
    end = appendText(end, " s");
    *end = 0;
    centerText(line2, text);
  } else {
    if (mode == MODE_CURRENT_PIN) {
      centerText(line1, "Current PIN");
    } else if (mode == MODE_NEW_PIN) {
      centerText(line1, "New PIN");
    } else if (mode == MODE_CONFIRM_PIN) {
      centerText(line1, "Repeat new PIN");
    } else {
      centerText(line1, "Enter your PIN");
    }
    pinSlots(line2);
  }
}

/** Writes a line to the LCD if it changed since it was last written. */
void printLine(byte row, const char *line, char *shown) {
  bool same = true;
  for (byte i = 0; i < 16; i++) {
    if (line[i] != shown[i]) same = false;
  }
  if (same) return;
  lcd.setCursor(0, row);
  lcd.print(line);
  for (byte i = 0; i <= 16; i++) shown[i] = line[i];
}

/** Shows the safe at `now`: the LCD, its backlight, the LEDs, the light, and the bolt. */
void refresh(unsigned long now) {
  buildScreen(now, temperatureTenths());
  printLine(0, line1, shown1);
  printLine(1, line2, shown2);

  bool awake = screenAwake(now);
  if (awake != backlightOn) {
    if (awake) {
      lcd.backlight();
    } else {
      lcd.noBacklight();
    }
    backlightOn = awake;
  }

  // The red LED: a lockout, a wrong PIN, each key, and a blink once a second while left open.
  bool red = mode == MODE_LOCKOUT || message == MESSAGE_WRONG_PIN ||
             message == MESSAGE_PINS_DIFFER || long(keyFlashUntil - now) > 0 ||
             (leftOpen(now) && now % 1000 < 500);
  digitalWrite(PIN_RED_LED, red ? HIGH : LOW);

  openLineHigh = mode == MODE_OPEN;
  digitalWrite(PIN_OPEN_LINE, openLineHigh ? HIGH : LOW);
  for (byte i = 0; i < 3; i++) {
    digitalWrite(PIN_TRIES_LEDS[i], i < MAX_TRIES - failures ? HIGH : LOW);
  }

  int angle = mode == MODE_OPEN ? 90 : 0;
  if (angle != servoAngle) {
    bolt.write(angle);
    servoAngle = angle;
  }
}

// --- Arduino ---
void setup() {
  pinMode(PIN_RED_LED, OUTPUT);
  pinMode(PIN_OPEN_LINE, OUTPUT);
  pinMode(PIN_ECHO, INPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  for (byte i = 0; i < 3; i++) pinMode(PIN_TRIES_LEDS[i], OUTPUT);
  pinMode(PIN_LOCK_BUTTON, INPUT);  // with an external pull-down resistor

  Wire.begin();
  lcd.init();
  lcd.createChar(DEGREE, degreeGlyph);
  lcd.backlight();
  bolt.attach(PIN_SERVO);
  attachInterrupt(digitalPinToInterrupt(PIN_ECHO), onEcho, CHANGE);

  loadSettings();
  if (failures > MAX_TRIES) failures = MAX_TRIES;
  unsigned long now = millis();
  // A lockout cut short by a power cut starts again in full.
  setMode(failures >= MAX_TRIES ? MODE_LOCKOUT : MODE_LOCKED, now);
  lastBeep = now;
  keyFlashUntil = now;
  lastSeen = now;  // whoever switched it on is there until the sensor says otherwise
}

void loop() {
  unsigned long now = millis();
  char key = keypad.getKey();
  if (key != NO_KEY) pressKey(key, now);
  if (lockButtonPressed(now)) pressLockButton(now);
  readDistance(now);
  updateTimers(now);

  if (settingsChanged) {
    saveSettings();
    settingsChanged = false;
  }
  refresh(now);
  playSounds(now);
}
