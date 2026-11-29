// Тесты экрана 4 «Раскрытие» (src/screens/reveal.js, бэклог 70): реплика
// оракула про пришедшую карту (`card.arrival`) слово за словом; карта
// 224×384 по центру на целых пикселях; портрет своей карты проступает
// пикселями за 1.6 с; номер белым, имя золотом; ›KEEP GOING под картой
// появляется только после проявления и паузы 0.3 с, мигает, под курсором
// горит ровно; тап по нему ведёт в мини-игру карты, а карта без своей
// сцены — сразу к предсказанию. Без браузера: node:test, канвас —
// заглушка. Код экрана не трогается — тест фиксирует то, что есть.
// Запуск — `npm test`.
//
// Реестр мини-игр (minigames/index.js) собирается через import.meta.glob
// Vite — в node его нет. Поэтому реестр подменяется хуком загрузчика:
// играбельны те глаголы, у которых есть папка src/minigames/<карта>/ с
// index.js, как и в настоящем реестре.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const withScene = readdirSync(join(root, 'src/minigames'), { withFileTypes: true })
  .filter((e) => e.isDirectory() && existsSync(join(root, 'src/minigames', e.name, 'index.js')))
  .map((e) => e.name);

const stub = `export function isPlayable(card) {
  return Boolean(card) && (globalThis.__playable ?? []).includes(card.minigame);
}`;
const hooks = `export async function resolve(spec, ctx, next) {
  if (spec.endsWith('/minigames/index.js')) {
    return { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(stub)}), shortCircuit: true };
  }
  return next(spec, ctx);
}`;
register('data:text/javascript,' + encodeURIComponent(hooks));

// Заглушка document ДО импорта: pixelReveal заводит буферы через него.
globalThis.document = {
  createElement() {
    const ctx = new Proxy({ id: 'buf' }, {
      get: (o, k) => (k in o ? o[k] : k === 'createImageData'
        ? (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
        : () => {}),
      set: (o, k, v) => { o[k] = v; return true; },
    });
    return { id: 'buf', width: 0, height: 0, getContext: () => ctx };
  },
};

const { createRevealScreen } = await import('../src/screens/reveal.js');
const { session } = await import('../src/core/session.js');
const { CARDS, cardArt } = await import('../src/data/cards.js');
const { t: str } = await import('../src/data/strings.js');
const { uiScale } = await import('../src/core/text.js');
const { revealDuration, WORD_INTERVAL } = await import('../src/core/textReveal.js');
const { textButtonZone } = await import('../src/core/textButton.js');
const { CARD_W, CARD_H } = await import('../src/core/cardRender.js');

// Глаголы карт со своей сценой — по папкам, как в настоящем реестре.
globalThis.__playable = withScene.map((id) => CARDS[id]?.minigame).filter(Boolean);

const DT = 1 / 64; // точный в двоичной записи шаг — без накопления ошибки
const ART = { width: 160, height: 200 };
const images = { cardFront: { id: 'front' } };
for (const id of Object.keys(CARDS)) images[cardArt(id).key] = { id: cardArt(id).key, ...ART };

// Повторено из reveal.js: тест ловит, если тайминги сдвинут.
const REVEAL = 1.6;
const DELAY = 0.3;
const words = (s) => s.split(' ').length;
const readyAt = (id) => Math.max(REVEAL, revealDuration(words(CARDS[id].arrival))) + DELAY;

// Заглушка канваса: журнал вызовов с цветом и альфой; measureText — 10 px
// на знак; всё прочее — пустышки.
function recorder() {
  const log = [];
  const base = {
    fillStyle: '', font: '', letterSpacing: '0px', textAlign: 'start', textBaseline: 'alphabetic', globalAlpha: 1,
    measureText: (s) => ({ width: s.length * 10 }),
    fillText(s, x, y) { log.push({ op: 'text', s, x, y, color: this.fillStyle, alpha: this.globalAlpha, align: this.textAlign }); },
    drawImage(img, ...a) { log.push({ op: 'image', id: img.id, a }); },
    fillRect(...a) { log.push({ op: 'rect', a, color: this.fillStyle }); },
  };
  const ctx = new Proxy(base, {
    get: (o, k) => (k in o ? o[k] : () => {}),
    set: (o, k, v) => { o[k] = v; return true; },
  });
  return { ctx, log };
}

function makeInput() {
  const handlers = {};
  return {
    on(name, fn) {
      (handlers[name] ??= []).push(fn);
      return () => { handlers[name] = handlers[name].filter((f) => f !== fn); };
    },
    fire(name, e = {}) { (handlers[name] ?? []).forEach((f) => f(e)); },
    count: () => Object.values(handlers).reduce((s, a) => s + a.length, 0),
  };
}

function makeScreen(cardId = 'fool') {
  session.cardId = cardId;
  const input = makeInput();
  const calls = [];
  const s = createRevealScreen({ input, images, goto: (to) => calls.push(to) });
  s.enter();
  return { s, input, calls };
}

// Прокрутить до момента t, рисуя каждый кадр, как в игре.
function runTo(s, t, w = 390, h = 844) {
  const steps = Math.ceil(t / DT - 1e-9);
  for (let i = 0; i < steps; i++) { s.update(DT); s.draw(recorder().ctx, w, h); }
}

function frame(s, w = 390, h = 844) {
  const { ctx, log } = recorder();
  s.draw(ctx, w, h);
  return log;
}

const boxOf = (w, h) => ({ x: Math.round((w - CARD_W) / 2), y: Math.round((h - CARD_H) / 2) });
const label = () => `›${str('reveal.continue')}`;
const cta = (log) => log.find((c) => c.op === 'text' && c.s === label());
function ctaZone(w, h) {
  const scale = uiScale(w);
  const { y } = boxOf(w, h);
  const width = label().length * 10;
  return textButtonZone(Math.round(w / 2 - width / 2), y + CARD_H + Math.round(64 * scale), width, Math.round(30 * scale));
}
const centerOf = (z) => ({ x: (z.x0 + z.x1) / 2, y: (z.y0 + z.y1) / 2 });

test('reveal: фон — воздух #111111 во весь экран, первым', () => {
  const { s } = makeScreen();
  const log = frame(s, 1440, 860);
  assert.deepEqual(log[0], { op: 'rect', a: [0, 0, 1440, 860], color: '#111111' });
});

test('reveal: реплика — card.arrival своей карты, слово за словом, белым от 53·scale на 70·scale', () => {
  for (const id of ['fool', 'tower', 'magician']) {
    for (const w of [390, 1440]) {
      const { s } = makeScreen(id);
      const scale = uiScale(w);
      const arrival = CARDS[id].arrival.split(' ');
      const titleOf = (log) => log.filter((c) => c.op === 'text' && arrival.includes(c.s) && c.color === '#FFFFFF');
      const first = titleOf(frame(s, w));
      assert.equal(first.length, 1, 'на входе — одно слово');
      assert.equal(first[0].x, Math.round(53 * scale));
      assert.equal(first[0].y, Math.round(70 * scale));
      assert.equal(first[0].align, 'left');
      runTo(s, WORD_INTERVAL, w);
      assert.equal(titleOf(frame(s, w)).length, 2, 'через паузу между словами — два');
      runTo(s, revealDuration(arrival.length), w);
      assert.equal(titleOf(frame(s, w)).map((c) => c.s).join(' '), CARDS[id].arrival);
    }
  }
});

test('reveal: карта 224×384 по центру экрана на целых пикселях, подложка #1C1C1C, потом рамка', () => {
  for (const [w, h] of [[390, 844], [1440, 860], [391, 845]]) {
    const { s } = makeScreen();
    const log = frame(s, w, h);
    const { x, y } = boxOf(w, h);
    const i = log.findIndex((c) => c.op === 'image' && c.id === 'front');
    assert.deepEqual(log[i], { op: 'image', id: 'front', a: [x, y, CARD_W, CARD_H] });
    assert.deepEqual(log[i - 1], { op: 'rect', a: [x, y, CARD_W, CARD_H], color: '#1C1C1C' });
  }
});

test('reveal: портрет своей карты — на входе нет, проступает через буфер, к 1.6 с целиком в натуральном размере', () => {
  for (const id of ['fool', 'tower', 'empress']) {
    const { s } = makeScreen(id);
    const { x, y } = boxOf(390, 844);
    const artX = Math.round(x + (CARD_W - ART.width) / 2);
    const artY = y + 96;
    const key = cardArt(id).key;
    assert.ok(!frame(s).some((c) => c.op === 'image' && (c.id === key || c.id === 'buf')), 'на входе портрета нет');
    runTo(s, 0.8);
    const mid = frame(s).filter((c) => c.op === 'image' && c.id === 'buf');
    assert.deepEqual(mid.map((c) => c.a), [[artX, artY]], 'посреди проявления — буфер на месте портрета');
    runTo(s, 0.8);
    const done = frame(s).filter((c) => c.op === 'image' && c.id === key);
    assert.deepEqual(done.map((c) => c.a), [[artX, artY, ART.width, ART.height]]);
  }
});

test('reveal: неизвестная карта в сессии — показывается Шут', () => {
  const { s } = makeScreen('nope');
  runTo(s, REVEAL);
  const log = frame(s);
  assert.ok(log.some((c) => c.op === 'image' && c.id === cardArt('fool').key));
  assert.ok(log.some((c) => c.op === 'text' && c.s === CARDS.fool.name));
});

test('reveal: номер карты белым по центру верхней бирки, имя золотом по центру нижней', () => {
  const { s } = makeScreen('tower');
  const { x, y } = boxOf(390, 844);
  const log = frame(s);
  const num = log.find((c) => c.op === 'text' && c.s === CARDS.tower.numeral);
  const name = log.find((c) => c.op === 'text' && c.s === CARDS.tower.name);
  assert.deepEqual([num.x, num.y, num.color, num.align], [x + CARD_W / 2, y + 32, '#FFFFFF', 'center']);
  assert.deepEqual([name.x, name.y, name.color, name.align], [x + CARD_W / 2, y + 340, '#EBA331', 'center']);
});

test('reveal: ›KEEP GOING появляется только после проявления и паузы 0.3 с', () => {
  const { s } = makeScreen();
  const t0 = readyAt('fool');
  runTo(s, t0 - DT);
  assert.equal(cta(frame(s)), undefined, 'за шаг до срока кнопки нет');
  runTo(s, DT);
  assert.ok(cta(frame(s)), 'в срок — есть');
});

test('reveal: ›KEEP GOING — золотом, по центру, на 64·scale ниже карты', () => {
  for (const [w, h] of [[390, 844], [1440, 860]]) {
    const { s } = makeScreen();
    runTo(s, readyAt('fool'), w, h);
    const c = cta(frame(s, w, h));
    const { y } = boxOf(w, h);
    assert.equal(c.color, '#EBA331');
    assert.equal(c.align, 'left');
    assert.equal(c.x, Math.round(w / 2 - (label().length * 10) / 2));
    assert.equal(c.y, y + CARD_H + Math.round(64 * uiScale(w)));
  }
});

test('reveal: ›KEEP GOING мигает (1 и 0.35), под курсором горит ровно, hoverend и pressend гасят', () => {
  const { s, input } = makeScreen();
  runTo(s, readyAt('fool'));
  const p = centerOf(ctaZone(390, 844));
  const seen = new Set();
  for (let i = 0; i < 80; i++) { s.update(DT); seen.add(cta(frame(s)).alpha); }
  assert.deepEqual([...seen].sort(), [0.35, 1]);
  input.fire('hover', p);
  for (let i = 0; i < 80; i++) { s.update(DT); assert.equal(cta(frame(s)).alpha, 1); }
  for (const off of ['hoverend', 'pressend']) {
    input.fire('hover', p);
    input.fire(off);
    const after = new Set();
    for (let i = 0; i < 80; i++) { s.update(DT); after.add(cta(frame(s)).alpha); }
    assert.ok(after.has(0.35), `после ${off} снова мигает`);
  }
});

test('reveal: наведение до появления кнопки не включает ровное горение', () => {
  const { s, input } = makeScreen();
  runTo(s, readyAt('fool') - DT);
  input.fire('hover', centerOf(ctaZone(390, 844)));
  runTo(s, DT);
  const seen = new Set();
  for (let i = 0; i < 80; i++) { s.update(DT); seen.add(cta(frame(s)).alpha); }
  assert.ok(seen.has(0.35));
});

test('reveal: тап раньше срока и мимо кнопки никуда не ведёт', () => {
  const { s, input, calls } = makeScreen();
  const p = centerOf(ctaZone(390, 844));
  runTo(s, readyAt('fool') - DT);
  input.fire('tap', p);
  assert.deepEqual(calls, []);
  runTo(s, DT);
  const z = ctaZone(390, 844);
  input.fire('tap', { x: z.x1 + 1, y: p.y });
  input.fire('tap', { x: p.x, y: z.y0 - 1 });
  assert.deepEqual(calls, []);
});

test('reveal: тап по кнопке — в мини-игру карты, если у неё есть сцена, иначе к предсказанию', () => {
  for (const id of Object.keys(CARDS)) {
    const { s, input, calls } = makeScreen(id);
    runTo(s, readyAt(id));
    input.fire('tap', centerOf(ctaZone(390, 844)));
    const expected = withScene.includes(id) ? CARDS[id].minigame : 'prediction';
    assert.deepEqual(calls, [expected], id);
  }
  // и по краю зоны (не меньше 44 px высотой) — тоже
  const { s, input, calls } = makeScreen('fool');
  runTo(s, readyAt('fool'));
  const z = ctaZone(390, 844);
  assert.ok(z.y1 - z.y0 >= 44);
  input.fire('tap', { x: z.x0, y: z.y1 });
  assert.deepEqual(calls, ['leap']);
});

test('reveal: Маг и Колесо пока без своей сцены — пропускают экран 5', () => {
  assert.ok(!withScene.includes('magician'));
  assert.ok(!withScene.includes('wheel'));
});

test('reveal: exit снимает все обработчики, повторный enter начинает сначала', () => {
  const { s, input, calls } = makeScreen();
  assert.equal(input.count(), 4);
  runTo(s, readyAt('fool'));
  s.exit();
  assert.equal(input.count(), 0);
  input.fire('tap', centerOf(ctaZone(390, 844)));
  assert.deepEqual(calls, []);
  s.enter();
  assert.equal(cta(frame(s)), undefined, 'после enter кнопка снова ждёт');
});
