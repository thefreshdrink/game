// Тесты конвейера портрета карты (`tools/new-card.py`, бэклог 93).
//
// Шаг 2 из «новая карта — три шага» (CLAUDE.md): скачанный PNG генератора →
// `public/assets/card/<id>_on_the_card.png` в зерне ×4, прошедший
// `check-asset.py`. До сих пор у скрипта был только `--selftest` (готовые
// портреты из игры не меняются при повторном прогоне), а снятие апскейла,
// альфа, инверсия, снап в палитру, добор акцента, кроп, окно карты, лист
// выбора и защита от перезаписи не проверялись. Здесь скрипт, палитра и
// проверка картинок копируются во временную папку (корень скрипт ищет от
// своего файла), картинки рисует Pillow по описанию из теста, рабочее дерево
// не трогается.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PY = process.env.PYTHON || 'python3';

// Символ — цвет RGBA. Буквы в верхнем регистре — «как скачано»: не из
// палитры или полупрозрачные, скрипт должен их привести.
const KEY = {
  '.': [0, 0, 0, 0],
  k: [0, 0, 0, 255], // #000000 тело
  w: [255, 255, 255, 255], // #FFFFFF контур
  g: [184, 184, 184, 255], // #B8B8B8
  d: [74, 74, 74, 255], // #4A4A4A
  o: [235, 163, 49, 255], // #EBA331 акцент
  s: [176, 122, 28, 255], // #B07A1C тень золота
  W: [250, 247, 252, 255], // почти белый → w
  G: [190, 180, 186, 255], // почти #B8B8B8 → g
  O: [240, 160, 60, 255], // почти акцент → o
  H: [255, 255, 255, 128], // полупрозрачный, a ≥ 128 → непрозрачный w
  h: [255, 255, 255, 127], // полупрозрачный, a < 128 → прозрачный
};
const BACK = Object.fromEntries(
  ['.', 'k', 'w', 'g', 'd', 'o', 's'].map((c) => [KEY[c].join(','), c]),
);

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

// Картинка → [ширина, высота, строки арт-пикселей]; grain — шаг выборки.
// Цвет не из BACK — '?', значит скрипт оставил чужой цвет.
const READ = `
import json, sys
from PIL import Image
path, grain = sys.argv[1], int(sys.argv[2])
im = Image.open(path).convert('RGBA')
px = im.load()
rows = [[','.join(map(str, px[x, y] if px[x, y][3] else (0, 0, 0, 0)))
         for x in range(0, im.width, grain)] for y in range(0, im.height, grain)]
print(json.dumps([im.width, im.height, rows]))
`;

function draw(dir, images) {
  const specs = Object.entries(images).map(([name, img]) => [join(dir, name), img.rows, img.scale ?? 1]);
  const r = spawnSync(PY, ['-B', '-c', DRAW], { input: JSON.stringify([KEY, specs]), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
}

function read(path, grain = 4) {
  const r = spawnSync(PY, ['-B', '-c', READ, path, String(grain)], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const [w, h, rows] = JSON.parse(r.stdout);
  return { w, h, rows: rows.map((row) => row.map((c) => BACK[c] ?? '?').join('')) };
}

// Временный проект: tools/ с тремя скриптами, пустая папка портретов,
// cards.js с записью hermit. Возвращает функцию запуска и пути.
function project(images = {}, { cards = "export const CARDS = [{ id: 'hermit' }];\n" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'new-card-'));
  for (const f of ['new-card.py', 'check-asset.py', 'palette.py']) cpSync(join(root, 'tools', f), join(dir, 'tools', f));
  mkdirSync(join(dir, 'public/assets/card'), { recursive: true });
  mkdirSync(join(dir, 'src/data'), { recursive: true });
  writeFileSync(join(dir, 'src/data/cards.js'), cards);
  draw(dir, images);
  const run = (...args) => {
    const r = spawnSync(PY, ['-B', join(dir, 'tools/new-card.py'), ...args.map((a) => (a.endsWith('.png') ? join(dir, a) : a))], {
      encoding: 'utf8',
      cwd: dir,
    });
    return { status: r.status, out: r.stdout + r.stderr };
  };
  const portrait = (id = 'hermit') => join(dir, 'public/assets/card', `${id}_on_the_card.png`);
  return { dir, run, portrait, done: () => rmSync(dir, { recursive: true, force: true }) };
}

// Фигура 4×6 арт-пикселей: контур, тело, вторая линия, акцент сверху.
const FIG = ['wwww', 'wowo', 'wkkw', 'wggw', 'wkkw', 'wwww'];

test('чистый вход ×1 → портрет ×4 в public/assets/card, проверка пройдена', () => {
  const p = project({ 'a.png': { rows: FIG } });
  try {
    const r = p.run('hermit', 'a.png');
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /вход ×1 → 4×6 арт-px → 16×24/);
    assert.match(r.out, /готово: public\/assets\/card\/hermit_on_the_card\.png/);
    const out = read(p.portrait());
    assert.deepEqual([out.w, out.h], [16, 24]);
    assert.deepEqual(out.rows, FIG);
    // зерно ровно ×4: внутри блока все пиксели одинаковые
    assert.deepEqual(read(p.portrait(), 1).rows.filter((_, y) => y % 4 === 0).map((r) => r.replace(/(.)\1{3}/g, '$1')), FIG);
  } finally {
    p.done();
  }
});

test('апскейл генератора снимается: вход ×3 и ×8 дают тот же портрет, что ×1', () => {
  const p = project({ 'x3.png': { rows: FIG, scale: 3 }, 'x8.png': { rows: FIG, scale: 8 } });
  try {
    let r = p.run('hermit', 'x3.png');
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /вход ×3 → 4×6 арт-px → 16×24/);
    assert.deepEqual(read(p.portrait()).rows, FIG);
    r = p.run('hermit', 'x8.png', '--force');
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /вход ×8 → 4×6 арт-px/);
    assert.deepEqual(read(p.portrait()).rows, FIG);
  } finally {
    p.done();
  }
});

test('альфа только 0/255: a ≥ 128 — непрозрачный, a < 128 — прозрачный', () => {
  const p = project({ 'a.png': { rows: ['wwww', 'wHhw', 'wkkw', 'wwww'] } });
  try {
    assert.equal(p.run('hermit', 'a.png').status, 0);
    assert.deepEqual(read(p.portrait()).rows, ['wwww', 'ww.w', 'wkkw', 'wwww']);
  } finally {
    p.done();
  }
});

test('цвета генератора приводятся к ближайшему из палитры, почти-акцент становится акцентом', () => {
  const p = project({ 'a.png': { rows: ['WWWW', 'WOOW', 'WkkW', 'WGGW', 'WWWW', 'WWWW'] } });
  try {
    assert.equal(p.run('hermit', 'a.png').status, 0);
    assert.deepEqual(read(p.portrait()).rows, ['wwww', 'woow', 'wkkw', 'wggw', 'wwww', 'wwww']);
  } finally {
    p.done();
  }
});

test('--invert: светлое тело → тёмное, акцент не трогается', () => {
  const p = project({ 'a.png': { rows: FIG } });
  try {
    assert.equal(p.run('hermit', 'a.png', '--invert').status, 0);
    // белый ↔ чёрный, #B8B8B8 → (71,71,71) → #4A4A4A, акцент на месте
    assert.deepEqual(read(p.portrait()).rows, ['kkkk', 'koko', 'kwwk', 'kddk', 'kwwk', 'kkkk']);
  } finally {
    p.done();
  }
});

test('--accent-above добирает акцент из самого светлого сверху, только если акцента нет', () => {
  const noAccent = ['gggg', 'gwgg', 'gkkg', 'gkkg', 'gkwg', 'gggg'];
  const p = project({ 'a.png': { rows: noAccent }, 'b.png': { rows: FIG } });
  try {
    // верхняя половина: самое светлое — белый пиксель во второй строке
    assert.equal(p.run('hermit', 'a.png', '--accent-above', '0.5').status, 0);
    assert.deepEqual(read(p.portrait()).rows, ['gggg', 'gogg', 'gkkg', 'gkkg', 'gkwg', 'gggg']);
    // без флага — акцента нет вовсе
    assert.equal(p.run('hermit', 'a.png', '--force').status, 0);
    assert.deepEqual(read(p.portrait()).rows, noAccent);
    // акцент уже есть — белый сверху не перекрашивается
    assert.equal(p.run('hermit', 'b.png', '--accent-above', '1', '--force').status, 0);
    assert.deepEqual(read(p.portrait()).rows, FIG);
  } finally {
    p.done();
  }
});

test('--no-accent убирает акцент из палитры снапа', () => {
  const p = project({ 'a.png': { rows: FIG } });
  try {
    assert.equal(p.run('hermit', 'a.png', '--no-accent').status, 0);
    const rows = read(p.portrait()).rows;
    assert.ok(!rows.join('').includes('o'), rows.join('\n'));
    // ближайший к акценту без него — тень золота #B07A1C
    assert.deepEqual(rows, ['wwww', 'wsws', 'wkkw', 'wggw', 'wkkw', 'wwww']);
  } finally {
    p.done();
  }
});

test('кроп по силуэту и чётные размеры: поля срезаются, нечётная сторона добирается прозрачным', () => {
  const p = project({ 'a.png': { rows: ['......', '.www..', '.wow..', '.www..', '......', '......'] } });
  try {
    const r = p.run('hermit', 'a.png');
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /→ 4×4 арт-px → 16×16/);
    assert.deepEqual(read(p.portrait()).rows, ['www.', 'wow.', 'www.', '....']);
  } finally {
    p.done();
  }
});

test('портрет больше окна карты 188×212 не пишется', () => {
  // одна чёрная точка в углу, иначе однотонный прямоугольник скрипт примет
  // за апскейл и сожмёт
  const box = (w, h) => Array.from({ length: h }, (_, y) => (y ? 'w'.repeat(w) : 'wk' + 'w'.repeat(w - 2)));
  const wide = box(48, 4); // 48 арт-px → 192 > 188
  const tall = box(2, 54); // 54 арт-px → 216 > 212
  const odd = box(47, 53); // 47×53 добирается до 48×54 → 192×216
  const p = project({ 'wide.png': { rows: wide }, 'tall.png': { rows: tall }, 'odd.png': { rows: odd }, 'max.png': { rows: box(46, 52) } });
  try {
    for (const f of ['wide.png', 'tall.png']) {
      const r = p.run('hermit', f);
      assert.equal(r.status, 1, r.out);
      assert.match(r.out, /не влезает в окно 188×212/);
      assert.ok(!existsSync(p.portrait()));
    }
    // нечётные 47×53 добираются до 48×54 → 192×216: не влезает,
    // подсказка называет настоящий предел 46×52
    let r = p.run('hermit', 'odd.png');
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /192×216 не влезает/);
    assert.match(r.out, /фигура больше 46×52 арт-px/);
    r = p.run('hermit', 'max.png');
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /→ 46×52 арт-px → 184×208/);
  } finally {
    p.done();
  }
});

test('готовый портрет без --force не перезаписывается, с --force — заменяется', () => {
  const p = project({ 'a.png': { rows: FIG }, 'b.png': { rows: ['wwww', 'wkkw', 'wkkw', 'wwww'] } });
  try {
    assert.equal(p.run('hermit', 'a.png').status, 0);
    const before = readFileSync(p.portrait());
    const r = p.run('hermit', 'b.png');
    assert.equal(r.status, 1);
    assert.match(r.out, /уже есть — заменить: --force/);
    assert.deepEqual(readFileSync(p.portrait()), before);
    assert.equal(p.run('hermit', 'b.png', '--force').status, 0);
    assert.deepEqual(read(p.portrait()).rows, ['wwww', 'wkkw', 'wkkw', 'wwww']);
  } finally {
    p.done();
  }
});

test('несколько PNG без --pick — контактный лист, портрет не пишется; --pick N берёт N-й', () => {
  const B = ['wwww', 'wkkw', 'wkkw', 'wwww'];
  const p = project({ 'a.png': { rows: FIG }, 'b.png': { rows: B, scale: 2 } });
  try {
    let r = p.run('hermit', 'a.png', 'b.png');
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /лист: art-source\/wip\/hermit_grid\.png/);
    const sheet = join(p.dir, 'art-source/wip/hermit_grid.png');
    assert.ok(existsSync(sheet));
    // две ячейки 188×212 с полями 16 и подписью
    const s = read(sheet, 16);
    assert.deepEqual([s.w, s.h], [16 + 2 * (188 + 16), 212 + 2 * 16 + 20]);
    assert.ok(!existsSync(p.portrait()));

    r = p.run('hermit', 'a.png', 'b.png', '--pick', '2');
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(read(p.portrait()).rows, B);

    // номер вне 1..N — понятная ошибка, а не падение Python или молчаливый лист
    for (const n of ['0', '3', '-1']) {
      r = p.run('hermit', 'a.png', 'b.png', '--pick', n, '--force');
      assert.equal(r.status, 2, r.out);
      assert.match(r.out, /номер от 1 до 2/);
      assert.doesNotMatch(r.out, /Traceback/);
    }
  } finally {
    p.done();
  }
});

test('нет записи карты в cards.js — портрет пишется, но с напоминанием про тексты', () => {
  const p = project({ 'a.png': { rows: FIG } });
  try {
    let r = p.run('hermit', 'a.png');
    assert.equal(r.status, 0);
    assert.doesNotMatch(r.out, /записи hermit/);
    r = p.run('star', 'a.png');
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /записи star в src\/data\/cards\.js нет/);
    assert.ok(existsSync(p.portrait('star')));
  } finally {
    p.done();
  }
});

test('без id или без PNG — ошибка с подсказкой', () => {
  const p = project();
  try {
    for (const args of [[], ['hermit']]) {
      const r = p.run(...args);
      assert.equal(r.status, 2, r.out);
      assert.match(r.out, /нужны id карты и хотя бы один PNG/);
    }
  } finally {
    p.done();
  }
});

test('--selftest: портреты из игры, прогнанные заново, не меняются', () => {
  const r = spawnSync(PY, ['-B', join(root, 'tools/new-card.py'), '--selftest'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /SELFTEST PASS/);
});
