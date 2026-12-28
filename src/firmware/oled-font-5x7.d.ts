/**
 * BrassLock: types for the oled-font-5x7 package (MIT, Suz Hinton).
 *
 * A 5x7 dot-matrix font, stored as columns.
 */

declare module "oled-font-5x7" {
  const font: {
    width: number;
    height: number;
    /** Five column bytes per character, the lowest bit at the top. */
    fontData: number[];
    /** The characters in fontData order. */
    lookup: string[];
  };
  export default font;
}
