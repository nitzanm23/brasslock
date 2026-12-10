/**
 * BrassLock: the buzzer.
 *
 * Plays the firmware's sounds the way the piezo does: tone() makes a square wave, so each sound is
 * a square wave at the firmware's frequency and length, softened a little so it is pleasant through
 * speakers. Sounds play one after another, as the sketch's queue does. The audio context starts on
 * the first sound, which always follows a click or a key press.
 */

export interface Buzzer {
  play(hz: number, ms: number): void;
  /** The page's speaker switch (the firmware's own silent mode is the B key). */
  setEnabled(on: boolean): void;
}

const LEVEL = 0.05;

/** Creates the buzzer. The audio context is made on the first sound, after a click or key. */
export function createBuzzer(
  createContext: () => AudioContext = () => new AudioContext(),
): Buzzer {
  let ctx: AudioContext | null = null;
  let enabled = true;
  /** When the queue is free again, in the context's seconds. */
  let freeAt = 0;

  return {
    play(hz, ms) {
      if (!enabled || typeof AudioContext === "undefined") return;
      ctx ??= createContext();
      if (ctx.state === "suspended") void ctx.resume().catch(() => {});
      const start = Math.max(ctx.currentTime + 0.005, freeAt);
      const end = start + ms / 1000;
      freeAt = end + 0.02;

      const wave = ctx.createOscillator();
      wave.type = "square";
      wave.frequency.value = hz;
      const soften = ctx.createBiquadFilter();
      soften.type = "lowpass";
      soften.frequency.value = 3600;
      const level = ctx.createGain();
      level.gain.setValueAtTime(0, start);
      level.gain.linearRampToValueAtTime(LEVEL, start + 0.004);
      level.gain.setValueAtTime(LEVEL, end - 0.006);
      level.gain.linearRampToValueAtTime(0, end);
      wave.connect(soften).connect(level).connect(ctx.destination);
      wave.start(start);
      wave.stop(end + 0.01);
    },
    setEnabled(on) {
      enabled = on;
    },
  };
}
