/**
 * Sound effects — tiny WebAudio synthesised beeps (no audio files to ship,
 * near-zero weight). Sound is OFF by default and only plays after the player
 * turns it on. Nothing ever autoplays.
 */

import { getPrefs, setPrefs } from "./storage.js";

let ctx = null;
let enabled = getPrefs().sound === true;

function audioCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

function tone({ freq = 440, dur = 0.12, type = "sine", when = 0, gain = 0.16, slideTo = null }) {
  if (!enabled) return;
  const ac = audioCtx();
  if (!ac) return;
  const t0 = ac.currentTime + when;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

export function isSoundEnabled() { return enabled; }

export function setSoundEnabled(on) {
  enabled = !!on;
  setPrefs({ sound: enabled });
  if (enabled) audioCtx(); // unlock on user gesture
  return enabled;
}

export const sfx = {
  click() { tone({ freq: 620, dur: 0.05, type: "triangle", gain: 0.08 }); },
  type() { tone({ freq: 900, dur: 0.03, type: "square", gain: 0.03 }); },
  correct() {
    tone({ freq: 523, dur: 0.12, type: "triangle" });
    tone({ freq: 659, dur: 0.12, type: "triangle", when: 0.09 });
    tone({ freq: 784, dur: 0.2, type: "triangle", when: 0.18 });
  },
  wrong() { tone({ freq: 220, dur: 0.22, type: "sawtooth", gain: 0.1, slideTo: 130 }); },
  reveal() { tone({ freq: 740, dur: 0.07, type: "sine", gain: 0.1 }); },
  newQuestion() {
    tone({ freq: 440, dur: 0.07, type: "triangle", gain: 0.1 });
    tone({ freq: 587, dur: 0.1, type: "triangle", when: 0.07, gain: 0.1 });
  },
  gameOver() {
    tone({ freq: 392, dur: 0.18, type: "triangle", gain: 0.12 });
    tone({ freq: 330, dur: 0.18, type: "triangle", when: 0.16, gain: 0.12 });
    tone({ freq: 262, dur: 0.35, type: "triangle", when: 0.32, gain: 0.12 });
  },
  achievement() {
    [523, 659, 784, 1047].forEach((f, i) => tone({ freq: f, dur: 0.14, type: "sine", when: i * 0.1, gain: 0.12 }));
  },
  hint() { tone({ freq: 880, dur: 0.08, type: "sine", gain: 0.08 }); }
};
