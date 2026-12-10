/**
 * BrassLock: the Arduino sketch.
 *
 * The hardware half of the safe. Each pass of the loop reads the keypad, the lock button, the
 * temperature sensor, and the distance sensor, hands them to the controller (controller.h), and
 * shows what display.h works out: two LCD lines and the backlight, the LEDs, the interior light,
 * and the servo. Sounds wait in a short queue and play one after another. Changed settings are
 * written to EEPROM. Nothing here waits with delay(): the sensor's echo is timed by an interrupt,
 * so a key is never missed while a sound plays, a message shows, or a ping is in the air.
 *
 * Board: Arduino Uno. Libraries: Keypad (Mark Stanley, Alexander Brevig), LiquidCrystal I2C (Frank
 * de Brabander), Servo, Wire, and EEPROM. The wiring is in pins.h and the README.
 */

#include <EEPROM.h>
#include <Keypad.h>
#include <LiquidCrystal_I2C.h>
#include <Servo.h>
#include <Wire.h>

#include "display.h"
#include "pins.h"

using namespace brasslock;

// --- Parts ---
char keymap[4][4] = {
    {'1', '2', '3', 'A'},
    {'4', '5', '6', 'B'},
    {'7', '8', '9', 'C'},
    {'*', '0', '#', 'D'},
};
byte rowPins[4] = {pins::keypadRows[0], pins::keypadRows[1], pins::keypadRows[2],
                   pins::keypadRows[3]};
byte colPins[4] = {pins::keypadCols[0], pins::keypadCols[1], pins::keypadCols[2],
                   pins::keypadCols[3]};
Keypad keypad(makeKeymap(keymap), rowPins, colPins, 4, 4);
LiquidCrystal_I2C lcd(pins::lcdAddress, LCD_COLUMNS, 2);
Servo bolt;
Controller safe;

// --- What is on the hardware now, so only changes are written ---
Frame shown;
bool lcdReady = false;
bool backlightOn = true;
int lastServo = -1;
unsigned long toneUntil = 0;

// --- Inputs ---
const unsigned long DEBOUNCE_MS = 30;
bool buttonStable = false;
bool buttonLast = false;
unsigned long buttonChanged = 0;

/** True once per press of the lock button, after it has been steady for DEBOUNCE_MS. */
bool lockButtonPressed(unsigned long now) {
  const bool reading = digitalRead(pins::lockButton) == HIGH;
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

/** The interior temperature, averaged over the last eight readings. */
int16_t temperatureTenths() {
  static uint16_t readings[8];
  static uint8_t next = 0;
  static bool filled = false;
  readings[next] = analogRead(pins::temperature);
  next = (next + 1) % 8;
  if (next == 0) filled = true;
  const uint8_t count = filled ? 8 : next;
  uint32_t sum = 0;
  for (uint8_t i = 0; i < count; i++) sum += readings[i];
  return Frame::tmp36Tenths(uint16_t(sum / count));
}

// --- Distance sensor (HC-SR04) ---
// TRIG shares D0 with the light and the green LED. The module pings when TRIG falls after at least
// 10 µs high, so a closed safe (D0 low) pings with a 10 µs pulse up, and an open one (D0 high) with
// a 10 µs dip down. Both are far too short for the light or the LED to show. ECHO stays high for as
// long as the sound takes to come back: 58 µs per centimeter there and back.
const unsigned long PING_EVERY_MS = 100;
const unsigned long ECHO_TIMEOUT_US = 30000;  // past 4 m the sensor reports nothing
volatile unsigned long echoRise = 0;
volatile unsigned long echoWidth = 0;
volatile bool echoDone = false;
unsigned long lastPing = 0;
unsigned long pingSentUs = 0;
bool pingWaiting = false;

/** Times the echo pulse in the background (interrupt INT1 on D3). */
void onEcho() {
  if (digitalRead(pins::distanceEcho) == HIGH) {
    echoRise = micros();
  } else {
    echoWidth = micros() - echoRise;
    echoDone = true;
  }
}

/** Sends a ping when one is due and hands any finished reading to the controller. */
void readDistance(unsigned long now) {
  if (echoDone) {
    noInterrupts();
    const unsigned long width = echoWidth;
    echoDone = false;
    interrupts();
    pingWaiting = false;
    safe.distance(width < ECHO_TIMEOUT_US ? uint16_t(width / 58) : 0, now);
  } else if (pingWaiting && micros() - pingSentUs > ECHO_TIMEOUT_US + 10000UL) {
    pingWaiting = false;
    // No echo at all. A closed safe takes that as nothing in range. An open one keeps its last
    // reading, so a dip the sensor missed can never set off the left-open alarm
    if (!shown.open) safe.distance(0, now);
  }

  if (pingWaiting || now - lastPing < PING_EVERY_MS) return;
  lastPing = now;
  digitalWrite(pins::openLine, shown.open ? LOW : HIGH);
  delayMicroseconds(10);
  digitalWrite(pins::openLine, shown.open ? HIGH : LOW);
  pingSentUs = micros();
  pingWaiting = true;
}

// --- Settings ---
// The sketch's own functions take and return only plain types: Tinkercad writes a prototype for
// every function at the top of the file, before the firmware's types exist.

/** Starts the controller from the record in EEPROM, or from the factory settings. */
void startSafe(unsigned long now) {
  uint8_t record[RECORD_SIZE];
  for (uint8_t i = 0; i < RECORD_SIZE; i++) record[i] = EEPROM.read(i);
  Settings s = Settings::factory();
  s.decode(record);  // leaves the factory settings when the record is not valid
  safe.begin(s, now);
}

/** Writes the controller's settings to EEPROM, only the bytes that changed. */
void saveSettings() {
  uint8_t record[RECORD_SIZE];
  safe.settings().encode(record);
  // Only bytes that changed are written, sparing the EEPROM's limited write cycles
  for (uint8_t i = 0; i < RECORD_SIZE; i++)
    if (EEPROM.read(i) != record[i]) EEPROM.write(i, record[i]);
}

// --- Outputs ---
// The degree sign is code 0xDF only in the LCD's common A00 character ROM. Kept as custom
// character 1, it looks the same on every HD44780 and in Tinkercad's simulated LCD.
const char DEGREE_SLOT = 1;
byte degreeGlyph[8] = {0b00110, 0b01001, 0b01001, 0b00110, 0, 0, 0, 0};

/** Shows what the safe shows at `now`, writing only what changed. */
void refresh(unsigned long now) {
  const Frame f = Frame::render(safe, now, temperatureTenths());
  for (uint8_t row = 0; row < 2; row++) {
    bool same = lcdReady;
    for (uint8_t i = 0; same && i < LCD_COLUMNS; i++) same = f.line[row][i] == shown.line[row][i];
    if (!same) {
      char text[LCD_COLUMNS + 1];
      for (uint8_t i = 0; i <= LCD_COLUMNS; i++)
        text[i] = f.line[row][i] == DEGREE ? DEGREE_SLOT : f.line[row][i];
      lcd.setCursor(0, row);
      lcd.print(text);
    }
  }
  lcdReady = true;
  if (f.backlight != backlightOn) {
    if (f.backlight)
      lcd.backlight();
    else
      lcd.noBacklight();
    backlightOn = f.backlight;
  }

  digitalWrite(pins::redLed, f.redLed);
  digitalWrite(pins::openLine, f.open);
  for (uint8_t i = 0; i < 3; i++) digitalWrite(pins::triesLeds[i], i < f.triesLit);
  if (f.servo != lastServo) {
    bolt.write(f.servo);
    lastServo = f.servo;
  }
  shown = f;
}

/** Plays the next queued sound once the one before it has finished. */
void playSounds(unsigned long now) {
  if (long(now - toneUntil) < 0) return;
  Tone t;
  if (safe.takeTone(t)) {
    tone(pins::buzzer, t.hz, t.ms);
    toneUntil = now + t.ms + 20;
  }
}

// --- Arduino ---
void setup() {
  pinMode(pins::redLed, OUTPUT);
  pinMode(pins::openLine, OUTPUT);
  pinMode(pins::distanceEcho, INPUT);
  pinMode(pins::buzzer, OUTPUT);
  for (uint8_t i = 0; i < 3; i++) pinMode(pins::triesLeds[i], OUTPUT);
  pinMode(pins::lockButton, INPUT);  // with an external pull-down resistor

  Wire.begin();
  lcd.init();
  lcd.createChar(DEGREE_SLOT, degreeGlyph);
  lcd.backlight();
  bolt.attach(pins::servo);
  attachInterrupt(digitalPinToInterrupt(pins::distanceEcho), onEcho, CHANGE);
  startSafe(millis());
}

void loop() {
  const unsigned long now = millis();
  const char key = keypad.getKey();
  if (key) safe.key(key, now);
  if (lockButtonPressed(now)) safe.lockButton(now);
  readDistance(now);
  safe.tick(now);

  if (safe.settingsChanged()) {
    saveSettings();
    safe.settingsSaved();
  }
  refresh(now);
  playSounds(now);
}
