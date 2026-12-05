// Тесты проверки строк при сборке (`tools/check-strings.mjs`, бэклог 88).
//
// check-strings стоит в `npm run build`: если экран зовёт `str('ключ')`, а
// ключа нет в EN, `t()` бросит ошибку уже в браузере — на экране 1 это
// случается при загрузке модуля, и игра не стартует вовсе. Сам скрипт до
// сих пор не проверялся. Здесь он запускается на выдуманном словаре и
// выдуманных экранах во временной папке (скрипт ищет корень от своего
// файла), рабочее дерево не трогается.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// dicts — { lang: { key: text } }, files — { путь от src/: текст },
// scaffold — текст tools/new-minigame.mjs (по умолчанию без вызовов словаря)
function check(dicts, files, scaffold = '// заготовка\n') {
  const dir = mkdtempSync(join(tmpdir(), 'check-strings-'));
  try {
    cpSync(join(root, 'tools/check-strings.mjs'), join(dir, 'tools/check-strings.mjs'));
    writeFileSync(join(dir, 'tools/new-minigame.mjs'), scaffold);
    mkdirSync(join(dir, 'src/data'), { recursive: true });
    writeFileSync(join(dir, 'src/data/strings.js'),
      `export const DICTS = ${JSON.stringify(dicts)};\nexport function t(k) { return DICTS.en[k]; }\n`);
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, 'src', path)), { recursive: true });
      writeFileSync(join(dir, 'src', path), text);
    }
    const r = spawnSync(process.execPath, [join(dir, 'tools/check-strings.mjs')], { encoding: 'utf8' });
    return { status: r.status, out: r.stdout, err: r.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const EN = { 'q.title': 'Ask', 'p.share': 'SHARE' };
const screen = (body) => `import { t as str } from '../data/strings.js';\n${body}\n`;

test('check-strings: все ключи есть в EN — сборка идёт дальше', () => {
  const r = check({ en: EN }, { 'screens/q.js': screen("str('q.title');\nstr(\"p.share\");") });
  assert.equal(r.status, 0, r.err);
  assert.match(r.out, /вызовов 2, ключей в EN 2, в порядке 2 из 2/);
});

test('check-strings: ключа нет в EN — сборка падает, назван файл, строка и ключ', () => {
  const r = check({ en: EN }, { 'screens/q.js': screen("str('q.title');\nstr('q.missing');") });
  assert.equal(r.status, 1);
  assert.match(r.err, /src\/screens\/q\.js:3: нет строки «q\.missing» в EN/);
  assert.match(r.out, /в порядке 1 из 2/);
});

test('check-strings: ключ, собранный в рантайме, — тоже ошибка', () => {
  const r = check({ en: EN }, { 'screens/q.js': screen("const k = 'q.title';\nstr(k);\nstr('q.' + 'title');") });
  assert.equal(r.status, 1);
  assert.equal(r.err.match(/ключ не строкой/g)?.length, 2, r.err);
});

test('check-strings: имя без псевдонима — `t(...)` тоже проверяется', () => {
  const r = check({ en: EN }, { 'core/x.js': "import { t } from './../data/strings.js';\nt('nope');\n" });
  assert.equal(r.status, 1);
  assert.match(r.err, /src\/core\/x\.js:2: нет строки «nope» в EN/);
});

test('check-strings: вызовы в мини-игре на глубине папок находятся', () => {
  const r = check({ en: EN }, {
    'minigames/tower/release.js': "import { t as str } from '../../data/strings.js';\nstr('tower.hold');\n",
  });
  assert.equal(r.status, 1);
  assert.match(r.err, /minigames\/tower\/release\.js:2: нет строки «tower\.hold»/);
});

test('check-strings: файл без импорта словаря не проверяется (чужие t() — не наши)', () => {
  const r = check({ en: EN }, { 'core/ease.js': "const t = (x) => x;\nt(0.5);\nt('anything');\n" });
  assert.equal(r.status, 0, r.err);
  assert.match(r.out, /вызовов 0/);
});

test('check-strings: obj.str(…) и mystr(…) — не вызовы словаря', () => {
  const r = check({ en: EN }, { 'screens/q.js': screen("ctx.str('x');\nmystr('y');\nstr('q.title');") });
  assert.equal(r.status, 0, r.err);
  assert.match(r.out, /вызовов 1/);
});

test('check-strings: заготовка мини-игры проверяется как ещё один файл сцены', () => {
  const r = check({ en: EN }, {}, "import { t as str } from '../../data/strings.js';\nstr('scaffold.hint');\n");
  assert.equal(r.status, 1);
  assert.match(r.err, /tools\/new-minigame\.mjs:2: нет строки «scaffold\.hint»/);
});

test('check-strings: лишние и непереведённые ключи — предупреждение, сборку не роняют', () => {
  const r = check(
    { en: EN, ru: { 'q.title': 'Спроси', 'q.extra': 'лишний' } },
    { 'screens/q.js': screen("str('q.title');") },
  );
  assert.equal(r.status, 0, r.err);
  assert.match(r.err, /«p\.share» в EN никто не зовёт/);
  assert.match(r.err, /ru: «q\.extra» нет в EN/);
  assert.match(r.err, /ru: без перевода 1 \(p\.share\), берётся EN/);
});

test('check-strings: настоящие строки проекта проходят', () => {
  const r = spawnSync(process.execPath, [join(root, 'tools/check-strings.mjs')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /в порядке (\d+) из \1/);
});
