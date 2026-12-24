// Тесты проверки картинок (`tools/check-asset.py`, бэклог 92).
//
// `check-asset.py --all` стоит первым шагом в `npm run build` и роняет
// сборку, если в public/assets лежит PNG не по канону: цвет вне палитры,
// полупрозрачный пиксель, нечётный размер, лишнее увеличение, портрет карты
// не в зерне ×4, миксели. Сам скрипт до сих пор не проверялся — последний
// из проверок сборки (87–91 закрыли остальные). Здесь он запускается во
// временной папке (корень ищется от файла скрипта, палитра берётся рядом),
// картинки рисуются Pillow по описанию из теста, рабочее дерево не
// трогается.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PY = process.env.PYTHON || 'python3';

// Картинка описывается строками арт-пикселей: символ — цвет из KEY,
// scale — во сколько раз увеличить (каждый символ — блок scale×scale).
const KEY = {
  '.': [0, 0, 0, 0],
  k: [0, 0, 0, 255],
  w: [255, 255, 255, 255],
  g: [184, 184, 184, 255],
  d: [74, 74, 74, 255],
  o: [235, 163, 49, 255],
  p: [219, 83, 253, 255], // старый пурпур — вне палитры
  h: [255, 255, 255, 128], // полупрозрачный белый
};

const DRAW = `
import json, sys
from PIL import Image
key, specs = json.loads(sys.stdin.read())
for path, rows, scale in specs:
    h, w = len(rows), len(rows[0])
    im = Image.new('RGBA', (w * scale, h * scale))
    px = im.load()
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            for dy in range(scale):
                for dx in range(scale):
                    px[x * scale + dx, y * scale + dy] = tuple(key[ch])
    im.save(path)
`;

// Чистый спрайт 4×4 арт-пикселя: контур, тело, акцент, без одиночек.
const CLEAN = ['wwww', 'wkkw', 'wkkw', 'wwoo'];

function draw(dir, images) {
  const specs = Object.entries(images).map(([path, img]) => {
    const full = join(dir, path);
    mkdirSync(dirname(full), { recursive: true });
    return [full, img.rows, img.scale ?? 1];
  });
  const r = spawnSync(PY, ['-B', '-c', DRAW], { input: JSON.stringify([KEY, specs]), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
}

// images — { путь от корня: { rows, scale } }, extra — { путь: текст }
function run(args, images = {}, extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'check-asset-'));
  try {
    for (const f of ['check-asset.py', 'palette.py']) cpSync(join(root, 'tools', f), join(dir, 'tools', f));
    mkdirSync(join(dir, 'public/assets'), { recursive: true });
    draw(dir, images);
    for (const [path, text] of Object.entries(extra)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    const r = spawnSync(PY, ['-B', join(dir, 'tools/check-asset.py'), ...args(dir)], { encoding: 'utf8', cwd: dir });
    return { status: r.status, out: r.stdout, err: r.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const all = (images, extra) => run(() => ['--all'], images, extra);
const A = 'public/assets/';

test('check-asset: чистый спрайт — сборка проходит, итог считает его', () => {
  const r = all({ [A + 'fool/hero.png']: { rows: CLEAN } });
  assert.equal(r.status, 0, r.out + r.err);
  assert.equal(r.err, '');
  assert.match(r.out, /✓ hero\.png \(4×4\) — палитра, альфа, сетка в порядке/);
  assert.match(r.out, /итого: 1 из 1 в порядке, 0 в исключениях/);
});

test('check-asset: цвет вне палитры — сборка падает, называет файл и цвет', () => {
  const r = all({
    [A + 'ok.png']: { rows: CLEAN },
    [A + 'bad.png']: { rows: ['wwww', 'wppw', 'wppw', 'wwww'] },
  });
  assert.equal(r.status, 1);
  assert.match(r.out, /✗ bad\.png \(4×4\)\n\s+1 цветов вне палитры: #DB53FD/);
  assert.match(r.out, /итого: 1 из 2 в порядке/);
  assert.match(r.out, /✗ public\/assets\/bad\.png$/m);
});

test('check-asset: полупрозрачный пиксель — брак', () => {
  const r = all({ [A + 'aa.png']: { rows: ['wwww', 'whhw', 'whhw', 'wwww'] } });
  assert.equal(r.status, 1);
  assert.match(r.out, /полупрозрачные пиксели \(альфа \[128\]\)/);
});

test('check-asset: нечётный размер — брак', () => {
  const r = all({ [A + 'odd.png']: { rows: ['www', 'wkw', 'www'] } });
  assert.equal(r.status, 1);
  assert.match(r.out, /нечётный размер 3×3/);
});

test('check-asset: увеличенная картинка вне card/ — брак, подсказывает нативный размер', () => {
  const r = all({ [A + 'tower/block.png']: { rows: CLEAN, scale: 2 } });
  assert.equal(r.status, 1);
  assert.match(r.out, /картинка увеличена ×2 — сохранить в нативном размере 4×4/);
});

test('check-asset: увеличенная рамка в card/ — проходит с примечанием', () => {
  const r = all({ [A + 'card/frame.png']: { rows: CLEAN, scale: 2 } });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /примечание: увеличена ×2 — так и задумано для рамок карты/);
});

test('check-asset: портрет карты — зерно ×4 проходит, ×2 и ×1 нет', () => {
  const ok = all({ [A + 'card/x_on_the_card.png']: { rows: CLEAN, scale: 4 } });
  assert.equal(ok.status, 0, ok.out);
  for (const scale of [2, 1]) {
    const r = all({ [A + 'card/x_on_the_card.png']: { rows: CLEAN, scale } });
    assert.equal(r.status, 1, `×${scale}: ${r.out}`);
    assert.match(r.out, new RegExp(`зерно портрета ×${scale}, нужно ×4`));
  }
});

test('check-asset: миксели — почти вся картинка блоками 2×2, один блок рваный', () => {
  // 10×10 блоков 2×2, в одном блоке пиксель другого цвета — 1% рваных.
  const rows = [];
  for (let y = 0; y < 20; y++) rows.push((y < 2 || y >= 18 ? 'w' : 'k').repeat(20));
  rows[9] = rows[9].slice(0, 9) + 'g' + rows[9].slice(10);
  const r = all({ [A + 'mix.png']: { rows } });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /миксели: 1\.0% блоков 2×2 рваные/);
});

test('check-asset: много одиночных пикселей — только примечание, не брак', () => {
  const r = all({ [A + 'dots.png']: { rows: ['wkwk', 'kwkw', 'wkwk', 'kwkw'] } });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /примечание: одиночных пикселей 16 \(100% фигуры\)/);
});

test('check-asset: файл из исключений не роняет сборку и стоит в итоге с ⚠', () => {
  const r = all({
    [A + 'card/fool_on_the_card.png']: { rows: CLEAN, scale: 1 }, // зерно ×1 — брак
    [A + 'ok.png']: { rows: CLEAN },
  });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /итого: 1 из 2 в порядке, 1 в исключениях/);
  assert.match(r.out, /⚠ card\/fool_on_the_card\.png — портрет Шута/);
  // тот же брак под другим именем исключением не считается
  const r2 = all({ [A + 'card/hero_on_the_card.png']: { rows: CLEAN, scale: 1 } });
  assert.equal(r2.status, 1);
});

test('check-asset: --all видит вложенные папки и имена с пробелами, не-PNG пропускает', () => {
  const r = all(
    { [A + 'a/b/c/deep.png']: { rows: CLEAN }, [A + 'Retro Diffusion/with space.png']: { rows: CLEAN } },
    { [A + 'notes.txt']: 'не картинка', [A + 'font.ttf']: 'x' },
  );
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /✓ deep\.png/);
  assert.match(r.out, /✓ with space\.png/);
  assert.match(r.out, /итого: 2 из 2 в порядке/);
});

test('check-asset: проверка отдельных файлов — код 1, если хоть один плохой', () => {
  const imgs = { [A + 'ok.png']: { rows: CLEAN }, [A + 'odd.png']: { rows: ['www', 'wkw', 'www'] } };
  assert.equal(run((d) => [join(d, A + 'ok.png')], imgs).status, 0);
  const r = run((d) => [join(d, A + 'ok.png'), join(d, A + 'odd.png')], imgs);
  assert.equal(r.status, 1);
  assert.match(r.out, /✓ ok\.png/); // проверяются все, не до первой ошибки
  assert.match(r.out, /✗ odd\.png/);
});

test('check-asset: без аргументов — справка и код 1', () => {
  const r = run(() => []);
  assert.equal(r.status, 1);
  assert.match(r.out, /Проверяет ассет на соответствие канону/);
});

test('check-asset: --diff — совпадение, разница с рамкой, разные размеры', () => {
  const imgs = {
    'a.png': { rows: CLEAN },
    'same.png': { rows: CLEAN },
    'b.png': { rows: ['wwww', 'wkkw', 'wkdw', 'wwoo'] },
    'big.png': { rows: CLEAN, scale: 2 },
  };
  const same = run((d) => ['--diff', join(d, 'a.png'), join(d, 'same.png')], imgs);
  assert.equal(same.status, 0);
  assert.match(same.out, /кадры совпадают до пикселя/);
  const diff = run((d) => ['--diff', join(d, 'a.png'), join(d, 'b.png'), '--out', join(d, 'd.png')], imgs);
  assert.equal(diff.status, 1);
  assert.match(diff.out, /отличается 1 px \(6\.25%\), область x 2…2, y 2…2/);
  const size = run((d) => ['--diff', join(d, 'a.png'), join(d, 'big.png')], imgs);
  assert.equal(size.status, 1);
  assert.match(size.out, /размеры разные/);
});

test('check-asset: настоящий проект проходит', () => {
  const r = spawnSync(PY, ['-B', join(root, 'tools/check-asset.py'), '--all'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /итого: \d+ из \d+ в порядке, 4 в исключениях/);
});
