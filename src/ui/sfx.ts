import { isMuted } from "../data/storage";

// Small synthesized sound effects (no audio files needed).
let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (isMuted()) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = "triangle", vol = 0.18) {
  const a = audio();
  if (!a) return;
  const t0 = a.currentTime + start;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(a.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

export const sfx = {
  tap: () => tone(660, 0, 0.08, "sine", 0.08),
  correct: () => {
    tone(660, 0, 0.14);
    tone(990, 0.1, 0.22);
  },
  wrong: () => {
    tone(220, 0, 0.18, "square", 0.08);
    tone(165, 0.14, 0.28, "square", 0.08);
  },
  reveal: (level: number) => {
    const notes = [523, 659, 784, 1047, 1319];
    for (let i = 0; i <= level + 1; i++) tone(notes[i], i * 0.07, 0.2, "sine", 0.12);
  },
  tick: () => tone(1200, 0, 0.04, "square", 0.04),
  end: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.35, "triangle", 0.14)),
  /** Somebody walks into the lobby. */
  join: () => {
    tone(784, 0, 0.12, "sine", 0.1);
    tone(1175, 0.08, 0.2, "sine", 0.1);
  },
  /** A character jumps. */
  boing: () => {
    tone(330, 0, 0.09, "sine", 0.07);
    tone(495, 0.05, 0.12, "sine", 0.06);
  },
  /** A reaction pops up. */
  pop: () => tone(880 + Math.random() * 300, 0, 0.07, "sine", 0.06),
};
