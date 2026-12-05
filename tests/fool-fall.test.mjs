// Тесты финального падения Шута (src/minigames/fool/fallScene.js): такт 2
// «полёт» и такт 3 «прибытие». Машина состояний (кто зовёт такты и когда
// уходит на предсказание) — в fool-leap.test.mjs; здесь то, что решает сам
// модуль: полёт длится ровно FALL_DUR; скорость мира — разгон, пик,
// торможение у земли (правка 2026-09-29); искры ливнем в начале, потом
// ручеёк; пара въезжает из точки срыва без скачка и в конце полёта стоит
// ровно там, где её подхватывает кадр прибытия; на прибытии сперва
// «влётный» спрайт, потом Шут и пёс стоят ногами на линии земли; цвета
// только из палитры; частицы, звёзды и молния — по сетке 2 px.
// Без браузера: canvas — заглушка, которая пишет вызовы. Запуск — `npm test`.

import { test } from 'node:test';
import assert from 'node:assert/strict';

function fakeCtx(log = []) {
  let tx = 0, ty = 0;
  const stack = [];
  return {
    log, fillStyle: '#000000', globalAlpha: 1, imageSmoothingEnabled: false, globalCompositeOperation: 'source-over',
    save() { stack.push([tx, ty]); },
    restore() { [tx, ty] = stack.pop(); },
    translate(x, y) { tx += x; ty += y; },
    rotate(a) { log.push({ op: 'rotate', a }); },
    fillRect(x, y, w, h) { log.push({ op: 'rect', x: x + tx, y: y + ty, w, h, fill: this.fillStyle }); },
    drawImage(img, ...a) {
      const [x, y, w, h] = a.length > 4 ? a.slice(4) : a;
      log.push({ op: 'img', id: img.id, x: x + tx, y: y + ty, w, h });
    },
    createPattern(c) { return { pattern: c }; },
    createImageData(w, h) { return { data: new Uint8ClampedArray(w * h * 4) }; },
    putImageData() {}, clearRect() {},
  };
}

// Канвасы, которые модуль создаёт сам (узор фона, буфер проявления), —
// тоже заглушки; их вызовы собираем отдельно, чтобы проверить цвета узора.
const offscreen = [];
globalThis.document = {
  createElement: () => {
    const g = fakeCtx();
    offscreen.push(g);
    return { width: 0, height: 0, getContext: () => g };
  },
};

const F = await import('../src/minigames/fool/fallScene.js');
const { FALL_DUR, ARRIVE_DUR } = F;
const { ARRIVE_GROUND_FRAC, ARRIVE_MAIN_W } = await import('../src/minigames/fool/platforms.js');
const { PLAYER_H, PLAYER_W, PAIR_W, DOG_H } = await import('../src/minigames/fool/actors.js');

const PALETTE = new Set([
  '#111111', '#000000', '#FFFFFF', '#B8B8B8', '#4A4A4A', '#808080',
  '#161616', '#1C1C1C', '#212121', '#252525', '#2A2A2A', '#2E2E2E', '#EBA331', '#B07A1C',
]);
const SIZES = [[390, 844], [1440, 860]];
const DT = 1 / 60;

const img = (id, width = 64, height = 32) => ({ id, width, height });
const images = new Proxy({}, {
  get: (o, k) => {
    if (k === 'dogSitFrames') return [img('dogSit0'), img('dogSit1')];
    if (k === 'foolIdleFrames') return [img('foolIdle0'), img('foolIdle1')];
    return img(String(k));
  },
});
const groundStrip = { id: 'groundStrip', width: ARRIVE_MAIN_W, height: 64 };

// Где стоит пара на прибытии — та же арифметика, что в drawFallSequence.
function stand(w, h) {
  const groundY = Math.round(h * ARRIVE_GROUND_FRAC);
  const groundX = Math.round(w / 2 - ARRIVE_MAIN_W / 2 - 28);
  return { groundY, groundX, standCX: groundX + Math.round(ARRIVE_MAIN_W * 0.44) };
}

function frame(w, h, over) {
  const ctx = fakeCtx();
  F.drawFallSequence(ctx, w, h, {
    state: 'fall', stateT: 0, t: 1.234, images, groundStrip,
    fallScroll: 0, fallSpeed: 0, fallFromX: 150, fallFromY: 400,
    camX: 0, camY: 0, player: { x: 0, y: 0 }, dust: [], ...over,
  });
  return ctx.log;
}

// Полёт целиком, как его шагает leap.js: stepFlight каждый кадр до true.
function fly(w = 390, h = 844) {
  const fall = F.createFall();
  F.resetFall(fall, 150, 400);
  F.startFlight(fall);
  const parts = [];
  const cam = { x: 0, y: 0 };
  const steps = [];
  let stateT = 0, done = false;
  while (!done && stateT < FALL_DUR * 2) {
    stateT += DT;
    const before = parts.length;
    done = F.stepFlight(fall, stateT, DT, w, h, cam, parts);
    steps.push({ stateT, speed: fall.speed, scroll: fall.scroll, born: parts.slice(before), done });
  }
  return { fall, steps, parts };
}

test('fall: resetFall и startFlight — чистый старт с точки срыва', () => {
  const fall = F.createFall();
  Object.assign(fall, { scroll: 99, speed: 99, debrisT: 1, sparkT: 1, arriveDust: true });
  F.resetFall(fall, 12, 34);
  assert.deepEqual(fall, { scroll: 0, speed: 0, debrisT: 0, sparkT: 0, arriveDust: false, fromX: 12, fromY: 34 });
  F.startFlight(fall);
  assert.equal(fall.scroll, 0);
  assert.equal(fall.speed, 400);
});

test('fall: полёт кончается ровно на FALL_DUR, не раньше', () => {
  const { steps } = fly();
  const last = steps[steps.length - 1];
  assert.ok(last.done);
  assert.ok(last.stateT >= FALL_DUR && last.stateT < FALL_DUR + DT + 1e-9);
  assert.ok(steps.slice(0, -1).every((s) => !s.done));
});

test('fall: мир разгоняется, держит пик и тормозит у земли', () => {
  const { steps } = fly();
  const at = (prog) => steps.find((s) => s.stateT >= prog * FALL_DUR).speed;
  assert.ok(Math.abs(steps[0].speed - 400) < 2, `с места ${steps[0].speed}`);
  assert.equal(at(0.55), 1500);
  assert.equal(at(0.7), 1500);
  assert.ok(Math.abs(steps[steps.length - 1].speed - 120) < 1e-6, 'у земли медленно');
  for (let i = 1; i < steps.length; i++) {
    const p = steps[i].stateT / FALL_DUR;
    if (p <= 0.5) assert.ok(steps[i].speed >= steps[i - 1].speed, 'разгон без провалов');
    if (p >= 0.73) assert.ok(steps[i].speed <= steps[i - 1].speed, 'торможение без рывков');
    assert.ok(steps[i].scroll > steps[i - 1].scroll, 'мир всё время едет вверх');
  }
});

test('fall: искры ливнем в начале, потом редкий ручеёк', () => {
  const { steps } = fly();
  const sparks = (from, to) => steps
    .filter((s) => s.stateT > from * FALL_DUR && s.stateT <= to * FALL_DUR)
    .reduce((n, s) => n + s.born.filter((p) => p.spark).length, 0);
  const burst = sparks(0, 0.12);
  const later = sparks(0.5, 0.62); // окно той же длины
  assert.ok(burst >= 60, `в начале ${burst}`);
  assert.ok(later >= 1 && later <= 6, `потом ${later}`);
});

for (const [w, h] of SIZES) {
  test(`fall ${w}×${h}: обломки и искры рождаются в кадре или под ним и летят вверх`, () => {
    const { parts } = fly(w, h);
    assert.ok(parts.length > 0);
    for (const p of parts) {
      assert.ok(p.vy < 0, 'вверх');
      assert.ok(p.x >= 0 && p.x <= w);
      if (p.spark) assert.ok(p.y >= h * 0.28 && p.y <= h, 'искра в нижних 72% кадра');
      else assert.equal(p.y, h + 12, 'обломок — из-под кадра');
    }
  });

  test(`fall ${w}×${h}: пара въезжает из точки срыва, без скачка`, () => {
    const pair = frame(w, h, { stateT: 0 }).find((c) => c.id === 'foolDogFall');
    assert.equal(pair.x + PAIR_W / 2, 150);
    assert.equal(pair.y + PLAYER_H / 2, 400);
  });

  test(`fall ${w}×${h}: конец полёта и начало прибытия — пара на одном месте`, () => {
    const endLog = frame(w, h, { state: 'fall', stateT: FALL_DUR, fallScroll: 5000, fallSpeed: 120 });
    const end = endLog.find((c) => c.id === 'foolDogFall');
    const tilt = endLog.filter((c) => c.op === 'rotate').pop();
    assert.equal(Math.abs(tilt.a), 0, 'у земли крен погас');
    const start = frame(w, h, { state: 'arrive', stateT: 0 }).find((c) => c.id === 'foolDogFall');
    assert.deepEqual([start.x, start.y, start.w, start.h], [end.x, end.y, end.w, end.h]);
    const { groundY, standCX } = stand(w, h);
    assert.equal(start.x + PAIR_W / 2, standCX);
    assert.equal(start.y + PLAYER_H, groundY, 'ногами на линии земли');
  });

  test(`fall ${w}×${h}: прибытие — сперва влётный спрайт, потом Шут и пёс стоят на земле`, () => {
    const { groundY, groundX, standCX } = stand(w, h);
    const early = frame(w, h, { state: 'arrive', stateT: ARRIVE_DUR * 0.2 });
    assert.equal(early[0].op, 'rect');
    assert.equal(early[0].fill, '#000000', 'другой мир — с чёрного');
    assert.ok(early.some((c) => c.id === 'foolDogFall'));
    assert.ok(!early.some((c) => /^(foolIdle|dogSit)/.test(c.id)));

    const late = frame(w, h, { state: 'arrive', stateT: ARRIVE_DUR * 0.7 });
    assert.ok(!late.some((c) => c.id === 'foolDogFall'));
    const fool = late.find((c) => /^foolIdle/.test(c.id));
    const dog = late.find((c) => /^dogSit/.test(c.id));
    assert.equal(fool.x + PLAYER_W / 2, standCX, 'встал там же, куда прилетел');
    assert.equal(fool.y + PLAYER_H, groundY, 'Шут ногами на земле');
    assert.equal(dog.y + DOG_H, groundY, 'пёс ногами на земле');
    assert.ok(dog.x + 36 <= fool.x, 'пёс слева от Шута');
    // плита проявляется через буфер drawPixelReveal — ищем по месту и ширине
    const strip = late.find((c) => c.op === 'img' && c.x === groundX && c.y === groundY && (c.w ?? ARRIVE_MAIN_W) === ARRIVE_MAIN_W);
    assert.ok(strip, 'плита прибытия под ними');
    assert.ok(late.indexOf(strip) < late.indexOf(fool), 'плита под парой');
  });

  test(`fall ${w}×${h}: цвета кадров только из палитры`, () => {
    const fills = new Set();
    for (const stateT of [0, 0.05, 0.3, 1, 2, 3, 3.9, FALL_DUR]) {
      const dust = [{ x: 30, y: 40, t: 0.1, life: 1, s: 4 }, { x: 50, y: 60, t: 0.9, life: 1, s: 8 }, { x: 70, y: 80, t: 0, life: 1, s: 2, spark: true }];
      frame(w, h, { stateT, fallScroll: stateT * 900, fallSpeed: 900, dust })
        .filter((c) => c.op === 'rect' && typeof c.fill === 'string').forEach((c) => fills.add(c.fill.toUpperCase()));
    }
    for (const stateT of [0, 0.5, 1, 1.2]) {
      frame(w, h, { state: 'arrive', stateT, dust: [{ x: 1, y: 1, t: 0, life: 1, s: 4 }] })
        .filter((c) => c.op === 'rect').forEach((c) => fills.add(String(c.fill).toUpperCase()));
    }
    offscreen.flatMap((g) => g.log).filter((c) => c.op === 'rect').forEach((c) => fills.add(String(c.fill).toUpperCase()));
    const bad = [...fills].filter((f) => !PALETTE.has(f));
    assert.deepEqual(bad, []);
  });

  test(`fall ${w}×${h}: звёзды, молния, обломки и искры — по сетке 2 px`, () => {
    for (const stateT of [0.06, 0.3, 0.5, 1, 2, 3.5]) {
      for (const scroll of [0, 333, 1777.7]) {
        const dust = [{ x: 31, y: 47, t: 0.1, life: 1, s: 4 }, { x: 77.3, y: 91.9, t: 0, life: 1, s: 2, spark: true }];
        const rects = frame(w, h, { stateT, fallScroll: scroll, fallSpeed: 1200, t: stateT * 3, dust })
          .filter((c) => c.op === 'rect' && typeof c.fill === 'string' && !(c.w >= w && c.h >= h));
        assert.ok(rects.length > 50);
        const odd = rects.filter((c) => c.x % 2 || c.y % 2 || c.w % 2 || c.h % 2);
        assert.deepEqual(odd, [], `t=${stateT} scroll=${scroll}`);
      }
    }
  });

  // Не чинила: та же формула линии земли — в fool/afterscene.js (экран
  // предсказания подхватывает плиту без скачка), правка одного файла
  // сломала бы стык. Вопрос Алисе в ночном отчёте 02.12.
  test(`fall ${w}×${h}: плита прибытия и пара на чётных пикселях`, {
    todo: 'на 390×844 плита прибытия на x = 39, на 1440×860 вся посадка на y = 705 — вопрос Алисе',
  }, () => {
    const log = frame(w, h, { state: 'arrive', stateT: ARRIVE_DUR * 0.7 });
    const odd = log.filter((c) => c.op === 'img' && (c.x % 2 || c.y % 2));
    assert.deepEqual(odd.map((c) => `${c.id ?? 'плита'}@${c.x},${c.y}`), []);
  });
}
