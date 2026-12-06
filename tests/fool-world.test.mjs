// Тесты кадра обычной сцены Шута: src/minigames/fool/leap/world.js.
// Проверяется то, что решает сам кадр, а не модули, которые он зовёт:
// морось — только в ходьбе, полёте и на последнем краю (правка 2026-09-10:
// «всю дорогу до финального прыжка»), позади плит (правка 2026-10-24);
// призрачный край получает последнюю плиту и рисуется после плит; чернота
// пропасти — только при настоящем провале в полёте вниз, глубже 0,6 ×
// RESPAWN_DROP, растёт от 8% до 58% высоты кадра (правка 2026-08-30);
// пыль поверх черноты, Шут поверх пыли, пёс поверх Шута (правка 2026-08-27),
// подсказки после пса, вспышка респавна — самым последним.
// Без браузера: canvas — заглушка, которая пишет вызовы по порядку;
// картинки — пустые объекты нужного размера. Запуск — `npm test`.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawWorld } from '../src/minigames/fool/leap/world.js';
import { drawDrizzle } from '../src/minigames/fool/weather.js';
import { buildPlatforms } from '../src/minigames/fool/platforms.js';
import { createDog, placeDog } from '../src/minigames/fool/actors.js';
import { createParticles } from '../src/core/juice.js';
import { RESPAWN_DROP } from '../src/minigames/fool/leap/tuning.js';

function fakeCtx(log) {
  const base = {
    font: '', letterSpacing: '', textAlign: 'left', textBaseline: 'alphabetic',
    fillStyle: '#000000', globalAlpha: 1, imageSmoothingEnabled: false,
    measureText(s) { return { width: s.length * 6 }; },
    fillText(text) { log.push({ op: 'text', text }); },
    fillRect(x, y, w, h) {
      log.push({ op: 'rect', x, y, w, h, fill: String(this.fillStyle).toUpperCase() });
    },
    drawImage(img) { log.push({ op: 'img', id: img?.id }); },
  };
  return new Proxy(base, {
    get(o, k) { return k in o ? o[k] : () => {}; },
    set(o, k, v) { o[k] = v; return true; },
  });
}

// Любая картинка — объект 16×16 со своим именем; кадры — массивом из 4.
const images = new Proxy({}, {
  get(_, k) {
    if (typeof k !== 'string') return undefined;
    if (k === 'foolBackdropBottom') return '#161616';
    const img = { id: k, width: 16, height: 16 };
    return k.endsWith('Frames') ? [img, img, img, img] : img;
  },
});

const W = 390;
const H = 844;

function scene(over = {}) {
  const log = [];
  const platforms = buildPlatforms(0);
  const player = { x: platforms[0].x + 40, y: platforms[0].y, vx: 0, vy: 0, face: 1, sqx: 1, sqy: 1, pose: 'idle' };
  const dog = createDog();
  placeDog(dog, player);
  const dust = createParticles();
  const origDustDraw = dust.draw;
  dust.draw = (...a) => { log.push({ op: 'dust' }); return origDustDraw.apply(dust, a); };
  const ghostCalls = [];
  const ghost = { draw(ctx, last) { ghostCalls.push(last); log.push({ op: 'ghost' }); } };
  const respawnFlash = { draw() { log.push({ op: 'flash' }); } };
  const args = {
    images, platforms, idx: 0, state: 'walk', stateT: 1, t: 1.3, camX: 0, camY: -400,
    player, dog, dust, ghost, lean: 0, deepestY: player.y, movedEver: true,
    swipeHintUntil: 0, respawnFlash, ...over,
  };
  if (over.player) Object.assign(player, over.player), (args.player = player);
  drawWorld(fakeCtx(log), W, H, args);
  return { log, ghostCalls, platforms, player };
}

const drizzleCells = (t, camX) => {
  const log = [];
  drawDrizzle(fakeCtx(log), W, H, t, camX);
  return log;
};
const isDrizzle = (e) => e.op === 'rect' && e.fill === '#4A4A4A' && e.w === 2 && e.h === 2;
const plateImg = (e) => e.op === 'img' && /plate|road/i.test(e.id ?? '');
const voidRect = (e) => e.op === 'rect' && e.fill === '#000000' && e.x === 0 && e.w === W && e.y + e.h === H;

test('морось — в ходьбе, полёте, на последнем краю и в замахе; в остальных состояниях нет', () => {
  const expect = drizzleCells(1.3, 0);
  assert.ok(expect.length > 0);
  for (const state of ['walk', 'air', 'wait_leap', 'charge']) {
    const { log } = scene({ state, player: { vy: -10 } });
    assert.deepEqual(log.filter(isDrizzle), expect, state);
  }
  for (const state of ['brace', 'fall', 'arrive']) {
    const { log } = scene({ state });
    assert.equal(log.filter(isDrizzle).length, 0, state);
  }
});

test('морось позади плит: все штрихи раньше первой плиты', () => {
  const { log } = scene();
  const lastDrop = log.findLastIndex(isDrizzle);
  const firstPlate = log.findIndex(plateImg);
  assert.ok(firstPlate >= 0, 'плиты нарисованы картинками');
  assert.ok(lastDrop < firstPlate);
});

test('призрачный край получает последнюю плиту и рисуется после всех плит', () => {
  const { log, ghostCalls, platforms } = scene();
  assert.equal(ghostCalls.length, 1);
  assert.equal(ghostCalls[0], platforms[platforms.length - 1]);
  assert.ok(log.findIndex((e) => e.op === 'ghost') > log.findLastIndex(plateImg));
});

test('чернота пропасти: нет на земле, в полёте вверх и при неглубоком падении', () => {
  const y0 = buildPlatforms(0)[0].y;
  const deep = y0 + RESPAWN_DROP;
  assert.equal(scene({ state: 'walk', deepestY: deep }).log.filter(voidRect).length, 0, 'ходьба');
  assert.equal(scene({ state: 'air', deepestY: deep, player: { vy: -50 } }).log.filter(voidRect).length, 0, 'вверх');
  const edge = y0 + RESPAWN_DROP * 0.6;
  assert.equal(scene({ state: 'air', deepestY: edge, player: { vy: 50 } }).log.filter(voidRect).length, 0, 'ровно на пороге');
});

test('чернота пропасти растёт от 8% до 58% высоты кадра', () => {
  const y0 = buildPlatforms(0)[0].y;
  const voidStart = RESPAWN_DROP * 0.6;
  const at = (fell) => scene({ state: 'air', deepestY: y0 + fell, player: { vy: 50 } }).log.filter(voidRect);
  const justPast = at(voidStart + 1);
  assert.equal(justPast.length, 1);
  const k1 = 1 / (RESPAWN_DROP - voidStart);
  assert.equal(justPast[0].h, Math.round(H * (0.08 + k1 * 0.5)), 'сразу за порогом — около 8%');
  const mid = at((voidStart + RESPAWN_DROP) / 2)[0];
  assert.equal(mid.h, Math.round(H * (0.08 + 0.5 * 0.5)));
  const full = at(RESPAWN_DROP)[0];
  assert.equal(full.h, Math.round(H * 0.58));
  // дальше не растёт
  assert.equal(at(RESPAWN_DROP * 3)[0].h, full.h);
  // считается от плиты, на которой стоял (idx), а не от первой
  const ps = buildPlatforms(0);
  const r = scene({ state: 'air', idx: 3, deepestY: ps[3].y + RESPAWN_DROP, player: { vy: 50 } });
  assert.equal(r.log.filter(voidRect)[0].h, full.h);
});

test('порядок слоёв: чернота → пыль → Шут → пёс → подсказки → вспышка последней', () => {
  const y0 = buildPlatforms(0)[0].y;
  const { log } = scene({
    state: 'air', deepestY: y0 + RESPAWN_DROP, movedEver: true, swipeHintUntil: 99,
    player: { vy: 50 },
  });
  const iVoid = log.findIndex(voidRect);
  const iDust = log.findIndex((e) => e.op === 'dust');
  const iFool = log.findIndex((e) => e.op === 'img' && e.id === 'foolFall');
  const iDog = log.findIndex((e) => e.op === 'img' && /^dog/.test(e.id));
  const iText = log.findIndex((e) => e.op === 'text');
  const iFlash = log.findIndex((e) => e.op === 'flash');
  assert.ok(iVoid >= 0 && iDust >= 0 && iFool >= 0 && iDog >= 0 && iText >= 0 && iFlash >= 0,
    JSON.stringify({ iVoid, iDust, iFool, iDog, iText, iFlash }));
  assert.ok(iVoid < iDust, 'пыль поверх черноты');
  assert.ok(iDust < iFool, 'Шут поверх пыли');
  assert.ok(iFool < iDog, 'пёс поверх Шута');
  assert.ok(iDog < iText, 'подсказки поверх пса');
  assert.equal(iFlash, log.length - 1, 'вспышка — последней');
});

test('в полёте Шут рисуется позой подъёма или падения, на земле — кадром дыхания', () => {
  const ids = (r) => r.log.filter((e) => e.op === 'img' && /^fool/.test(e.id)).map((e) => e.id);
  assert.ok(ids(scene({ state: 'air', player: { vy: -10 } })).includes('foolRise'));
  assert.ok(ids(scene({ state: 'air', player: { vy: 10 } })).includes('foolFall'));
  assert.ok(ids(scene({ state: 'walk' })).includes('foolIdleFrames'));
});
