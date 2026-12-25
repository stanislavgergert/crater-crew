import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/levels.js';

const SWAP = { 1: '2', 2: '1' };

function find(map, c) {
  const y = map.findIndex((row) => row.includes(c));
  return { x: map[y].indexOf(c), y };
}

function canReach(map, from, to, seen = new Set()) {
  const key = `${from.x},${from.y}`;
  const c = map[from.y]?.[from.x];
  if (!c || '#ox'.includes(c) || seen.has(key)) return false;
  seen.add(key);
  if (from.x === to.x && from.y === to.y) return true;
  return [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .some(([dx, dy]) => canReach(map, { x: from.x + dx, y: from.y + dy }, to, seen));
}

// True when any straight ray from one spawn centre reaches the other tank's body.
function clearLine(map, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  return [-0.4, -0.2, 0, 0.2, 0.4].some((off) => {
    const ex = dx - (dy / len) * off, ey = dy + (dx / len) * off;
    for (let t = 0; t <= 1; t += 0.001) {
      if ('#x'.includes(map[Math.floor(a.y + 0.5 + ey * t)][Math.floor(a.x + 0.5 + ex * t)])) return false;
    }
    return true;
  });
}

test('there are 8 arenas with different names', () => {
  assert.equal(LEVELS.length, 8);
  assert.equal(new Set(LEVELS.map((l) => l.name)).size, 8);
});

for (const { name, map } of LEVELS) {
  test(`arena ${name}`, () => {
    assert.equal(map.length, 15);
    for (const row of map) assert.match(row, /^[.#xo12]{22}$/);
    assert.equal(map.join('').replace(/[^12]/g, '').length, 2);

    const rotated = [...map.join('')].reverse().map((c) => SWAP[c] ?? c).join('');
    assert.equal(rotated, map.join(''), 'not symmetric');

    const one = find(map, '1'), two = find(map, '2');
    assert.ok(Math.hypot(one.x - two.x, one.y - two.y) >= 10, 'spawns are too close');
    assert.ok(!clearLine(map, one, two), 'clear line between the spawns');
    assert.ok(canReach(map, one, two), 'players cannot reach each other');
  });
}
