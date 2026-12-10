/**
 * BrassLock: LED colors.
 *
 * One set of LED colors for the safe and the circuit, picked to stay apart under the renderer's
 * tone mapping: a yellow-leaning green and a deep blue, so the green LED never reads as one of the
 * blue try LEDs. The page's own LEDs use the same values (--led-* in tokens.css).
 */

import * as T from "three";

export const LED_COLORS = {
  red: "#ff3b22",
  green: "#22e03c",
  blue: "#2f62ff",
} as const;

/** How strongly a lit LED glows. Lower keeps its color. Higher washes it toward white. */
export const LED_GLOW = 1.5;

/** An LED lens: tinted with its color when off, glowing when on. */
export function ledMaterial(
  color: string,
  options: T.MeshStandardMaterialParameters = {},
): T.MeshStandardMaterial {
  return new T.MeshStandardMaterial({
    color: new T.Color(color).multiplyScalar(0.28),
    emissive: color,
    emissiveIntensity: 0,
    roughness: 0.25,
    ...options,
  });
}
