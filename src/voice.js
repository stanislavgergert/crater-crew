// Shouted lines for Palm Heat, spoken by the browser's own speech voices. All lines are original.
const LINES = {
  start: ['The fuck you doing in my hood, homie?', 'You know where you at?', 'Wrong street, fool!', 'Oh, you lost? Let me show you the way out.'],
  taunt: ['Get the fuck off my block!', 'You shoot like my grandma, homie!', 'Yeah, keep running!', 'That all you got, fool?', 'Watch the paint, asshole!'],
  death: ['Damn! Somebody call him a tow truck!', 'Sit your ass down!', 'Nice car. Was a nice car.', 'Told you, homie. My street!'],
  pickup: ['Oh shit, look what I found!', 'Christmas came early, baby!', 'Now we\'re talking!'],
  biker: ['Go get him, crazy boy!', 'My cousin\'s coming to say hi, homie!', 'He\'s got no brakes and no fucks to give!'],
  nitro: ['Eat my dust, bitch!', 'Hold on to your ass!', 'Try to keep up, homie!'],
  police: ['Hello, police? Yeah, that\'s him right there!', 'Oh shit, here come the cops!'],
  cuff: ['Hands where I can see them!', 'Stop resisting!', 'You have the right to shut the fuck up!'],
  helicopter: ['Chopper\'s up! Better run, fool!', 'Smile for the helicopter, homie!'],
  win: ['This is my hood! Go the fuck home!', 'Tell your friends who runs this street!'],
};
const URGENT = ['win', 'death', 'biker', 'nitro', 'police', 'cuff', 'helicopter'];
const PAUSE = 3500; // ms of quiet before a line that is not urgent
const TAUNT_CHANCE = 0.05; // per shot

const synth = globalThis.speechSynthesis;
synth?.getVoices(); // browsers load the list on the first call
let lastLine = -PAUSE;

function lineFor(e) {
  if (e.type === 'phase') return { play: 'start', matchover: 'win' }[e.phase];
  if (e.type === 'strike') return e.power;
  if (e.type === 'fire') return Math.random() < TAUNT_CHANCE ? 'taunt' : undefined;
  return ['death', 'pickup', 'cuff'].includes(e.type) ? e.type : undefined;
}

// Names of the male American voices in Edge, Windows and macOS, deep voices first. Browsers do not tell the gender.
const MEN = ['Christopher', 'Eric', 'Roger', 'Guy', 'Brian', 'Andrew', 'Steffan', 'David', 'Mark', 'Aaron', 'Alex', 'Tom', 'Fred'];

// Only American voices: men first, then the most natural kind. Any other voice would read these lines with a foreign accent.
export function americanVoices(all) {
  const us = all.filter((v) => /^en[-_]US/i.test(v.lang));
  const men = MEN.flatMap((name) => us.filter((v) => new RegExp(`\\b${name}`).test(v.name))), pool = men.length ? men : us;
  const best = [/natural/i, /google/i].map((kind) => pool.filter((v) => kind.test(v.name))).find((list) => list.length);
  return best ?? pool;
}

export function speak(events) {
  if (!synth) return;
  const spoken = events.map((e) => ({ e, key: lineFor(e) })).filter(({ key }) => key);
  const { e, key } = spoken.find((s) => URGENT.includes(s.key)) ?? spoken[0] ?? {};
  if (!key) return;
  const voices = americanVoices(synth.getVoices());
  if (!voices.length) return; // silence beats a German accent
  if (URGENT.includes(key)) synth.cancel();
  else if (synth.speaking || performance.now() - lastLine < PAUSE) return;
  lastLine = performance.now();

  const options = LINES[key];
  const line = new SpeechSynthesisUtterance(options[Math.floor(Math.random() * options.length)]);
  // The two players sound different. A death is commented by the one who is still alive.
  const second = (e.kind === 'p2') !== (key === 'death');
  line.voice = voices[Number(second) % voices.length];
  line.lang = 'en-US';
  line.pitch = second ? 1 : 0.85;
  line.rate = 1.1;
  synth.speak(line);
}

export const hush = () => synth?.cancel();
