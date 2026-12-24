// Тесты «сочности» мини-игр (src/core/juice.js, бэклог 72): частицы пыли,
// вспышка кадра, дрожь. Без браузера: node:test, канвас — заглушка,
// Math.random подменяется на время теста. Код не трогается — тест
// фиксирует то, что есть. Запуск — `npm test`.

import { test } from 'node:test';
import assert from 'node:assert/strict';

const { createParticles, createFlash, applyShake } = await import('../src/core/juice.js');

const PALETTE = new Set(['#111111', '#000000', '#FFFFFF', '#B8B8B8', '#4A4A4A', '#808080', '#EBA331', '#B07A1C']);

function recorder() {
  const log = [];
  const ctx = {
    fillStyle: '', globalAlpha: 1,
    fillRect(...a) { log.push({ op: 'rect', a, color: this.fillStyle, alpha: this.globalAlpha }); },
    translate(...a) { log.push({ op: 'translate', a }); },
  };
  return { ctx, log };
}

// Подменить Math.random последовательностью (по кругу) на время fn.
function withRandom(seq, fn) {
  const real = Math.random;
  let i = 0;
  Math.random = () => seq[i++ % seq.length];
  try { return fn(); } finally { Math.random = real; }
}

test('juice: burst — n частиц из точки, разлёт в стороны и вверх, размер 2 или 4', () => {
  const p = createParticles();
  // на частицу 4 вызова: vx, vy, life, size
  withRandom([0, 1, 0, 0.2, 1, 0.5, 1, 0.9], () => p.burst(100, 50, 2));
  assert.equal(p.list.length, 2);
  const [a, b] = p.list;
  assert.deepEqual(a, { x: 100, y: 50, vx: -35, vy: -40, t: 0, life: 0.35, s: 2 });
  assert.deepEqual(b, { x: 100, y: 50, vx: 35, vy: -20, t: 0, life: 0.35 + 0.2, s: 4 });
});

test('juice: burst — свои разлёт, подъём и жизнь из опций', () => {
  const p = createParticles();
  withRandom([1, 1, 1, 0], () => p.burst(0, 0, 1, { spreadX: 10, liftY: 8, life: 1, lifeJitter: 0.5 }));
  assert.deepEqual(p.list[0], { x: 0, y: 0, vx: 5, vy: -8, t: 0, life: 1.5, s: 2 });
});

test('juice: burst — разлёт по случайным числам всегда в пределах и размер всегда чётный', () => {
  const p = createParticles();
  p.burst(0, 0, 500);
  for (const d of p.list) {
    assert.ok(Math.abs(d.vx) <= 35 && d.vy <= 0 && d.vy >= -40);
    assert.ok(d.life >= 0.35 && d.life < 0.55);
    assert.ok(d.s === 2 || d.s === 4);
  }
});

test('juice: update — движение по скорости, гравитация 220 или своя, смерть по жизни', () => {
  const p = createParticles();
  p.push({ x: 0, y: 0, vx: 10, vy: -20, t: 0, life: 1, s: 2 });
  p.push({ x: 0, y: 0, vx: 0, vy: 0, t: 0, life: 1, s: 2, g: 0 });
  p.update(0.5);
  assert.deepEqual([p.list[0].x, p.list[0].y, p.list[0].vy], [5, -10, -20 + 110]);
  assert.deepEqual([p.list[1].y, p.list[1].vy], [0, 0]);
  p.update(0.25);
  assert.equal(p.list[0].y, -10 + 90 * 0.25);
  p.update(0.25); // t = 1 = life — обе умирают
  assert.equal(p.list.length, 0);
});

test('juice: update — умирает ровно та, чья жизнь кончилась, остальные живут', () => {
  const p = createParticles();
  p.push({ x: 0, y: 0, vx: 0, vy: 0, t: 0, life: 0.2, s: 2, id: 'a' });
  p.push({ x: 0, y: 0, vx: 0, vy: 0, t: 0, life: 1, s: 2, id: 'b' });
  p.push({ x: 0, y: 0, vx: 0, vy: 0, t: 0, life: 0.1, s: 2, id: 'c' });
  p.update(0.25);
  assert.deepEqual(p.list.map((d) => d.id), ['b']);
});

test('juice: clear — список пуст, тот же массив', () => {
  const p = createParticles();
  const ref = p.list;
  p.burst(0, 0, 5);
  p.clear();
  assert.equal(p.list, ref);
  assert.equal(ref.length, 0);
});

test('juice: draw — светлый тон в первой половине жизни, тёмный во второй, на сетке 2 px', () => {
  const p = createParticles();
  p.push({ x: 13, y: 21, vx: 0, vy: 0, t: 0.1, life: 1, s: 4 });
  p.push({ x: 13, y: 21, vx: 0, vy: 0, t: 0.6, life: 1, s: 2 });
  const { ctx, log } = recorder();
  p.draw(ctx, 2, 3);
  assert.deepEqual(log[0], { op: 'rect', a: [Math.round(11 / 2) * 2, Math.round(14 / 2) * 2, 4, 4], color: '#808080', alpha: 1 });
  assert.deepEqual(log[1], { op: 'rect', a: [Math.round(11 / 2) * 2, Math.round(16 / 2) * 2, 2, 2], color: '#4A4A4A', alpha: 1 });
  // низ частицы — на её y: квадратик поднимается на свой размер
  for (const c of log) {
    assert.equal(c.a[0] % 2, 0);
    assert.equal(c.a[1] % 2, 0);
    assert.ok(PALETTE.has(c.color));
  }
});

test('juice: draw — частицы burst на любом месте камеры ложатся на чётные пиксели', () => {
  const p = createParticles();
  p.burst(101.3, 57.7, 50);
  for (let i = 0; i < 5; i++) {
    p.update(0.037);
    const { ctx, log } = recorder();
    p.draw(ctx, 17.4, -3.9);
    for (const c of log) {
      assert.equal(Math.abs(c.a[0]) % 2, 0);
      assert.equal(Math.abs(c.a[1]) % 2, 0);
    }
  }
});

test('juice: вспышка — нет до trigger, полная сразу, гаснет линейно за duration', () => {
  const f = createFlash(0.5);
  let r = recorder();
  f.draw(r.ctx, 390, 844);
  assert.equal(r.log.length, 0);
  f.trigger();
  r = recorder();
  f.draw(r.ctx, 390, 844);
  assert.deepEqual(r.log[0], { op: 'rect', a: [0, 0, 390, 844], color: '#000000', alpha: 1 });
  f.update(0.125);
  r = recorder();
  f.draw(r.ctx, 390, 844);
  assert.equal(r.log[0].alpha, 0.75);
  assert.equal(r.ctx.globalAlpha, 1, 'альфа возвращена');
  f.update(1);
  r = recorder();
  f.draw(r.ctx, 390, 844);
  assert.equal(r.log.length, 0);
});

test('juice: вспышка — свой цвет, повторный trigger заново, reset гасит сразу', () => {
  const f = createFlash(1, '#111111');
  f.trigger();
  f.update(0.75);
  f.trigger();
  let r = recorder();
  f.draw(r.ctx, 10, 10);
  assert.deepEqual([r.log[0].color, r.log[0].alpha], ['#111111', 1]);
  f.reset();
  r = recorder();
  f.draw(r.ctx, 10, 10);
  assert.equal(r.log.length, 0);
});

test('juice: дрожь — 0 не двигает кадр, иначе целые пиксели в пределах amount', () => {
  let r = recorder();
  applyShake(r.ctx, 0);
  assert.equal(r.log.length, 0);
  r = recorder();
  withRandom([0, 1], () => applyShake(r.ctx, 6));
  assert.deepEqual(r.log[0], { op: 'translate', a: [-6, 6] });
  for (let i = 0; i < 200; i++) {
    r = recorder();
    applyShake(r.ctx, 3);
    for (const v of r.log[0].a) assert.ok(Number.isInteger(v) && Math.abs(v) <= 3);
  }
});
