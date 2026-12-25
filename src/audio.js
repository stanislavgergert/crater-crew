// Synthesized sounds. Silent until unlock() runs inside a user gesture.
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
}

export function playEvents(events = []) {
  // While suspended, sounds would pile up and all play at once on resume.
  if (ctx?.state !== 'running' || muted) return;
  const played = {};
  for (const e of events) {
    played[e.type] = (played[e.type] ?? 0) + 1;
    if (played[e.type] <= MAX_SAME) SOUNDS[e.type]?.(e);
  }
}

const SOUNDS = {
  fire() { tone('triangle', 420, 90, 0.13, 0.5); noise(0.09, 2600, 500, 0.45); },
  bounce() { tone('sine', 1500, 2100, 0.09, 0.22); tone('sine', 2250, 2900, 0.07, 0.1, 0.02); },
  pop() { noise(0.08, 1800, 700, 0.3); tone('sine', 300, 140, 0.07, 0.2); },
  boom() { noise(0.7, 900, 60, 1); tone('sine', 130, 32, 0.6, 0.9); },
  break() { noise(0.16, 3200, 900, 0.4); tone('square', 210, 80, 0.12, 0.13); noise(0.12, 1900, 500, 0.3, 0.08); },
  death() { noise(0.45, 1500, 90, 0.75); tone('sawtooth', 260, 45, 0.4, 0.3); },
  mine() { tone('sine', 520, 520, 0.05, 0.25); tone('sine', 390, 390, 0.07, 0.25, 0.08); },
  phase(e) {
    const { notes, gap } = JINGLES[e.phase] ?? { notes: [] };
    notes.forEach((freq, i) => tone('triangle', freq, freq, gap * 1.6, 0.35, i * gap));
  },
};

// Neutral motifs: the same event reaches the winner and the loser.
const JINGLES = {
  intro: { notes: [196, 294, 262, 392], gap: 0.15 },
  play: { notes: [784], gap: 0.12 },
  roundover: { notes: [440, 415, 330, 370], gap: 0.13 },
  matchover: { notes: [330, 415, 494, 440, 554, 494, 659], gap: 0.16 },
};

function envelope(start, duration, volume) {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  gain.connect(master);
  return gain;
}

function tone(type, from, to, duration, volume, delay = 0) {
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, start);
  osc.frequency.exponentialRampToValueAtTime(to, start + duration);
  osc.connect(envelope(start, duration, volume));
  osc.start(start);
  osc.stop(start + duration);
}

function noise(duration, from, to, volume, delay = 0) {
  const start = ctx.currentTime + delay;
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(from, start);
  filter.frequency.exponentialRampToValueAtTime(to, start + duration);
  source.connect(filter).connect(envelope(start, duration, volume));
  source.start(start, Math.random() * 0.25, duration);
}
