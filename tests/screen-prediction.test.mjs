// Тесты экрана 6 «Предсказание» (src/screens/prediction.js, бэклог 71):
// имя карты заголовком; текст банка `card.reading[category]` печатается по
// знаку раз в 22 мс, с паузой 0.6 с и пустой строкой между абзацами;
// курсор мигает, пока идёт печать; тап во время печати допечатывает всё
// разом; после печати — ›ONE MORE QUESTION золотом (тап по нему сбрасывает
// сессию и ведёт к вопросу) и притушенный ›SHARE, который ничего не делает;
// под текстом — сцена мини-игры карты, если у неё есть `createAfterscene`.
// Без браузера: node:test, канвас — заглушка. Код экрана не трогается —
// тест фиксирует то, что есть. Запуск — `npm test`.
//
// Реестр мини-игр (minigames/index.js) собирается через import.meta.glob
// Vite — в node его нет. Поэтому он подменён хуком загрузчика: пустой
// объект MINIGAMES, который тест наполняет поддельными паспортами.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const stub = `export const MINIGAMES = {}; globalThis.__MINIGAMES = MINIGAMES;`;
const hooks = `export async function resolve(spec, ctx, next) {
  if (spec.endsWith('/minigames/index.js')) {
    return { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(stub)}), shortCircuit: true };
  }
  return next(spec, ctx);
}`;
register('data:text/javascript,' + encodeURIComponent(hooks));

const { createPredictionScreen } = await import('../src/screens/prediction.js');
const { session } = await import('../src/core/session.js');
const { CARDS, CATEGORIES } = await import('../src/data/cards.js');
const { t: str } = await import('../src/data/strings.js');
const { uiScale } = await import('../src/core/text.js');
const { textButtonZone } = await import('../src/core/textButton.js');

// Повторено из prediction.js: тест ловит, если тайминги сдвинут.
const CHAR = 0.022;
const PAUSE = 0.6;
const BLINK = 0.5;
const DT = 1 / 64;

// Поддельные паспорта: у Шута и Башни есть сцена под предсказанием, у
// Императрицы — нет (как сейчас в игре), Маг и Колесо в реестр не входят.
const sceneLog = [];
function fakeAfterscene(verb) {
  return {
    enter: () => sceneLog.push(['enter', verb]),
    exit: () => sceneLog.push(['exit', verb]),
    draw: (ctx, w, h, t) => { ctx.__scene?.(verb, w, h, t); },
  };
}
let created = 0;
Object.assign(globalThis.__MINIGAMES, {
  fool: { verb: 'leap', createAfterscene: () => { created++; return fakeAfterscene('leap'); } },
  tower: { verb: 'release', createAfterscene: () => { created++; return fakeAfterscene('release'); } },
  empress: { verb: 'bloom' },
});

// Заглушка канваса: журнал вызовов с цветом и альфой; measureText — 10 px
// на знак; всё прочее — пустышки.
function recorder() {
  const log = [];
  const base = {
    fillStyle: '', font: '', letterSpacing: '0px', textAlign: 'start', globalAlpha: 1,
    measureText: (s) => ({ width: s.length * 10 }),
    fillText(s, x, y) { log.push({ op: 'text', s, x, y, color: this.fillStyle, alpha: this.globalAlpha, align: this.textAlign }); },
    fillRect(...a) { log.push({ op: 'rect', a, color: this.fillStyle, alpha: this.globalAlpha }); },
    __scene(verb, w, h, t) { log.push({ op: 'scene', verb, w, h, t }); },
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

function makeScreen(cardId = 'fool', category = 'work') {
  session.cardId = cardId;
  session.category = category;
  const input = makeInput();
  const calls = [];
  const s = createPredictionScreen({ input, images: {}, goto: (to) => calls.push(to) });
  s.enter();
  return { s, input, calls };
}

function frame(s, w = 390, h = 844) {
  const { ctx, log } = recorder();
  s.draw(ctx, w, h);
  return log;
}

// Абзацы так, как их должен разрезать экран.
const paras = (id, cat) => CARDS[id].reading[cat]
  .split(/\n[ \t]*\n/).map((p) => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
const total = (ps) => ps.reduce((n, p) => n + p.length, 0) * CHAR + (ps.length - 1) * PAUSE;

// Текст тела — все fillText, кроме заголовка и кнопок.
const bodyTexts = (log, id) => log.filter((c) => c.op === 'text' && c.s !== CARDS[id].name && !c.s.startsWith('›'));
const again = () => `›${str('prediction.again')}`;
const share = () => `›${str('prediction.share')}`;

test('prediction: фон #111111 во весь экран первым, имя карты заголовком белым слева', () => {
  for (const [w, h] of [[390, 844], [1440, 860]]) {
    const { s } = makeScreen('tower', 'love');
    const log = frame(s, w, h);
    const scale = uiScale(w);
    assert.deepEqual(log[0], { op: 'rect', a: [0, 0, w, h], color: '#111111', alpha: 1 });
    const title = log.find((c) => c.op === 'text' && c.s === CARDS.tower.name);
    assert.equal(title.x, Math.round(53 * scale));
    assert.equal(title.y, Math.round(90 * scale));
    assert.equal(title.color, '#FFFFFF');
    assert.equal(title.align, 'left');
  }
});

test('prediction: неизвестная карта — Шут; без категории — WORK', () => {
  const { s } = makeScreen('nope', null);
  s.update(100);
  const log = frame(s);
  assert.ok(log.some((c) => c.op === 'text' && c.s === CARDS.fool.name));
  const body = bodyTexts(log, 'fool').map((c) => c.s).join(' ');
  assert.equal(body, paras('fool', 'work').join(' '));
});

test('prediction: текст — ровно банк своей карты и категории, абзацы по пустой строке', () => {
  for (const id of Object.keys(CARDS)) {
    for (const cat of CATEGORIES) {
      const { s } = makeScreen(id, cat);
      s.update(1000);
      const body = bodyTexts(frame(s), id).map((c) => c.s).join(' ');
      assert.equal(body, paras(id, cat).join(' '), `${id}.${cat}`);
      // одиночные переводы строки внутри абзаца не дошли до экрана
      assert.ok(!/\n/.test(body), `${id}.${cat}`);
    }
  }
});

test('prediction: строки не шире поля — по 53·scale с каждой стороны', () => {
  for (const w of [390, 1440]) {
    const { s } = makeScreen('empress', 'mental');
    s.update(1000);
    const margin = Math.round(53 * uiScale(w));
    for (const c of bodyTexts(frame(s, w), 'empress')) {
      assert.equal(c.x, margin);
      assert.ok(c.s.length * 10 <= w - margin * 2 || !c.s.includes(' '), c.s);
    }
  }
});

test('prediction: печать по знаку раз в 22 мс, пауза 0.6 с на стыке абзацев', () => {
  const ps = paras('fool', 'love');
  assert.equal(ps.length, 2);
  const shown = (s) => bodyTexts(frame(s), 'fool').reduce((n, c) => n + c.s.length, 0);
  const { s } = makeScreen('fool', 'love');
  assert.equal(shown(s), 0);
  s.update(CHAR * 10 + 0.001);
  assert.equal(shown(s), 10);
  // конец первого абзаца — дальше пауза: второй абзац не начат
  const end1 = ps[0].length * CHAR;
  const { s: s2 } = makeScreen('fool', 'love');
  s2.update(end1 + PAUSE / 2);
  const log = bodyTexts(frame(s2), 'fool');
  assert.equal(log.map((c) => c.s).join(' '), ps[0]);
  // после паузы — пять знаков второго
  s2.update(PAUSE / 2 + CHAR * 5 + 0.001);
  const tail = bodyTexts(frame(s2), 'fool').map((c) => c.s).join(' ');
  assert.equal(tail, `${ps[0]} ${ps[1].slice(0, 5)}`);
});

test('prediction: пустая строка между абзацами, второй начинается через строку', () => {
  const { s } = makeScreen('tower', 'work');
  s.update(1000);
  const log = frame(s);
  const body = bodyTexts(log, 'tower');
  const lh = Math.round(29 * uiScale(390));
  const ps = paras('tower', 'work');
  // строки первого абзаца идут подряд, затем пропуск в одну строку
  let n1 = 0, acc = '';
  while (acc.length < ps[0].length) acc = acc ? `${acc} ${body[n1++].s}` : body[n1++].s;
  for (let i = 1; i < body.length; i++) {
    const gap = body[i].y - body[i - 1].y;
    assert.equal(gap, i === n1 ? 2 * lh : lh, `строка ${i}`);
  }
  // тело начинается на заголовок + его высота + 28·scale
  const scale = uiScale(390);
  assert.equal(body[0].y, Math.round(90 * scale) + Math.round(46 * scale) + Math.round(28 * scale));
});

test('prediction: курсор мигает раз в 0.5 с за последним знаком и пропадает после печати', () => {
  const { s } = makeScreen('fool', 'work');
  const cursor = (log) => log.filter((c) => c.op === 'rect').slice(1);
  const scale = uiScale(390);
  const lh = Math.round(29 * scale);
  s.update(0.1);
  let log = frame(s);
  const [c] = cursor(log);
  const last = bodyTexts(log, 'fool').at(-1);
  assert.deepEqual(c.a, [Math.round(last.x + last.s.length * 10) + 2, Math.round(last.y) - lh + 4, Math.round(2 * scale), lh - 6]);
  assert.equal(c.color, '#FFFFFF');
  // горит [0, 0.5), гаснет [0.5, 1), снова горит с 1.0
  for (const [at, on] of [[0.45, 1], [0.55, 0], [0.95, 0], [1.05, 1]]) {
    const { s: q } = makeScreen('fool', 'work');
    q.update(at);
    assert.equal(cursor(frame(q)).length, on, `t=${at}`);
  }
  s.update(1000);
  assert.equal(cursor(frame(s)).length, 0);
});

test('prediction: кнопки только после печати — ›ONE MORE QUESTION золотом, ›SHARE притушен', () => {
  const ps = paras('tower', 'mental');
  const { s } = makeScreen('tower', 'mental');
  const end = total(ps);
  s.update(end - 0.01);
  let log = frame(s);
  assert.ok(!log.some((c) => c.op === 'text' && c.s.startsWith('›')));
  s.update(0.02);
  log = frame(s);
  const scale = uiScale(390);
  const a = log.find((c) => c.op === 'text' && c.s === again());
  const b = log.find((c) => c.op === 'text' && c.s === share());
  assert.equal(a.color, '#EBA331');
  assert.equal(a.alpha, 1);
  assert.equal(a.x, Math.round(53 * scale));
  const lastBody = bodyTexts(log, 'tower').at(-1);
  const lh = Math.round(29 * scale);
  assert.equal(a.y, lastBody.y + lh + Math.round(28 * scale));
  assert.equal(b.color, '#EBA331');
  assert.equal(b.alpha, 0.55);
  assert.equal(b.y, a.y + Math.round(30 * scale) + Math.round(6 * scale));
  // альфа вернулась — следующий кадр не притушен
  assert.equal(log.indexOf(b), log.length - 1);
});

test('prediction: тап во время печати допечатывает всё разом и никуда не ведёт', () => {
  const { s, input, calls } = makeScreen('fool', 'mental');
  s.update(0.2);
  input.fire('tap', { x: 10, y: 10 });
  const log = frame(s);
  assert.equal(bodyTexts(log, 'fool').map((c) => c.s).join(' '), paras('fool', 'mental').join(' '));
  assert.ok(log.some((c) => c.op === 'text' && c.s === again()));
  assert.deepEqual(calls, []);
  assert.equal(session.cardId, 'fool');
});

test('prediction: тап по ›ONE MORE QUESTION сбрасывает сессию и ведёт к вопросу; мимо и по SHARE — ничего', () => {
  for (const w of [390, 1440]) {
    const { s, input, calls } = makeScreen('tower', 'love');
    s.update(1000);
    const log = frame(s, w);
    const scale = uiScale(w);
    const a = log.find((c) => c.op === 'text' && c.s === again());
    const b = log.find((c) => c.op === 'text' && c.s === share());
    const z = textButtonZone(a.x, a.y, a.s.length * 10, Math.round(30 * scale));
    // SHARE: в его середину, ниже зоны ONE MORE QUESTION
    const sy = b.y - 8;
    assert.ok(sy > z.y1, 'SHARE вне зоны ONE MORE QUESTION');
    input.fire('tap', { x: b.x + 20, y: sy });
    input.fire('tap', { x: z.x1 + 1, y: (z.y0 + z.y1) / 2 });
    input.fire('tap', { x: z.x0 + 1, y: z.y0 - 1 });
    assert.deepEqual(calls, []);
    assert.equal(session.cardId, 'tower');
    input.fire('tap', { x: (z.x0 + z.x1) / 2, y: (z.y0 + z.y1) / 2 });
    assert.deepEqual(calls, ['question']);
    assert.equal(session.cardId, null);
    assert.equal(session.category, null);
  }
});

test('prediction: сцена мини-игры рисуется под текстом, своя для карты, со временем экрана', () => {
  sceneLog.length = 0;
  const { s } = makeScreen('tower', 'work');
  assert.deepEqual(sceneLog, [['enter', 'release']]);
  s.update(0.25);
  const log = frame(s, 1440, 860);
  const i = log.findIndex((c) => c.op === 'scene');
  assert.deepEqual(log[i], { op: 'scene', verb: 'release', w: 1440, h: 860, t: 0.25 });
  assert.equal(i, 1, 'сразу после фона, до текста');
  s.exit();
  assert.deepEqual(sceneLog.at(-1), ['exit', 'release']);
});

test('prediction: у карты без сцены (Императрица, Маг) низ пустой', () => {
  for (const id of ['empress', 'magician', 'wheel']) {
    sceneLog.length = 0;
    const { s } = makeScreen(id, 'love');
    s.update(1000);
    assert.ok(!frame(s).some((c) => c.op === 'scene'), id);
    s.exit();
    assert.deepEqual(sceneLog, [], id);
  }
});

test('prediction: сцены создаются один раз на экран, а не на каждый вход', () => {
  const before = created;
  const input = makeInput();
  const s = createPredictionScreen({ input, images: {}, goto: () => {} });
  assert.equal(created - before, 2);
  for (let i = 0; i < 3; i++) { session.cardId = 'fool'; session.category = 'work'; s.enter(); s.exit(); }
  assert.equal(created - before, 2);
});

test('prediction: повторный вход начинает печать заново; exit снимает обработчик', () => {
  const { s, input } = makeScreen('fool', 'work');
  s.update(1000);
  assert.equal(input.count(), 1);
  s.exit();
  assert.equal(input.count(), 0);
  s.enter();
  assert.equal(bodyTexts(frame(s), 'fool').length, 0);
  assert.ok(!frame(s).some((c) => c.op === 'text' && c.s.startsWith('›')));
  s.exit();
  assert.equal(input.count(), 0);
});

test('prediction: одиночный перевод строки внутри абзаца — пробел, не обрыв', () => {
  const saved = CARDS.fool.reading.work;
  try {
    CARDS.fool.reading.work = 'One road\n  bends.\n\nTwo   \n stones.';
    const { s } = makeScreen('fool', 'work');
    s.update(1000);
    const body = bodyTexts(frame(s), 'fool').map((c) => c.s);
    assert.deepEqual(body, ['One road bends.', 'Two stones.']);
  } finally {
    CARDS.fool.reading.work = saved;
  }
});
