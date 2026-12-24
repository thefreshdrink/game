// Тесты хода сцены «Leap» Шута (src/minigames/fool/leap.js) — как она
// записана в шапке файла и в CLAUDE.md: ходьба только ручная (тап — шаг,
// удержание — идёт, отпустил — стоит), автопрохода нет; свайп вверх —
// прыжок, слабый можно не дотянуть; с плиты можно сойти и упасть, падение
// возвращает на НАЧАЛО той же плиты, не всей игры; у последнего края —
// удержание вместо прыжка, отпустил раньше — ничего не случилось; потом три
// такта падения и предсказание. Проиграть нельзя, таймер не уводит сам.
// Раскладка дороги и запас респавна — в fool-road / fool-tuning, кадр —
// в fool-world; здесь только машина состояний сцены.
// Без браузера: node:test, canvas — заглушка, draw не вызывается.
// Состояние читаем через window.gameLeapProbe — тот же снимок, что берёт
// робот прогона. Запуск — `npm test`.

import { test } from 'node:test';
import assert from 'node:assert/strict';

const noopCtx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => noopCtx }) };
globalThis.window = globalThis;

const { createLeapScreen } = await import('../src/minigames/fool/leap.js');
const { buildPlatforms, START_WALK } = await import('../src/minigames/fool/platforms.js');
const { PHYS } = await import('../src/minigames/fool/physics.js');
const { TAP_STEP, HOLD_TOTAL } = await import('../src/minigames/fool/leap/tuning.js');

// Картинки сцене нужны только по размеру (ghostEdge, полоса прибытия).
const images = new Proxy({}, { get: () => ({ width: 64, height: 32 }) });
const plates = buildPlatforms(0);
const DT = 1 / 60;
const SIZES = [[390, 844], [1440, 860]];
// Средний свайп: проверено перебором, перелетает каждую щель дороги, если
// прыгать за 6 px до края. Сильный перелетает короткие плиты (это записано
// в отчёте как вопрос), поэтому полный здесь не берём.
const MID_SWIPE = { up: 0.5, side: 0.5 };

function fakeInput() {
  const subs = new Map();
  return {
    subs,
    on(type, h) {
      if (!subs.has(type)) subs.set(type, new Set());
      subs.get(type).add(h);
      return () => subs.get(type).delete(h);
    },
    emit(type, e = {}) { [...(subs.get(type) ?? [])].forEach((h) => h(e)); },
  };
}

function setup(w = 390, h = 844) {
  const input = fakeInput();
  const gotos = [];
  const scene = createLeapScreen({ input, images, goto: (name) => gotos.push(name) });
  scene.enter('reveal');
  const probe = () => window.gameLeapProbe();
  // Как менеджер экранов: после goto сцену больше не шагают.
  const step = () => { if (!gotos.length) scene.update(DT, w, h); };
  const run = (sec) => { for (let s = 0; s < sec - 1e-9 && !gotos.length; s += DT) step(); };
  const until = (cond, maxSec = 30) => {
    for (let s = 0; s < maxSec && !cond(); s += DT) step();
    return cond();
  };
  const down = () => input.emit('pressstart', { x: 100, y: 400 });
  const up = () => input.emit('pressend', { x: 100, y: 400 });
  // Дойти до края текущей плиты (палец лежит) и прыгнуть свайпом.
  const jumpFromEdge = (pw = MID_SWIPE) => {
    down();
    assert.ok(until(() => probe().state === 'walk' && probe().edge - probe().x <= 6), 'дошёл до края');
    input.emit('swipe', pw);
    assert.ok(until(() => probe().state !== 'air', 5), 'приземлился или вернулся');
  };
  const toFinalEdge = () => {
    for (let i = 0; i < plates.length - 1; i++) {
      jumpFromEdge();
      assert.equal(probe().idx, i + 1, `перелетел щель ${i}→${i + 1}`);
    }
    assert.ok(until(() => probe().state === 'wait_leap'), 'дошёл до последнего края');
    up();
  };
  return { input, gotos, scene, probe, step, run, until, down, up, jumpFromEdge, toFinalEdge };
}

test('leap: старт — первая плита, за START_WALK до её края, стоит', () => {
  const c = setup();
  const p = c.probe();
  assert.equal(p.state, 'walk');
  assert.equal(p.idx, 0);
  assert.equal(p.n, plates.length);
  assert.equal(p.x, plates[0].x + plates[0].w - START_WALK);
  assert.equal(p.y, plates[0].y);
});

test('leap: без касаний Шут стоит, сцена никуда не уходит — автопрохода нет', () => {
  const c = setup();
  const x0 = c.probe().x;
  c.run(30);
  assert.equal(c.probe().x, x0);
  assert.equal(c.probe().state, 'walk');
  assert.deepEqual(c.gotos, []);
});

test('leap: тап — один короткий шаг, потом снова стоит', () => {
  const c = setup();
  const x0 = c.probe().x;
  c.input.emit('tap');
  c.run(1);
  const dx = c.probe().x - x0;
  assert.ok(Math.abs(dx - PHYS.walk * TAP_STEP) <= PHYS.walk * DT + 1e-6, `шаг ${dx}`);
  c.run(2);
  assert.equal(c.probe().x - x0, dx, 'после шага стоит');
});

test('leap: палец лежит — идёт, отпустил — сразу стоит', () => {
  const c = setup();
  const x0 = c.probe().x;
  c.down();
  c.run(0.5);
  const x1 = c.probe().x;
  assert.ok(Math.abs(x1 - x0 - PHYS.walk * 0.5) <= PHYS.walk * DT + 1e-6, `прошёл ${x1 - x0}`);
  c.up();
  c.run(1);
  assert.equal(c.probe().x, x1);
});

// Берём край перед подъёмом (плита 2 → 3): шагом туда не попасть при любой
// дороге. Края вниз не проверяем шагом нарочно — какие из них проходятся
// шагом, решается в open-questions A1, тест не должен это закреплять.
test('leap: сошёл с края посреди дороги — возврат на начало той же плиты, не всей игры', () => {
  const c = setup();
  c.jumpFromEdge();
  c.jumpFromEdge();
  assert.equal(c.probe().idx, 2);
  assert.ok(plates[3].y < plates[2].y, 'дальше подъём');
  // палец не отпускали — Шут идёт по плите и сходит с её края
  assert.ok(c.until(() => c.probe().state === 'air'), 'сошёл с края');
  c.up();
  assert.ok(c.until(() => c.probe().state === 'walk', 5));
  assert.equal(c.probe().idx, 2, 'не на первую плиту');
  assert.equal(c.probe().x, plates[2].x + 20);
  assert.equal(c.probe().y, plates[2].y);
  assert.deepEqual(c.gotos, []);
});

test('leap: шаг с первой плиты (следующая выше) — падение и возврат на её начало', () => {
  const c = setup();
  c.down();
  assert.ok(c.until(() => c.probe().state === 'air'), 'сошёл с края');
  c.up();
  assert.ok(c.until(() => c.probe().state === 'walk', 5));
  assert.equal(c.probe().idx, 0);
  assert.equal(c.probe().x, plates[0].x + 20);
  assert.equal(c.probe().y, plates[0].y);
  assert.deepEqual(c.gotos, [], 'экрана проигрыша нет');
});

test('leap: после возврата палец всё ещё лежит — идёт сразу, без нового касания', () => {
  const c = setup();
  c.down();
  assert.ok(c.until(() => c.probe().state === 'air'));
  assert.ok(c.until(() => c.probe().state === 'walk', 5));
  const x0 = c.probe().x;
  c.run(0.5);
  assert.ok(c.probe().x > x0 + 60, 'идёт');
});

test('leap: свайп у края — на следующую плиту; палец лежит — идёт дальше сам', () => {
  const c = setup();
  c.jumpFromEdge();
  const p = c.probe();
  assert.equal(p.idx, 1);
  assert.equal(p.y, plates[1].y);
  const x0 = p.x;
  c.run(0.3);
  assert.ok(c.probe().x > x0, 'после приземления идёт, раз палец не отпускали');
  c.up();
  const x1 = c.probe().x;
  c.run(0.5);
  assert.equal(c.probe().x, x1);
});

test('leap: слабый свайп на подъём не дотягивает — начало той же плиты', () => {
  const c = setup();
  c.jumpFromEdge();
  c.jumpFromEdge();
  assert.equal(c.probe().idx, 2);
  assert.ok(plates[3].y < plates[2].y, 'дальше подъём');
  c.jumpFromEdge({ up: 0, side: 0 });
  assert.equal(c.probe().idx, 2);
  assert.equal(c.probe().x, plates[2].x + 20);
  assert.deepEqual(c.gotos, []);
});

test('leap: в полёте второй свайп ничего не меняет', () => {
  const land = (extra) => {
    const c = setup();
    c.down();
    c.until(() => c.probe().edge - c.probe().x <= 6);
    c.input.emit('swipe', MID_SWIPE);
    c.run(0.1);
    assert.equal(c.probe().state, 'air');
    if (extra) c.input.emit('swipe', { up: 1, side: 1 });
    c.until(() => c.probe().state !== 'air', 5);
    return { idx: c.probe().idx, x: c.probe().x };
  };
  assert.deepEqual(land(true), land(false));
});

test('leap: флик вверх лежащим пальцем на ходу — прыжок, медленный увод — нет', () => {
  const c = setup();
  c.down();
  c.run(0.3);
  c.input.emit('holdmove', { y: 400, dx: 0, duration: 300 });
  c.input.emit('holdmove', { y: 399, dx: 0, duration: 316 }); // 0,06 px/мс — дрейф
  c.step();
  assert.equal(c.probe().state, 'walk');
  c.input.emit('holdmove', { y: 379, dx: 0, duration: 332 }); // 1,25 px/мс — флик
  assert.equal(c.probe().state, 'air');
});

test('leap: флик без ходьбы (палец отпущен) не прыгает', () => {
  const c = setup();
  c.input.emit('holdmove', { y: 400, dx: 0, duration: 300 });
  c.input.emit('holdmove', { y: 360, dx: 0, duration: 316 });
  assert.equal(c.probe().state, 'walk');
});

test('leap: удержание не на последнем краю ничего не делает', () => {
  const c = setup();
  c.input.emit('holdstart');
  c.run(HOLD_TOTAL + 1);
  c.input.emit('holdend');
  assert.equal(c.probe().state, 'walk');
  assert.deepEqual(c.gotos, []);
});

for (const [w, h] of SIZES) {
  test(`leap ${w}×${h}: полный проход — дорога, последний край, удержание, падение, предсказание`, () => {
    const c = setup(w, h);
    c.toFinalEdge();
    const last = plates[plates.length - 1];
    const p = c.probe();
    assert.equal(p.idx, plates.length - 1);
    assert.equal(p.next, null);
    assert.equal(p.x, last.x + last.w - 2, 'упёрся в кромку, не сошёл');

    c.run(30);
    assert.equal(c.probe().state, 'wait_leap', 'край ждёт, сколько нужно');
    assert.deepEqual(c.gotos, []);

    // отпустил раньше — ничего не случилось, можно снова
    c.input.emit('holdstart');
    assert.equal(c.probe().state, 'charge');
    c.run(HOLD_TOTAL * 0.8);
    c.input.emit('holdend');
    assert.equal(c.probe().state, 'wait_leap');
    c.run(5);
    assert.deepEqual(c.gotos, []);

    // полное удержание — срыв, полёт, прибытие, предсказание
    c.input.emit('holdstart');
    const seen = [];
    let s = 0;
    for (; s < 15 && !c.gotos.length; s += DT) {
      c.step();
      const st = c.probe().state;
      if (seen[seen.length - 1] !== st) seen.push(st);
    }
    assert.deepEqual(seen, ['charge', 'brace', 'fall', 'arrive']);
    assert.deepEqual(c.gotos, ['prediction']);
    assert.ok(s > HOLD_TOTAL + 4 && s < HOLD_TOTAL + 7, `от касания до предсказания ${s.toFixed(2)} с`);
  });
}

test('leap: полное удержание срывает и без отпускания пальца', () => {
  const c = setup();
  c.toFinalEdge();
  c.input.emit('holdstart');
  c.run(HOLD_TOTAL + 0.05);
  assert.equal(c.probe().state, 'brace');
  c.input.emit('holdend'); // отпускание после срыва ничего не отменяет
  assert.notEqual(c.probe().state, 'wait_leap');
  assert.ok(c.until(() => c.gotos.length > 0, 10));
  assert.deepEqual(c.gotos, ['prediction']);
});

test('leap: в падении касания ничего не меняют', () => {
  const c = setup();
  c.toFinalEdge();
  c.input.emit('holdstart');
  c.until(() => c.probe().state === 'fall');
  for (const type of ['pressstart', 'tap', 'swipe', 'holdstart', 'holdend', 'pressend']) {
    c.input.emit(type, { x: 100, y: 400, up: 1, side: 1, duration: 0 });
  }
  assert.equal(c.probe().state, 'fall');
  assert.ok(c.until(() => c.gotos.length > 0, 10));
  assert.deepEqual(c.gotos, ['prediction']);
});

test('leap: exit снимает все обработчики, enter заново — снова старт', () => {
  const c = setup();
  c.jumpFromEdge();
  c.up();
  assert.equal(c.probe().idx, 1);
  c.scene.exit();
  const left = [...c.input.subs.values()].reduce((n, s) => n + s.size, 0);
  assert.equal(left, 0);
  c.scene.enter('prediction');
  const p = c.probe();
  assert.equal(p.idx, 0);
  assert.equal(p.state, 'walk');
  assert.equal(p.t, 0);
  assert.equal(p.x, plates[0].x + plates[0].w - START_WALK);
  // палец, лежавший до выхода, не продолжает ходьбу в новом заходе
  const x0 = p.x;
  c.run(1);
  assert.equal(c.probe().x, x0);
});
