// Plays the recorded lines of Palm Heat. The texts are in lines.js and lines-nsfw.js, the recordings in voice/.
import { LINES } from './lines.js';
import { LINES as NSFW_LINES } from './lines-nsfw.js';

const URGENT = ['win', 'death', 'biker', 'nitro', 'police', 'cuff', 'helicopter'];
const PAUSE = 3500; // ms of quiet before a line that is not urgent
const TAUNT_CHANCE = 0.05; // per shot
const VOLUME = 0.85;

// The file is named after its text, so a changed line can never play the old words.
export const fileFor = (line) => `${line.toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.wav`;

const sets = {}; // normal and nsfw, each loaded when it is first needed
let current = null;
let lastLine = -PAUSE;

function load(ctx, lines) {
  const clip = (line) => {
    const loaded = {}; // stays empty when the line is not recorded yet
    fetch(new URL(`../voice/${fileFor(line)}`, import.meta.url))
      .then((answer) => answer.arrayBuffer())
      .then((data) => ctx.decodeAudioData(data))
      .then((buffer) => { loaded.buffer = buffer; }, () => {});
    return loaded;
  };
  return Object.fromEntries(Object.entries(lines).map(([key, list]) => [key, list.map(clip)]));
}

function lineFor(e) {
  if (e.type === 'phase') return { play: 'start', matchover: 'win' }[e.phase];
  if (e.type === 'strike') return e.power;
  if (e.type === 'fire') return Math.random() < TAUNT_CHANCE ? 'taunt' : undefined;
  return ['death', 'pickup', 'cuff'].includes(e.type) ? e.type : undefined;
}

// Through the AudioContext, because iPhones refuse an <audio> element that no tap started.
export function speak(ctx, events, nsfw) {
  const clips = sets[nsfw] ??= load(ctx, nsfw ? NSFW_LINES : LINES); // on the first frame of a Palm Heat game, so that they are ready in time
  const keys = events.map(lineFor).filter((key) => clips[key]?.length);
  const key = keys.find((k) => URGENT.includes(k)) ?? keys[0];
  if (!key) return;
  if (!URGENT.includes(key) && (current || performance.now() - lastLine < PAUSE)) return;
  hush();
  lastLine = performance.now();
  const { buffer } = clips[key][Math.floor(Math.random() * clips[key].length)];
  if (!buffer) return;
  const source = current = new AudioBufferSourceNode(ctx, { buffer });
  source.onended = () => { if (current === source) current = null; };
  source.connect(new GainNode(ctx, { gain: VOLUME })).connect(ctx.destination);
  source.start();
}

export function hush() {
  current?.stop();
  current = null;
}
