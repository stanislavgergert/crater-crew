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

function load(lines) {
  const clip = (line) => Object.assign(new Audio(new URL(`../voice/${fileFor(line)}`, import.meta.url)), { preload: 'auto', volume: VOLUME });
  return Object.fromEntries(Object.entries(lines).map(([key, list]) => [key, list.map(clip)]));
}

function lineFor(e) {
  if (e.type === 'phase') return { play: 'start', matchover: 'win' }[e.phase];
  if (e.type === 'strike') return e.power;
  if (e.type === 'fire') return Math.random() < TAUNT_CHANCE ? 'taunt' : undefined;
  return ['death', 'pickup', 'cuff'].includes(e.type) ? e.type : undefined;
}

export function speak(events, nsfw) {
  const clips = sets[nsfw] ??= load(nsfw ? NSFW_LINES : LINES); // on the first frame of a Palm Heat game, so that they are ready in time
  const keys = events.map(lineFor).filter((key) => clips[key]?.length);
  const key = keys.find((k) => URGENT.includes(k)) ?? keys[0];
  if (!key) return;
  const speaking = current && !current.paused && !current.ended;
  if (!URGENT.includes(key) && (speaking || performance.now() - lastLine < PAUSE)) return;
  hush();
  lastLine = performance.now();
  current = clips[key][Math.floor(Math.random() * clips[key].length)];
  current.currentTime = 0;
  current.play().catch(() => {}); // not recorded yet, or cut off by the next line
}

export const hush = () => current?.pause();
