// Тесты экрана 2 «Веер» (src/screens/deck.js, бэклог 76) целиком: старая
// реплика экрана 1 гаснет за 0.5 с; заголовок и подпись ждут, пока первая
// карта сядет в веер; подпись — две строки золотом; пока карты падают,
// касания не работают; когда легли — карта под пальцем или курсором
// получает рамку выбора, hoverend её снимает; отпускание выбирает карту
// под пальцем, ставит в сессию только карту со своей мини-игрой и через
// 0.9 с полёта уводит на экран 3; волна-подсказка бежит по вееру, пока
// игрок его не тронул; exit снимает обработчики. Физика входа, геометрия
// веера и рубашка — в своих тестах (deck-cascade, deck-fan, deck-card-back).
// Без браузера: node:test, канвас — заглушка. Код экрана не трогается —
// тест фиксирует то, что есть. Запуск — `npm test`.
//
// Реестр мини-игр (minigames/index.js) собирается через import.meta.glob
// Vite — в node его нет; подменён хуком загрузчика, как в
// screen-prediction.test.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const stub = `export const MINIGAMES = {}; globalThis.__MINIGAMES = MINIGAMES;
export function isPlayable(card) { return Boolean(card && MINIGAMES[card.minigame]); }`;
const hooks = `export async function resolve(spec, ctx, next) {
  if (spec.endsWith('/minigames/index.js')) {
    return { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(stub)}), shortCircuit: true };
  }
  return next(spec, ctx);
}`;
register('data:text/javascript,' + encodeURIComponent(hooks));

// voidGradient и pixelReveal заводят буферы через document.
globalThis.document = {
  createElement() {
    const ctx = new Proxy({}, {
      get: (o, k) => (k in o ? o[k] : k === 'createImageData'
        ? (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) })
        : () => {}),
      set: (o, k, v) => { o[k] = v; return true; },
    });
    return { width: 0, height: 0, getContext: () => ctx };
  },
};

const { createDeckScreen } = await import('../src/screens/deck.js');
const { session } = await import('../src/core/session.js');
const { t: str } = await import('../src/data/strings.js');
const { layoutFan, cardCenterAt, CARD_COUNT } = await import('../src/screens/deck/fan.js');

// Как в игре сейчас: свои сцены у Шута, Башни и Императрицы.
Object.assign(globalThis.__MINIGAMES, { leap: {}, release: {}, bloom: {} });
const REGISTRY = { ...globalThis.__MINIGAMES };
function setRegistry(verbs) {
  for (const k of Object.keys(globalThis.__MINIGAMES)) delete globalThis.__MINIGAMES[k];
  for (const v of verbs) globalThis.__MINIGAMES[v] = REGISTRY[v] ?? {};
}

const DT = 1 / 64;
const FLY = 0.9; // повторено из deck.js: тест ловит, если сдвинут
const images = {
  futureTellerBody: { id: 'body', width: 430, height: 678 },
  futureTellerEyes: { id: 'eyes', width: 430, height: 678 },
  cardBack: { id: 'back' },
  cardSelectFrame: { id: 'frame' },
};

function recorder() {
  const log = [];
  const base = {
    fillStyle: '', font: '', letterSpacing: '0px', textAlign: 'start', globalAlpha: 1,
    measureText: (s) => ({ width: s.length * 10 }),
    fillText(s, x, y) { log.push({ op: 'text', s, x, y, color: this.fillStyle, alpha: this.globalAlpha }); },
    drawImage(img) { log.push({ op: 'image', id: img.id, alpha: this.globalAlpha }); },
    translate(x, y) { log.push({ op: 'tr', x, y }); },
    fillRect() {},
    createPattern: () => ({ pattern: true }),
  };
  const ctx = new Proxy(base, {
    get: (o, k) => (k in o ? o[k] : () => {}),
    set: (o, k, v) => { o[k] = v; return true; },
  });
  return { ctx, log };
}

function fakeInput() {
  const handlers = {};
  return {
    handlers,
    on(name, fn) {
      (handlers[name] ??= new Set()).add(fn);
      return () => handlers[name].delete(fn);
    },
    emit(name, e = {}) { for (const fn of handlers[name] ?? []) fn(e); },
    count() { return Object.values(handlers).reduce((n, s) => n + s.size, 0); },
  };
}

function makeScreen(w = 390, h = 844) {
  const input = fakeInput();
  const calls = [];
  const s = createDeckScreen({ input, images, goto: (to) => calls.push(to) });
  s.enter();
  // Каскад шагает внутри draw — поэтому каждый шаг рисуем кадр.
  const step = (n = 1) => {
    let last;
    for (let i = 0; i < n; i++) { s.update(DT); last = recorder(); s.draw(last.ctx, w, h); }
    return last.log;
  };
  // «Домашние» центры карт — та же раскладка, что у экрана.
  const fan = [];
  const pivot = layoutFan(fan, w, h);
  const home = fan.map((c) => cardCenterAt(pivot, c.angle, c.radius));
  return { s, input, calls, step, home, w, h };
}

const frames = (log) => log.filter((e) => e.op === 'image' && e.id === 'frame').length;
const texts = (log) => log.filter((e) => e.op === 'text');
const SETTLE = 6 * 64; // 6 с — все 20 карт успевают сесть с запасом
// Наибольший сдвиг карты от её домашнего центра в кадре: translate идёт по
// одному на карту, по индексу, последними в кадре (оракул их не зовёт).
function offHome(log, home) {
  const cards = log.filter((e) => e.op === 'tr').slice(-CARD_COUNT);
  return Math.max(...cards.map((p, i) => Math.hypot(p.x - Math.round(home[i].x), p.y - Math.round(home[i].y))));
}

test('deck: старая реплика экрана 1 видна белым и гаснет за 0.5 с; до посадки первой карты другого текста нет', () => {
  const { step } = makeScreen();
  const old = str('question.about');
  const first = step(1);
  const t1 = texts(first);
  assert.ok(t1.length > 0);
  assert.ok(t1.every((e) => old.includes(e.s) && e.color === '#FFFFFF'), 'только старая реплика');
  assert.ok(t1[0].alpha > 0.9);
  const later = step(32); // 33/64 ≈ 0.52 с
  assert.equal(texts(later).length, 0, 'реплика погасла, заголовка ещё нет');
});

test('deck: когда карты сели — заголовок словами белым и две строки подписи золотом', () => {
  const { step } = makeScreen();
  const log = step(SETTLE);
  const title = str('deck.title');
  const white = texts(log).filter((e) => e.color === '#FFFFFF').map((e) => e.s).join(' ');
  assert.equal(white, title);
  const gold = texts(log).filter((e) => e.color === '#EBA331').map((e) => e.s);
  assert.deepEqual(gold, [str('deck.hint.1'), str('deck.hint.2')]);
});

test('deck: пока карты падают, касание не выбирает и не подсвечивает', () => {
  const { step, input, calls, home } = makeScreen();
  session.cardId = null;
  step(40);
  input.emit('pressstart', home[10]);
  input.emit('pressend', home[10]);
  input.emit('hover', home[10]);
  assert.equal(frames(step(1)), 0);
  step(2 * 64);
  assert.equal(session.cardId, null);
  assert.deepEqual(calls, []);
  // касание во время падения не считается «тронул веер» — волна потом идёт
  step(SETTLE);
  let peak = 0;
  for (let i = 0; i < 6 * 64; i++) peak = Math.max(peak, offHome(step(1), home));
  assert.ok(peak > 10 && peak <= 25, `волна после посадки есть, карта не поднята пальцем, сдвиг ${peak}`);
});

test('deck: карта под курсором получает рамку выбора, hoverend её снимает', () => {
  const { step, input, home } = makeScreen(1440, 860);
  step(SETTLE);
  input.emit('hover', home[15]);
  assert.equal(frames(step(1)), 1);
  input.emit('hoverend');
  assert.equal(frames(step(1)), 0);
});

test('deck: отпускание выбирает карту под пальцем, только со своей мини-игрой; через 0.9 с — экран 3', () => {
  setRegistry(['release']); // играбельна одна Башня
  try {
    const { step, input, calls, home } = makeScreen();
    session.cardId = null;
    step(SETTLE);
    input.emit('pressstart', home[3]);
    input.emit('pressmove', home[4]);
    assert.equal(frames(step(1)), 1, 'подсвечена карта под пальцем');
    input.emit('pressend', home[4]);
    assert.equal(session.cardId, 'tower');
    // 57 шагов — 0.89 с, ещё летит; 58-й — 0.906 с, переход
    step(Math.floor(FLY * 64));
    assert.deepEqual(calls, []);
    step(1);
    assert.deepEqual(calls, ['draw']);
    // во время полёта новые касания не выбирают заново
    session.cardId = 'x';
    input.emit('pressstart', home[0]);
    input.emit('pressend', home[0]);
    assert.equal(session.cardId, 'x');
  } finally { setRegistry(['leap', 'release', 'bloom']); }
});

test('deck: в раздачу попадают только Шут, Башня и Императрица', () => {
  const seen = new Set();
  const orig = Math.random;
  try {
    for (let k = 0; k < 12; k++) {
      Math.random = () => (k + 0.5) / 12;
      const { step, input, home } = makeScreen();
      step(SETTLE);
      input.emit('pressstart', home[k]);
      input.emit('pressend', home[k]);
      seen.add(session.cardId);
    }
  } finally { Math.random = orig; }
  assert.deepEqual([...seen].sort(), ['empress', 'fool', 'tower']);
});

test('deck: в полёте выбранная карта рисуется последней, с рамкой; остальные гаснут за 0.4 с', () => {
  const { step, input, home } = makeScreen();
  step(SETTLE);
  input.emit('pressstart', home[12]);
  input.emit('pressend', home[12]);
  const early = step(1);
  const imgs = early.filter((e) => e.op === 'image');
  assert.equal(imgs.at(-1).id, 'frame');
  assert.equal(imgs.filter((e) => e.id === 'back').length, CARD_COUNT);
  const backs = (log) => log.filter((e) => e.op === 'image' && e.id === 'back');
  assert.ok(backs(early).slice(0, -1).every((e) => e.alpha > 0.9), 'в начале полёта остальные видны');
  const late = step(26); // 27/64 ≈ 0.42 с
  const b = backs(late);
  assert.ok(b.slice(0, -1).every((e) => e.alpha === 0), 'к 0.4 с остальные погасли');
  assert.equal(b.at(-1).alpha, 1, 'выбранная — в полную силу');
  assert.equal(frames(late), 1);
});

test('deck: волна-подсказка поднимает карты, пока веер не трогали; после касания карты стоят дома', () => {
  const { step, input, home } = makeScreen();
  step(SETTLE);
  const maxOff = (log) => offHome(log, home);
  let peak = 0;
  for (let i = 0; i < 4 * 64; i++) peak = Math.max(peak, maxOff(step(1)));
  assert.ok(peak > 10 && peak <= 25, `волна поднимает до 24 px, вышло ${peak}`);
  // касание посреди волны гасит её сразу, а не после прохода
  for (let i = 0; i < 8 * 64 && maxOff(step(1)) < 15; i++);
  input.emit('hover', home[0]);
  input.emit('hoverend');
  assert.ok(maxOff(step(1)) <= 1, 'волна оборвалась на касании');
  input.emit('hover', home[0]);
  input.emit('hoverend');
  step(64);
  let after = 0;
  for (let i = 0; i < 8 * 64; i++) after = Math.max(after, maxOff(step(1)));
  assert.ok(after <= 1, `после касания волны нет, сдвиг ${after}`);
});

test('deck: exit снимает все обработчики ввода, повторный enter ставит их заново', () => {
  const { s, input } = makeScreen();
  const n = input.count();
  assert.equal(n, 5);
  s.exit();
  assert.equal(input.count(), 0);
  s.enter();
  assert.equal(input.count(), n);
});
