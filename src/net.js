// Two browsers, one PeerJS data channel. Everything that arrives is untrusted and is checked here.
// Handshake: the host sends { version }, the guest sends { pick }, then snapshots and inputs flow.
import { CARS, WEAPONS, cleanPick } from './loadout.js';
import { POWERS } from './sim.js';

const VERSION = 6; // raise it whenever the messages change
const PREFIX = 'crater-crew-duel-';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I, L, O, 0, 1
const CODE_LENGTH = 6;
const CONNECT_TIMEOUT = 15000;
const PICK_TIMEOUT = 5000;
const SILENCE_TIMEOUT = 5000;
const RECONNECT_AFTER = 1000;
const MAX_BACKLOG = 64 * 1024; // bytes; a slow line gets fewer snapshots, not older ones

const NO_PEERJS = 'The online part did not load. Check your connection or ad blocker, then reload the page.';
const NO_SERVER = 'Could not reach the room server. Check your connection or ad blocker, then try again.';
const NO_BROWSER = 'This browser does not support online play.';
const NO_ROOM = 'There is no room with that code. Check the code, or ask your friend to host again.';
const BLOCKED = 'Found the server, but could not connect to your friend. One of your networks may block direct connections. Try another network, such as a phone hotspot.';
const FULL = 'That room already has two players.';
const OLD_VERSION = 'You and your friend have different versions of the game. Both of you, reload the page, then try again.';

export const cleanCode = (text) => text.toUpperCase().replace(/[^A-Z0-9]/g, '');

const newCode = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(CODE_LENGTH)), (n) => ALPHABET[n % ALPHABET.length]).join('');

const isObject = (o) => typeof o === 'object' && o !== null;
const finite = (o, keys) => isObject(o) && keys.every((k) => Number.isFinite(o[k]));
const listOf = (list, test) => Array.isArray(list) && list.length <= 500 && list.every(test);
const isKey = (table, key) => typeof key === 'string' && Object.hasOwn(table, key);

// Unknown names become the default pick; anything that is not a pick message gives null.
export function parsePick(d) {
  if (typeof d?.pick?.car !== 'string' || typeof d.pick.weapon !== 'string') return null;
  return cleanPick(d.pick);
}

export function parseInput(d) {
  if (!finite(d, ['mx', 'my', 'aim', 'tx', 'ty'])) return null;
  if (['fire', 'mine', 'use'].some((key) => typeof d[key] !== 'boolean')) return null;
  const unit = (n) => Math.max(-1, Math.min(1, n));
  return { mx: unit(d.mx), my: unit(d.my), aim: d.aim, tx: d.tx, ty: d.ty, fire: d.fire, mine: d.mine, use: d.use };
}

export function parseSnapshot(d) {
  const hood = d?.mode === 'hood';
  const hasPick = (t) => (hood ? isKey(CARS, t.car) && isKey(WEAPONS, t.weapon) : t.car === null && t.weapon === null);
  const isRadius = (r) => Number.isFinite(r) && r > 0 && r < 10;
  const ok = finite(d, ['tick', 'phaseT', 'round'])
    && (hood || d.mode === 'moon')
    && ['intro', 'play', 'roundover', 'matchover'].includes(d.phase)
    && typeof d.arenaName === 'string'
    && typeof d.nsfw === 'boolean'
    && [0, 1, -1, null].includes(d.winner)
    && listOf(d.scores, Number.isFinite) && d.scores.length === 2
    && listOf(d.grid, (row) => typeof row === 'string' && /^[.#xo]{22}$/.test(row)) && d.grid.length === 15
    && listOf(d.tanks, (t) => finite(t, ['x', 'y', 'body', 'aim', 'stun', 'boost']) && typeof t.alive === 'boolean' && hasPick(t)
      && (t.power === null || isKey(POWERS, t.power)))
    && d.tanks.length === 2 && d.tanks[0].kind === 'p1' && d.tanks[1].kind === 'p2'
    && listOf(d.shells, (s) => finite(s, ['x', 'y', 'vx', 'vy']))
    && listOf(d.mines, (m) => finite(m, ['x', 'y', 'vx', 'vy', 'fuse']))
    && listOf(d.drops, (p) => finite(p, ['x', 'y']) && isKey(POWERS, p.power))
    && listOf(d.impacts, (i) => finite(i, ['x', 'y', 'fuse']) && isRadius(i.radius) && isKey(POWERS, i.power))
    && listOf(d.chasers, (c) => finite(c, ['x', 'y', 'body']) && ['biker', 'police'].includes(c.power))
    && listOf(d.events, (e) => finite(e, ['x', 'y']) && typeof e.type === 'string'
      && (e.weapon == null || isKey(WEAPONS, e.weapon)) && (e.power == null || isKey(POWERS, e.power))
      && (e.radius == null || isRadius(e.radius)) && (e.type !== 'strike' || Number.isFinite(e.angle)));
  return ok ? d : null;
}

// Shared by both sides: one timeout, one watchdog, and at most one final callback.
function createSession(onError) {
  const s = { peer: null, closed: false };
  let timer, watchdog;
  s.close = () => {
    s.closed = true;
    clearTimeout(timer);
    clearInterval(watchdog);
    s.peer?.destroy();
  };
  s.end = (callback) => {
    if (s.closed) return;
    s.close();
    callback();
  };
  s.fail = (message) => s.end(() => onError(message));
  s.startTimeout = (message) => { timer = setTimeout(() => s.fail(message), CONNECT_TIMEOUT); };
  s.stopTimeout = () => clearTimeout(timer);
  s.watch = (conn, parse, onData, onLeave) => {
    let seen = performance.now();
    conn.on('data', (data) => {
      const value = parse(data);
      if (!value || s.closed) return;
      seen = performance.now();
      onData(value);
    });
    conn.on('close', () => s.end(onLeave));
    watchdog = setInterval(() => {
      if (performance.now() - seen > SILENCE_TIMEOUT) s.end(onLeave);
    }, 1000);
  };
  return s;
}

// onNotice(message) reports a visitor who could not join; the room stays open.
export function host({ onCode, onJoin, onPick, onInput, onLeave, onNotice, onError }) {
  const s = createSession(onError);
  let guest = null;
  let retries = 5;
  let opened = false;

  function welcome(conn) {
    const outdated = conn.metadata?.version !== VERSION;
    conn.send(guest ? { full: true } : { version: VERSION });
    if (guest || outdated) {
      setTimeout(() => conn.close(), 1000); // leaves time for the message to arrive
      if (!guest) onNotice(OLD_VERSION);
      return;
    }
    guest = conn;
    let started = false;
    const timer = setTimeout(() => conn.close(), PICK_TIMEOUT);
    conn.on('close', () => { if (!started) guest = null; });
    conn.on('data', (data) => {
      const pick = parsePick(data);
      if (!pick || s.closed || !conn.open) return;
      if (started) return onPick(pick);
      started = true;
      clearTimeout(timer);
      s.watch(conn, parseInput, onInput, onLeave);
      onJoin(pick);
    });
  }

  function open() {
    const code = newCode();
    const peer = s.peer = new Peer(PREFIX + code);
    peer.on('open', () => {
      if (s.closed || guest) return;
      opened = true;
      s.stopTimeout();
      onCode(code);
    });
    peer.on('connection', (conn) => conn.on('open', () => {
      if (!s.closed) welcome(conn);
    }));
    // A phone cuts the line to the room server while its owner is in another app, sending the link.
    peer.on('disconnected', () => {
      if (!opened || guest || s.closed) return;
      onNotice('Lost the room server. Reconnecting…');
      setTimeout(() => { if (!guest && !s.closed) peer.reconnect(); }, RECONNECT_AFTER);
    });
    peer.on('error', ({ type }) => {
      if (opened) return; // one visitor failed to connect, or 'disconnected' handles it
      if (type === 'unavailable-id' && retries-- > 0) {
        peer.destroy();
        open();
      } else if (type === 'browser-incompatible') {
        s.fail(NO_BROWSER);
      } else s.fail(NO_SERVER);
    });
  }

  if (window.Peer) {
    s.startTimeout(NO_SERVER);
    open();
  } else s.fail(NO_PEERJS);

  return {
    close: s.close,
    // Returns false when nothing was sent, so the caller can keep the events for the next snapshot.
    send(snapshot) {
      if (s.closed || !guest?.open || guest.dataChannel.bufferedAmount > MAX_BACKLOG) return false;
      guest.send(snapshot);
      return true;
    },
  };
}

export function join(text, pick, { onOpen, onSnapshot, onLeave, onError }) {
  const s = createSession(onError);
  const code = cleanCode(text);
  let conn = null;

  if (code.length !== CODE_LENGTH) s.fail(`A room code has ${CODE_LENGTH} letters and digits.`);
  else if (!window.Peer) s.fail(NO_PEERJS);
  else {
    let reachedServer = false;
    const peer = s.peer = new Peer();
    s.startTimeout(BLOCKED);
    peer.on('open', () => {
      if (s.closed) return;
      reachedServer = true;
      conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json', metadata: { version: VERSION } });
      conn.on('error', () => { if (!conn.open) s.fail(BLOCKED); });
      conn.on('open', () => { if (!s.closed) conn.send({ pick }); });
      conn.once('data', (data) => {
        if (data?.full === true) return s.fail(FULL);
        if (data?.version !== VERSION) return s.fail(OLD_VERSION);
        if (s.closed) return;
        s.stopTimeout();
        s.watch(conn, parseSnapshot, onSnapshot, onLeave);
        onOpen();
      });
    });
    peer.on('error', ({ type }) => {
      if (conn?.open) return; // the direct link outlives the room server
      if (type === 'peer-unavailable') s.fail(NO_ROOM);
      else if (type === 'browser-incompatible') s.fail(NO_BROWSER);
      else s.fail(reachedServer ? BLOCKED : NO_SERVER);
    });
  }

  const send = (message) => { if (!s.closed && conn?.open) conn.send(message); };
  return { close: s.close, sendInput: send, sendPick: (newPick) => send({ pick: newPick }) };
}
