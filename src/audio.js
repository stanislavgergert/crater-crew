// Synthesized sounds. Silent until unlock() runs inside a user gesture.
import { hush, speak } from './voice.js';

const VOLUME = 0.3;
const MAX_SAME = 2; // identical sounds per call; more only adds loudness

let ctx = null;
let master = null;
let noiseBuffer = null;
let muted = false;

export function unlock() {
  const Ctor = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!Ctor) return;
  if (!ctx) {
    try {
      ctx = new Ctor();
    } catch {
      return; // no audio device: the game stays silent
    }
    master = ctx.createGain();
    master.gain.value = muted ? 0 : VOLUME;
    master.connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  ctx.resume().catch(() => {});
}

export function setMuted(value) {
  muted = value;
  if (master) master.gain.value = muted ? 0 : VOLUME;
  if (muted) hush();
}

export function playEvents(events = [], mode = 'moon', nsfw = false) {
  // While suspended, sounds would pile up and all play at once on resume.
  if (ctx?.state !== 'running' || muted) return;
  const sounds = mode === 'hood' ? HOOD_SOUNDS : SOUNDS;
  const played = {};
  for (const e of events) {
    const type = e.type === 'boom' && e.radius < 1 ? 'cannon' : e.type;
    played[type] = (played[type] ?? 0) + 1;
    if (played[type] <= MAX_SAME) sounds[type]?.(e);
  }
  if (mode === 'hood') speak(ctx, events, nsfw);
}

const SOUNDS = {
  fire() { tone('triangle', 420, 90, 0.13, 0.5); noise(0.09, 2600, 500, 0.45); },
  bounce() { tone('sine', 1500, 2100, 0.09, 0.22); tone('sine', 2250, 2900, 0.07, 0.1, 0.02); },
  pop() { noise(0.08, 1800, 700, 0.3); tone('sine', 300, 140, 0.07, 0.2); },
  boom() { noise(0.7, 900, 60, 1); tone('sine', 130, 32, 0.6, 0.9); },
  break() { noise(0.16, 3200, 900, 0.4); tone('square', 210, 80, 0.12, 0.13); noise(0.12, 1900, 500, 0.3, 0.08); },
  death() { noise(0.45, 1500, 90, 0.75); tone('sawtooth', 260, 45, 0.4, 0.3); },
  mine() { tone('sine', 520, 520, 0.05, 0.25); tone('sine', 390, 390, 0.07, 0.25, 0.08); },
  cannon() { noise(0.16, 2600, 160, 0.55); tone('square', 150, 45, 0.1, 0.25); },
  drop() { noise(0.4, 500, 1400, 0.3, 0, 0.2); tone('sine', 180, 70, 0.18, 0.5, 0.35); },
  pickup() { [660, 880, 1320].forEach((freq, i) => tone('triangle', freq, freq, 0.12, 0.3, i * 0.07)); },
  strike(e) { STRIKES[e.power]?.(); },
  emp() { tone('sawtooth', 2400, 50, 0.6, 0.4); tone('square', 90, 45, 0.9, 0.25); noise(0.4, 8000, 400, 0.4); },
  phase(e) { if (e.phase === 'matchover') nuke(); else jingle(e); },
};

function jingle(e) {
  const { notes, gap } = JINGLES[e.phase] ?? { notes: [] };
  notes.forEach((freq, i) => tone('triangle', freq, freq, gap * 1.6, 0.35, i * gap));
}

function nuke() {
  noise(0.25, 9000, 2000, 1);
  noise(5, 1100, 45, 1, 0.1, 0.25);
  tone('sine', 70, 24, 4.5, 1, 0.1);
}

// Heard during the warning, so the ears know what is coming.
const STRIKES = {
  airstrike() { noise(1.3, 700, 5200, 0.7, 0, 0.95); tone('sawtooth', 130, 330, 1.2, 0.12, 0, 0.9); noise(1, 3800, 200, 0.4, 1.2); },
  gunship() { tone('sawtooth', 74, 68, 2.6, 0.3, 0, 0.8); tone('sawtooth', 79, 72, 2.6, 0.25, 0, 0.8); },
  artillery() { noise(0.25, 700, 90, 0.5); tone('sine', 2600, 480, 1.1, 0.3, 0.1, 0.5); },
  emp() { tone('sine', 160, 1900, 0.8, 0.3, 0, 0.6); },
  biker() { for (let i = 0; i < 3; i++) tone('sawtooth', 70 + i * 25, 190 + i * 45, 0.45, 0.35, i * 0.42, 0.05); noise(1.3, 500, 1500, 0.3, 0, 0.3); },
  nitro() { noise(1.6, 1200, 6500, 0.6, 0, 0.12); tone('sawtooth', 90, 420, 1.3, 0.3, 0, 0.1); },
  police() { for (let i = 0; i < 6; i++) tone('triangle', i % 2 ? 1250 : 620, i % 2 ? 620 : 1250, 0.5, 0.28, i * 0.45, 0.04); },
  helicopter() { for (let i = 0; i < 38; i++) noise(0.07, 420, 90, 0.75, i * 0.085, 0.015); },
};

const GUNSHOTS = {
  pistol() { noise(0.09, 5200, 700, 0.65); tone('triangle', 330, 75, 0.09, 0.45); },
  smg() { noise(0.05, 6800, 1600, 0.45); tone('square', 380, 150, 0.04, 0.12); },
  rifle() { noise(0.15, 4600, 320, 0.85); tone('sawtooth', 190, 45, 0.14, 0.35); noise(0.32, 1100, 180, 0.2, 0.05); },
};

const HOOD_SOUNDS = {
  ...SOUNDS,
  fire(e) { (GUNSHOTS[e.weapon] ?? GUNSHOTS.pistol)(); },
  bounce() { noise(0.03, 7500, 3000, 0.25); tone('sine', 2700, 950, 0.17, 0.15); },
  pop() { noise(0.05, 3400, 800, 0.25); },
  phase: jingle,
  cuff() { [0, 0.09, 0.22, 0.31].forEach((at) => { noise(0.03, 9000, 5000, 0.5, at); tone('square', 3100, 2300, 0.03, 0.12, at); }); },
  mine() { tone('square', 1900, 1900, 0.02, 0.15); noise(0.18, 700, 2600, 0.55, 0.04); }, // pin, then the throw
  boom() { noise(0.1, 6500, 1400, 0.5); noise(0.9, 1400, 50, 1); tone('sine', 95, 28, 0.7, 0.9); noise(0.3, 2800, 600, 0.14, 0.28); },
  death() { // crunch, bent metal, falling glass
    noise(0.5, 2600, 90, 0.8);
    tone('square', 310, 170, 0.22, 0.14);
    tone('square', 437, 226, 0.18, 0.1, 0.05);
    [3100, 2650, 3500].forEach((freq, i) => tone('sine', freq, freq * 0.9, 0.07, 0.07, 0.16 + i * 0.06));
  },
};

// Neutral motifs: the same event reaches the winner and the loser.
const JINGLES = {
  intro: { notes: [196, 294, 262, 392], gap: 0.15 },
  play: { notes: [784], gap: 0.12 },
  roundover: { notes: [440, 415, 330, 370], gap: 0.13 },
  matchover: { notes: [330, 415, 494, 440, 554, 494, 659], gap: 0.16 },
};

// A long attack makes a sound that comes closer.
function envelope(start, duration, volume, attack) {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  gain.connect(master);
  return gain;
}

function tone(type, from, to, duration, volume, delay = 0, attack = 0.006) {
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, start);
  osc.frequency.exponentialRampToValueAtTime(to, start + duration);
  osc.connect(envelope(start, duration, volume, attack));
  osc.start(start);
  osc.stop(start + duration);
}

function noise(duration, from, to, volume, delay = 0, attack = 0.006) {
  const start = ctx.currentTime + delay;
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer;
  source.loop = true; // the buffer is one second long
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(from, start);
  filter.frequency.exponentialRampToValueAtTime(to, start + duration);
  source.connect(filter).connect(envelope(start, duration, volume, attack));
  source.start(start, Math.random() * 0.25, duration);
}
