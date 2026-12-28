/**
 * BrassLock: the LCD.
 *
 * Draws the 16x2 character LCD the way the HD44780 chip does: every character a grid of 5x8 dots,
 * with the unlit dots faintly visible. The characters come from oled-font-5x7, the classic 5x7 font
 * the chip's own character set is modeled on, plus the chip's degree sign (code 0xDF) and the eight
 * custom characters (codes 0-7) a sketch defines with createChar(). The same drawing feeds the
 * control panel and the screen on the 3D safe.
 */

import font from "oled-font-5x7";

export const COLUMNS = 16;
export const ROWS = 2;
/** The HD44780's own degree sign in its A00 character set. */
export const DEGREE_CODE = 0xdf;

// The degree sign as five columns (lowest bit at the top): a small ring in the top corner.
const DEGREE = [0x00, 0x06, 0x09, 0x09, 0x06];
const BLANK = [0, 0, 0, 0, 0];

/** Custom characters that stand for a character of text, by their eight rows of dots. */
const KNOWN_CUSTOM: Record<string, string> = {
  "6,9,9,6,0,0,0,0": "°",
};

/** The eight rows of custom character `code` (0-7), five dots each, the leftmost dot highest. */
function customRows(code: number, customChars: ArrayLike<number>): number[] {
  return Array.from(
    { length: 8 },
    (_, row) => customChars[code * 8 + row] ?? 0,
  );
}

/**
 * The five dot columns for a character code. Codes 0-7 are the sketch's custom characters, drawn
 * from `customChars`. Unknown codes are blank, as on the chip.
 */
export function glyph(
  code: number,
  customChars?: ArrayLike<number>,
): readonly number[] {
  if (code < 8 && customChars) {
    const rows = customRows(code, customChars);
    // Turn rows of dots into columns, the way the font stores them.
    return Array.from({ length: 5 }, (_, x) =>
      rows.reduce(
        (column, bits, y) => column | (((bits >> (4 - x)) & 1) << y),
        0,
      ),
    );
  }
  if (code === DEGREE_CODE) return DEGREE;
  const index = font.lookup.indexOf(String.fromCharCode(code));
  // The font is 5x7: the eighth row is the cursor's, left dark.
  return index < 0
    ? BLANK
    : font.fontData.slice(index * 5, index * 5 + 5).map((c) => c & 0x7f);
}

/** The text of one LCD line, with the degree sign as ° (from the chip or a custom character). */
export function lineText(
  codes: ArrayLike<number>,
  customChars?: ArrayLike<number>,
): string {
  return Array.from(codes, (code) => {
    if (code === DEGREE_CODE) return "°";
    if (code < 8 && customChars)
      return KNOWN_CUSTOM[customRows(code, customChars).join()] ?? "?";
    return String.fromCharCode(code);
  }).join("");
}

export interface LcdStyle {
  /** The backlight. */
  background: string;
  /** A lit dot. */
  on: string;
  /** An unlit dot: the faint grid every character cell shows. */
  off: string;
}

/** The blue backlight and white characters of the LCD in the Tinkercad circuit. */
export const BLUE_LCD: LcdStyle = {
  background: "#1f47c4",
  on: "#eef4ff",
  off: "rgba(255, 255, 255, 0.09)",
};

/** The same glass with its backlight off: the characters stay, faint against the dark. */
export const DARK_LCD: LcdStyle = {
  background: "#0c1a45",
  on: "rgba(170, 190, 240, 0.32)",
  off: "rgba(255, 255, 255, 0.025)",
};

/** The style for a lit or sleeping backlight. */
export function lcdStyle(backlight: boolean): LcdStyle {
  return backlight ? BLUE_LCD : DARK_LCD;
}

/**
 * Draws both lines into the context, filling `width` x `height`. Each cell is 5x8 dots with a dot's
 * gap between characters and lines, as on the glass.
 */
export function drawLcd(
  ctx: CanvasRenderingContext2D,
  lines: readonly ArrayLike<number>[],
  width: number,
  height: number,
  style: LcdStyle = BLUE_LCD,
  customChars?: ArrayLike<number>,
): void {
  ctx.fillStyle = style.background;
  ctx.fillRect(0, 0, width, height);
  // 16 cells of 5 dots plus a gap each, with a margin, and 2 rows of 8 dots plus gaps.
  const dotsWide = COLUMNS * 6 + 3;
  const dotsHigh = ROWS * 9 + 3;
  const pitch = Math.min(width / dotsWide, height / dotsHigh);
  const dot = pitch * 0.82;
  const left = (width - pitch * (COLUMNS * 6 - 1)) / 2;
  const top = (height - pitch * (ROWS * 9 - 1)) / 2;
  for (let row = 0; row < ROWS; row++) {
    const codes = lines[row] ?? [];
    for (let column = 0; column < COLUMNS; column++) {
      const columns = glyph(codes[column] ?? 32, customChars);
      for (let x = 0; x < 5; x++)
        for (let y = 0; y < 8; y++) {
          const lit = ((columns[x] ?? 0) >> y) & 1;
          ctx.fillStyle = lit ? style.on : style.off;
          ctx.fillRect(
            left + (column * 6 + x) * pitch,
            top + (row * 9 + y) * pitch,
            dot,
            dot,
          );
        }
    }
  }
}
