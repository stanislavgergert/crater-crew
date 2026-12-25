// Shouted lines, spoken by the browser's own speech voices. All lines are original.
const LINES = {
  moon: {
    start: ['Come on, let\'s go, let\'s go!', 'Move out! Move, move, move!', 'Eyes open. They are out there.', 'Engines hot. Let\'s finish this!'],
    taunt: ['Keep firing!', 'Stay on him!', 'Incoming! Keep moving!', 'Watch the ricochet!'],
    death: ['Target destroyed!', 'Good hit! Good hit!', 'Scratch one tank!', 'He\'s burning! Get clear!'],
    pickup: ['Support is on the line!', 'We\'ve got backup!', 'Supplies secured!'],
    airstrike: ['Jets inbound! Heads down!', 'Bring the rain!'],
    gunship: ['Gunship on station. Light them up!', 'Big bird overhead. Run!'],
    artillery: ['Fire mission! Danger close!', 'Shell in the air! Take cover!'],
    emp: ['Kill his engine!', 'Pulse away! He\'s a sitting duck!'],
    win: ['Oh no. Everybody get down!', 'That is the big one!'],
  },
  hood: {
    start: ['The fuck you doing in my hood, homie?', 'You know where you at?', 'Wrong street, fool!', 'Oh, you lost? Let me show you the way out.'],
    taunt: ['Get the fuck off my block!', 'You shoot like my grandma, homie!', 'Yeah, keep running!', 'That all you got, fool?', 'Watch the paint, asshole!'],
    death: ['Damn! Somebody call him a tow truck!', 'Sit your ass down!', 'Nice car. Was a nice car.', 'Told you, homie. My street!'],
    pickup: ['Oh shit, look what I found!', 'Christmas came early, baby!', 'Now we\'re talking!'],
    airstrike: ['I got friends in high places, bitch!', 'Look up, fool!'],
    gunship: ['Whole damn street\'s about to get it!', 'Better start driving, homie!'],
    artillery: ['Say goodbye to the neighbourhood!', 'Oh, this one\'s gonna hurt!'],
    emp: ['Car trouble, homie?', 'Lights out, fool!'],
    win: ['This is my hood! Go the fuck home!', 'Tell your friends who runs this street!'],
  },
};
const URGENT = ['win', 'death', 'airstrike', 'gunship', 'artillery', 'emp'];
const PAUSE = 3500; // ms of quiet before a line that is not urgent
const TAUNT_CHANCE = 0.05; // per shot

const synth = globalThis.speechSynthesis;
synth?.getVoices(); // browsers load the list on the first call
let lastLine = -PAUSE;

function lineFor(e) {
  if (e.type === 'phase') return { play: 'start', matchover: 'win' }[e.phase];
  if (e.type === 'strike') return e.power;
  if (e.type === 'fire') return Math.random() < TAUNT_CHANCE ? 'taunt' : undefined;
  return ['death', 'pickup'].includes(e.type) ? e.type : undefined;
}

// Only American voices, the most natural kind first. Any other voice would read these lines with a foreign accent.
export function americanVoices(all) {
  const us = all.filter((v) => /^en[-_]US/i.test(v.lang));
  const best = [/natural/i, /google/i].map((kind) => us.filter((v) => kind.test(v.name))).find((list) => list.length);
  return best ?? us;
}

export function speak(events, mode) {
  if (!synth) return;
  const spoken = events.map((e) => ({ e, key: lineFor(e) })).filter(({ key }) => key);
  const { e, key } = spoken.find((s) => URGENT.includes(s.key)) ?? spoken[0] ?? {};
  if (!key) return;
  const voices = americanVoices(synth.getVoices());
  if (!voices.length) return; // silence beats a German accent
  if (URGENT.includes(key)) synth.cancel();
  else if (synth.speaking || performance.now() - lastLine < PAUSE) return;
  lastLine = performance.now();

  const options = (LINES[mode] ?? LINES.moon)[key];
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
