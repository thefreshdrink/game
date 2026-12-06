// Тесты сцены под предсказанием Шута (src/minigames/fool/afterscene.js,
// бэклог 69): полоса дороги собирается один раз на входе; кадр рисуется
// по порядку — дальние холмы, солнце, ближние холмы, плита, роза, пёс,
// Шут; плита у нижней кромки (0.82 высоты), Шут, пёс и роза стоят на ней;
// роза проявляется с 1.6 с за 2.2 с; кадры дыхания Шута и пса идут по
// времени; солнце — квадратики 2×2 тонами только из своей лестницы,
// стоит до 0.6 с, поднимается за 5 с на 1.8 радиуса и замирает; гребень
// холма считывается из картинки один раз.
//
// Сознательно НЕ проверяется (записано в ночном отчёте 29.11, решать
// Алисе): попадают ли квадратики солнца на целые пиксели и совпадает ли
// колонка гребня, по которой садится солнце, с тем, где холм нарисован на
// самом деле. Без браузера: node:test, document и канвас — заглушки-
// самописцы. Код сцены не трогается. Запуск — `npm test`.

import { test } from 'node:test';
import assert from 'node:assert/strict';

const canvases = [];
let ridgeReads = 0;

function makeCtx(owner) {
  const calls = [];
  let last = null;
  return {
    calls,
    owner,
    fillStyle: '', imageSmoothingEnabled: true, globalCompositeOperation: 'source-over',
    save() { calls.push({ op: 'save' }); },
    restore() { calls.push({ op: 'restore' }); },
    translate() {}, scale() {}, clearRect() {},
    fillRect(x, y, w, h) { calls.push({ op: 'rect', x, y, w, h, color: this.fillStyle }); },
    drawImage(i, ...a) { last = i; calls.push({ op: 'image', i, a }); },
    createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
    putImageData() {},
    // Канвас гребня: в него нарисована картинка ближних холмов; альфа
    // непрозрачна от строки ridge(ix) и ниже.
    getImageData(x0, y0, w, h) {
      ridgeReads++;
      const data = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        data[(y * w + x) * 4 + 3] = last?.ridge && y >= last.ridge(x) ? 255 : 0;
      }
      return { width: w, height: h, data };
    },
  };
}

globalThis.document = {
  createElement(tag) {
    assert.equal(tag, 'canvas');
    const c = { width: 0, height: 0 };
    c.ctx = makeCtx(c);
    c.getContext = () => c.ctx;
    canvases.push(c);
    return c;
  },
};

const { createLeapAfterscene } = await import('../src/minigames/fool/afterscene.js');
const { ARRIVE_GROUND_FRAC, ARRIVE_MAIN_W } = await import('../src/minigames/fool/platforms.js');
const { BACKDROP_DROP } = await import('../src/minigames/fool/scenery.js');
const { PLAYER_W, PLAYER_H, DOG_W, DOG_H } = await import('../src/minigames/fool/actors.js');

const W = 390;
const H = 844;
const RIDGE_ROW = 40; // гребень ближних холмов — ровная линия на этой строке картинки
const SUN_RAMP = ['#808080', '#4A4A4A', '#2E2E2E', '#252525', '#212121'];

const images = {
  foolBackdrop: { name: 'back', width: 200, height: 320 },
  foolBackdropFront: { name: 'front', width: 200, height: 320, ridge: () => RIDGE_ROW },
  foolBackdropBottom: '#1C1C1C',
  plate_112_a: { name: 'plate112', width: 112, height: 30 },
  plate_80_a: { name: 'plate80', width: 80, height: 30 },
  plate_64_b: { name: 'plate64', width: 64, height: 30 },
  roadTiles: { name: 'tiles', width: 48, height: 16 },
  foolRose: { name: 'rose', width: 14, height: 34 },
  dogSitFrames: [{ name: 'dog0' }, { name: 'dog1' }],
  foolIdleFrames: [{ name: 'fool0' }, { name: 'fool1' }, { name: 'fool2' }, { name: 'fool3' }],
};

const scene = createLeapAfterscene({ images });
scene.enter();
const strip = canvases[0];

function frame(t, w = W, h = H) {
  const ctx = makeCtx(null);
  scene.draw(ctx, w, h, t);
  return ctx.calls;
}
const imgIdx = (calls, img) => calls.findIndex((c) => c.op === 'image' && c.i === img);
const sunRects = (calls) => {
  const a = imgIdx(calls, images.foolBackdrop);
  const b = imgIdx(calls, images.foolBackdropFront);
  return calls.slice(a + 1, b).filter((c) => c.op === 'rect');
};
const mean = (xs) => xs.reduce((s, v) => s + v, 0) / xs.length;
// Центр солнца — середина рамки всех его квадратиков. Свечение по краю
// редкое и прорежено узором Байера несимметрично, поэтому рамка может
// съехать на клетку-полторы: сравниваем с допуском 3 px.
const sunCenter = (calls) => {
  const rs = sunRects(calls);
  const xs = rs.flatMap((r) => [r.x, r.x + 2]);
  const ys = rs.flatMap((r) => [r.y, r.y + 2]);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
};

// Геометрия плиты на экране 390×844.
const gy = Math.round(H * ARRIVE_GROUND_FRAC);
const gx = Math.round(W / 2 - ARRIVE_MAIN_W / 2 - 28);
const fcx = gx + Math.round(ARRIVE_MAIN_W * 0.44);

test('вход: полоса дороги шириной плиты прибытия собирается один раз', () => {
  assert.equal(strip.width, ARRIVE_MAIN_W);
  assert.equal(strip.height, 60, 'высота — по плите со свисающим низом');
  const drawn = strip.ctx.calls.filter((c) => c.op === 'image');
  assert.deepEqual(drawn.map((c) => [c.i.name, ...c.a]), [['plate112', 16, 0, 224, 60]]);
  const before = canvases.length;
  scene.enter();
  scene.enter();
  frame(1);
  assert.equal(canvases.filter((c) => c.width === ARRIVE_MAIN_W).length, 1);
  assert.ok(canvases.length - before <= 1, 'новые холсты — разве что канвас гребня');
});

test('кадр по порядку: дальние холмы → солнце → ближние холмы → плита → роза → пёс → Шут', () => {
  const calls = frame(10);
  const order = calls.filter((c) => c.op === 'image').map((c) => c.i.name ?? (c.i === strip ? 'strip' : 'canvas'));
  assert.deepEqual(order, ['back', 'front', 'strip', 'rose', 'dog0', 'fool0']);
  const a = imgIdx(calls, images.foolBackdrop);
  const b = imgIdx(calls, images.foolBackdropFront);
  assert.ok(sunRects(calls).length > 0, 'солнце рисуется между слоями холмов');
  assert.ok(calls.slice(b + 1).every((c) => c.op !== 'rect'), 'после ближних холмов квадратиков нет');
  assert.ok(a >= 0 && a < b);
});

test('холмы опущены на 60 px ниже, чем в игре; заливка снизу — только у дальнего слоя', () => {
  const top = BACKDROP_DROP + 60;
  let calls = frame(10);
  const back = calls[imgIdx(calls, images.foolBackdrop)];
  const front = calls[imgIdx(calls, images.foolBackdropFront)];
  assert.deepEqual(back.a, [0, top, 400, 640]);
  assert.deepEqual(front.a, [0, top, 400, 640]);
  assert.equal(calls.filter((c) => c.op === 'rect' && c.color === '#1C1C1C').length, 0, '844: холмы достают до низа');
  calls = frame(10, W, 1000);
  const fills = calls.filter((c) => c.op === 'rect' && c.color === '#1C1C1C');
  assert.deepEqual(fills.map(({ x, y, w, h }) => [x, y, w, h]), [[0, top + 640, W, 1000 - top - 640]]);
  assert.ok(calls.indexOf(fills[0]) < imgIdx(calls, images.foolBackdrop), 'заливка под дальним слоем');
});

test('плита у нижней кромки, Шут, пёс и роза стоят на ней', () => {
  assert.equal(gy, 692);
  assert.equal(gx, 39);
  const calls = frame(10);
  const at = (img) => calls[imgIdx(calls, img)].a;
  assert.deepEqual(at(strip), [gx, gy]);
  assert.deepEqual(at(images.foolIdleFrames[0]), [fcx - PLAYER_W / 2, gy - PLAYER_H, PLAYER_W, PLAYER_H]);
  assert.deepEqual(at(images.dogSitFrames[0]), [fcx - PLAYER_W / 2 - DOG_W - 2, gy - DOG_H, DOG_W, DOG_H]);
  assert.deepEqual(at(images.foolRose), [fcx + 44, gy - 68, 28, 68]);
  for (const img of [strip, images.foolIdleFrames[0], images.dogSitFrames[0], images.foolRose]) {
    at(img).forEach((v) => assert.ok(Number.isInteger(v), `${img.name ?? 'strip'}: ${v}`));
  }
});

test('роза: до 1.6 с её нет, дальше проявляется 2.2 с от основания, потом целиком', () => {
  for (const t of [0, 1, 1.6]) {
    const calls = frame(t);
    assert.equal(imgIdx(calls, images.foolRose), -1, `t=${t}`);
    const order = calls.filter((c) => c.op === 'image').map((c) => c.i.name ?? 'strip');
    assert.deepEqual(order, ['back', 'front', 'strip', 'dog' + (Math.floor(t * 4) % 2), 'fool' + (Math.floor(t * 6) % 4)]);
  }
  // в середине — буфер проявления того же размера и на том же месте
  const mid = frame(2.7).filter((c) => c.op === 'image');
  const buf = mid[3];
  assert.equal(buf.i.width, 28);
  assert.equal(buf.i.height, 68);
  assert.deepEqual(buf.a, [fcx + 44, gy - 68]);
  assert.equal(imgIdx(frame(3.79), images.foolRose), -1, 'чуть раньше конца — ещё буфер');
  assert.notEqual(imgIdx(frame(3.81), images.foolRose), -1, 'после 3.8 с — картинка целиком');
});

test('дыхание: Шут — 6 кадров в секунду по кругу из 4, пёс — 4 в секунду из 2', () => {
  const pick = (t, list) => frame(t).find((c) => c.op === 'image' && list.includes(c.i)).i.name;
  assert.deepEqual([0, 0.17, 0.34, 0.5, 0.67].map((t) => pick(t, images.foolIdleFrames)),
    ['fool0', 'fool1', 'fool2', 'fool3', 'fool0']);
  assert.deepEqual([0, 0.26, 0.51, 0.76].map((t) => pick(t, images.dogSitFrames)),
    ['dog0', 'dog1', 'dog0', 'dog1']);
});

test('солнце: квадратики 2×2, тоны только из своей лестницы, ядро светлее края', () => {
  const rects = sunRects(frame(10));
  assert.ok(rects.length > 100);
  for (const r of rects) {
    assert.equal(r.w, 2);
    assert.equal(r.h, 2);
    assert.ok(SUN_RAMP.includes(r.color), r.color);
  }
  const c = { x: Math.round((W * 0.72) / 2) * 2, y: sunCenter(frame(10)).y };
  const dist = (r) => Math.hypot(r.x + 1 - c.x, r.y + 1 - c.y);
  const core = rects.filter((r) => r.color === SUN_RAMP[0]);
  const rim = rects.filter((r) => r.color === '#252525'); // самый тёмный из тех, что реально ложатся
  assert.ok(Math.max(...core.map(dist)) < 26, `светлое ядро внутри радиуса: ${Math.max(...core.map(dist))}`);
  assert.ok(Math.max(...rects.map(dist)) <= 26 * 1.7 + 3, `свечение не дальше 1.7 радиуса: ${Math.max(...rects.map(dist))}`);
  assert.ok(rim.length > 0 && mean(rim.map(dist)) > mean(core.map(dist)));
});

test('солнце стоит по горизонтали на 72% ширины', () => {
  const sx = Math.round((W * 0.72) / 2) * 2;
  for (const t of [0, 3, 10]) assert.ok(Math.abs(sunCenter(frame(t)).x - sx) <= 3, `t=${t}: ${sunCenter(frame(t)).x} vs ${sx}`);
});

test('солнце: до 0.6 с стоит внизу, за 5 с поднимается на 1.8 радиуса с замедлением и замирает', () => {
  const y = (t) => sunCenter(frame(t)).y;
  const start = y(0);
  assert.equal(y(0.6), start, 'до 0.6 с не двигается');
  assert.ok(y(0.8) < start, 'с 0.6 с пошло вверх');
  const end = y(5.6);
  assert.equal(y(9), end);
  assert.equal(y(60), end, 'после 5.6 с замирает');
  assert.ok(y(4.6) > end, 'за секунду до конца ещё поднимается');
  assert.ok(Math.abs(start - end - 26 * 1.8) <= 2, `подъём ${start - end}`);
  // замедление к концу: за первую секунду подъёма больше, чем за последнюю
  assert.ok(start - y(1.6) > y(4.6) - end);
  let prev = start;
  for (let t = 0.6; t <= 5.6; t += 0.25) {
    const cur = y(t);
    assert.ok(cur <= prev, `t=${t.toFixed(2)}: солнце не опускается`);
    prev = cur;
  }
  // центр в конце — на высоте гребня (ровный гребень, колонка не важна)
  assert.ok(Math.abs(end - (BACKDROP_DROP + 60 + RIDGE_ROW * 2)) <= 2, `центр ${end}`);
});

test('гребень холма считывается из картинки один раз за жизнь страницы', () => {
  frame(1);
  frame(2, 480, 860);
  frame(3);
  assert.equal(ridgeReads, 1);
  const ridgeCanvas = canvases.find((c) => c.width === 200 && c.height === 320);
  assert.ok(ridgeCanvas, 'канвас размером с картинку ближних холмов');
  assert.equal(imgIdx(ridgeCanvas.ctx.calls, images.foolBackdropFront), 0);
});
