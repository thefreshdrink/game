// Тесты подготовки спрайтов в паспортах мини-игр (`prepare` в
// src/minigames/fool/index.js и src/minigames/tower/index.js, бэклог 81).
// Паспорта уже проверяются на картинки (assets.test), а сам `prepare` — нет:
// у Шута он режет полосы кадров и собирает цвет заливки под фоном из пикселей
// картинки прямо в браузере. Такой цвет check-colors не видит (его нет в
// коде), поэтому здесь он сверяется с палитрой. Без браузера: node:test,
// canvas — заглушка, пиксели — из настоящих PNG. Код не трогается.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
globalThis.__ASSET_VERSION__ = 'test';

// Минимальный разбор PNG (8 бит, RGB или RGBA, без чересстрочки).
function readPng(file) {
  const buf = readFileSync(file);
  let pos = 8, w = 0, h = 0, bpp = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0); h = data.readUInt32BE(4);
      assert.equal(data[8], 8, `${file}: ожидается 8 бит на канал`);
      assert.ok(data[9] === 2 || data[9] === 6, `${file}: ожидается RGB или RGBA`);
      assert.equal(data[12], 0, `${file}: без чересстрочки`);
      bpp = data[9] === 6 ? 4 : 3;
    }
    if (type === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= bpp ? out[y * stride + x - bpp] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0;
      let p;
      if (f === 0) p = 0;
      else if (f === 1) p = a;
      else if (f === 2) p = b;
      else if (f === 3) p = (a + b) >> 1;
      else {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * stride + x] = (v + p) & 255;
    }
  }
  const pixel = (x, y) => {
    const i = y * stride + x * bpp;
    return [out[i], out[i + 1], out[i + 2], bpp === 4 ? out[i + 3] : 255];
  };
  return { width: w, height: h, pixel };
}

// Картинка-заглушка из настоящего файла в public/.
const fromFile = (path) => ({ src: path, ...readPng(join(root, 'public', path)) });

// Заглушка canvas: drawImage копирует пиксели источника (если они у него
// есть), getImageData отдаёт их. Хватает для prepare Шута и якоря крепости.
const canvases = [];
globalThis.document = {
  createElement(tag) {
    assert.equal(tag, 'canvas');
    const c = { width: 0, height: 0, draws: [] };
    let px = null;
    const ctx = {
      imageSmoothingEnabled: true,
      drawImage(img, ...a) {
        c.draws.push({ img, a });
        if (!img.pixel) return;
        const [sx, sy, sw, sh, dx, dy] = a.length >= 8 ? a : [0, 0, img.width, img.height, a[0], a[1]];
        px ??= new Uint8ClampedArray(c.width * c.height * 4);
        for (let y = 0; y < sh; y++) {
          for (let x = 0; x < sw; x++) {
            const i = ((dy + y) * c.width + dx + x) * 4;
            px.set(img.pixel(sx + x, sy + y), i);
          }
        }
      },
      getImageData(x0, y0, w, h) {
        const data = new Uint8ClampedArray(w * h * 4);
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const i = ((y0 + y) * c.width + x0 + x) * 4;
            data.set(px ? px.subarray(i, i + 4) : [0, 0, 0, 0], (y * w + x) * 4);
          }
        }
        return { width: w, height: h, data };
      },
    };
    c.getContext = (kind) => { assert.equal(kind, '2d'); return ctx; };
    canvases.push(c);
    return c;
  },
};

// Палитра — один источник, tools/palette.py (как у check-colors).
const PALETTE = new Set(
  [...readFileSync(join(root, 'tools/palette.py'), 'utf8').matchAll(/_rgb\('#([0-9A-Fa-f]{6})'\)|'#([0-9A-Fa-f]{6})'/g)]
    .map((m) => (m[1] ?? m[2]).toUpperCase()),
);
const hexOfRgb = (s) => {
  const m = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(s);
  assert.ok(m, `ожидается строка rgb(r, g, b), а не «${s}»`);
  return m.slice(1).map((n) => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase();
};

const { default: fool } = await import('../src/minigames/fool/index.js');
const { default: tower } = await import('../src/minigames/tower/index.js');
const { sprites } = await import('../src/minigames/tower/blocks/tones.js');
const { TONES, crownLift } = await import('../src/minigames/tower/blocks.js');

// Все картинки паспорта — настоящие файлы (размеры и пиксели).
const loadAll = (passport) => Object.fromEntries(
  Object.entries(passport.assets).map(([k, p]) => [k, fromFile(p)]),
);

test('палитра прочитана из tools/palette.py', () => {
  for (const h of ['111111', '000000', 'FFFFFF', 'EBA331', '232323']) assert.ok(PALETTE.has(h), h);
  assert.ok(PALETTE.size >= 16 && PALETTE.size <= 20, `цветов ${PALETTE.size}`);
});

test('полоса кадров: имя файла (_Nf_WxH) совпадает с размером картинки — у всех паспортов', () => {
  let seen = 0;
  for (const passport of [fool, tower]) {
    for (const path of Object.values(passport.assets)) {
      const m = /_(\d+)f_(\d+)x(\d+)\.png$/.exec(path);
      if (!m) continue;
      const [n, fw, fh] = m.slice(1).map(Number);
      const { width, height } = readPng(join(root, 'public', path));
      assert.equal(width, n * fw, `${path}: ширина ${width}, по имени ${n}×${fw}`);
      assert.equal(height, fh, `${path}: высота ${height}, по имени ${fh}`);
      seen++;
    }
  }
  assert.ok(seen >= 8, `полос найдено ${seen}`);
});

test('Шут: prepare режет полосы на кадры нужного размера, без сглаживания', () => {
  const images = loadAll(fool);
  canvases.length = 0;
  fool.prepare(images);
  const want = { foolIdleFrames: [4, 44, 48, 'foolIdleStrip'], dogWalkFrames: [3, 18, 14, 'dogWalkStrip'], dogSitFrames: [2, 18, 14, 'dogSitStrip'] };
  for (const [key, [n, w, h, strip]] of Object.entries(want)) {
    const frames = images[key];
    assert.equal(frames.length, n, `${key}: кадров ${frames.length}`);
    frames.forEach((f, i) => {
      assert.equal(f.width, w, `${key}[${i}] ширина`);
      assert.equal(f.height, h, `${key}[${i}] высота`);
      const d = f.draws[0];
      assert.equal(d.img, images[strip], `${key}[${i}] режется из своей полосы`);
      assert.deepEqual(d.a.slice(0, 4), [i * w, 0, w, h], `${key}[${i}] окно кадра`);
      // кадр не пустой: в настоящей полосе под окном есть непрозрачные пиксели
      let opaque = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (images[strip].pixel(i * w + x, y)[3] > 0) opaque++;
      assert.ok(opaque > 0, `${key}[${i}] пустой`);
    });
  }
});

test('Шут: заливка под фоном — цвет из палитры (настоящий backdrop.png)', () => {
  const images = loadAll(fool);
  fool.prepare(images);
  const hex = hexOfRgb(images.foolBackdropBottom);
  assert.ok(PALETTE.has(hex), `заливка под фоном #${hex} вне палитры`);
  // и это действительно самый частый цвет нижнего ряда картинки
  const bd = images.foolBackdrop;
  const votes = new Map();
  for (let x = 0; x < bd.width; x++) {
    const k = bd.pixel(x, bd.height - 1).slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
    votes.set(k, (votes.get(k) ?? 0) + 1);
  }
  const top = [...votes].sort((a, b) => b[1] - a[1])[0][0];
  assert.equal(hex, top);
});

test('Шут: заливка берёт большинство нижнего ряда, а не угловой пиксель', () => {
  const images = loadAll(fool);
  // фон 10×3: нижний ряд — облако #FFFFFF в углу и на краю, остальное #2A2A2A
  const row = ['FFFFFF', 'FFFFFF', ...Array(7).fill('2A2A2A'), 'FFFFFF'];
  images.foolBackdrop = {
    width: 10, height: 3,
    pixel: (x, y) => {
      if (y < 2) return [0x11, 0x11, 0x11, 255]; // верх — небо, не должен голосовать
      const h = row[x];
      return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(255);
    },
  };
  fool.prepare(images);
  assert.equal(images.foolBackdropBottom, 'rgb(42, 42, 42)');
});

test('Башня: prepare отдаёт кладке все тона вдоль и поперёк, крепость и корону', () => {
  const images = loadAll(tower);
  assert.equal(crownLift(), 0.5, 'до prepare крепости нет — корона на запасной высоте');
  tower.prepare(images);
  for (const t of TONES) {
    assert.equal(sprites[t], images[`towerBlock_${t}`], `тон ${t}`);
    assert.equal(sprites[`${t}Cross`], images[`towerBlock_${t}_cross`], `тон ${t} поперёк`);
  }
  // Высота короны над крышей считается по силуэту крепости — значит, якорь
  // крепости найден по настоящей картинке и корона не на запасной высоте.
  const lift = crownLift();
  assert.ok(Number.isFinite(lift) && lift > 0.5, `корона на ${lift}`);
});
