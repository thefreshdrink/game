// Тесты напоминания о длинных модулях (`tools/check-size.mjs`, бэклог 89).
//
// check-size стоит в `npm run build` и печатает файлы src/ и tools/ длиннее
// порога (правило CLAUDE.md «файл больше ~400 строк — повод разделить»).
// Сборку он не роняет — это напоминание. Сам скрипт до сих пор не
// проверялся: если он перестанет видеть файлы или ошибётся в счёте строк,
// напоминание молча пропадёт. Здесь он запускается на выдуманных файлах во
// временной папке (скрипт ищет корень от своего файла), рабочее дерево не
// трогается.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// files — { путь от корня: текст }; args — аргументы скрипта
function check(files, args = []) {
  const dir = mkdtempSync(join(tmpdir(), 'check-size-'));
  try {
    mkdirSync(join(dir, 'src'), { recursive: true });
    cpSync(join(root, 'tools/check-size.mjs'), join(dir, 'tools/check-size.mjs'));
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    const r = spawnSync(process.execPath, [join(dir, 'tools/check-size.mjs'), ...args], { encoding: 'utf8' });
    return { status: r.status, out: r.stdout, err: r.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// n строк, с переводом строки в конце или без
const lines = (n, tail = true) => Array.from({ length: n }, (_, i) => `// ${i}`).join('\n') + (tail ? '\n' : '');

test('check-size: все файлы короче порога — пишет «нет» и пять ближайших', () => {
  const files = {};
  for (let i = 1; i <= 7; i++) files[`src/m${i}.js`] = lines(i * 10);
  const r = check(files);
  assert.equal(r.status, 0, r.err);
  assert.equal(r.err, '');
  // check-size.mjs сам лежит в tools/ и тоже считается (42 строки)
  assert.match(r.out, /файлов длиннее 400 строк нет; ближе всех src\/m7\.js \(70\), src\/m6\.js \(60\), src\/m5\.js \(50\), tools\/check-size\.mjs \(\d+\), src\/m4\.js \(40\)\n$/);
});

test('check-size: файл длиннее порога — напоминание, но сборка не падает', () => {
  const r = check({ 'src/big.js': lines(401), 'src/ok.js': lines(400) });
  assert.equal(r.status, 0);
  assert.match(r.err, /длиннее 400 строк — повод разделить/);
  assert.match(r.err, /  src\/big\.js: 401\n/);
  assert.doesNotMatch(r.err, /ok\.js/, 'ровно 400 — ещё не повод');
  assert.equal(r.out, '');
});

test('check-size: перевод строки в конце не добавляет строку', () => {
  const r = check({ 'src/a.js': lines(401, true), 'src/b.js': lines(401, false), 'src/c.js': lines(400, false) });
  assert.match(r.err, /src\/a\.js: 401/);
  assert.match(r.err, /src\/b\.js: 401/);
  assert.doesNotMatch(r.err, /c\.js/);
});

test('check-size: длинные — от самого длинного, видны и папки в глубине, и tools/', () => {
  const r = check({
    'src/minigames/fool/leap/world.js': lines(450),
    'src/screens/deck.js': lines(520),
    'tools/loop.mjs': lines(410),
  });
  const listed = r.err.split('\n').filter((s) => s.startsWith('  ')).map((s) => s.trim());
  assert.deepEqual(listed, ['src/screens/deck.js: 520', 'src/minigames/fool/leap/world.js: 450', 'tools/loop.mjs: 410']);
});

test('check-size: считаются только .js и .mjs', () => {
  const r = check({
    'src/data.json': lines(900),
    'tools/script.py': lines(900),
    'src/style.css': lines(900),
    'src/types.ts': lines(900),
  });
  assert.equal(r.err, '');
  assert.match(r.out, /нет/);
});

test('check-size: порог меняется аргументом', () => {
  const r = check({ 'src/a.js': lines(120), 'src/b.js': lines(80) }, ['100']);
  assert.match(r.err, /длиннее 100 строк/);
  assert.match(r.err, /src\/a\.js: 120/);
  assert.doesNotMatch(r.err, /b\.js/);
});

test('check-size: настоящий проект — скрипт отрабатывает без ошибки', () => {
  const r = spawnSync(process.execPath, [join(root, 'tools/check-size.mjs')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout + r.stderr, /^check-size: /);
});

// Строка CLAUDE.md про размер модулей (бэклог 102). Там вписано руками:
// «Сейчас за границей никого; ближе всех `fool/fallScene.js` (382)». Число
// и имя расходятся с делом, как только кто-то правит самый длинный файл, —
// как число вопросов в карте документов (бэклог 101). Тест считает строки
// так же, как check-size, по src/ и tools/ (.js/.mjs) и сверяет: за
// границей 400 никого (если CLAUDE.md так говорит), названный файл —
// самый длинный, и число строк у него то же.
test('CLAUDE.md верно называет самый длинный модуль', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { relative } = await import('node:path');
  const claude = readFileSync(join(root, 'CLAUDE.md'), 'utf8').replace(/\s+/g, ' ');
  const m = claude.match(/ближе всех `([^`]+)` \((\d+)\)/);
  assert.ok(m, 'в CLAUDE.md нет «ближе всех `файл` (число)»');
  const [, name, said] = m;

  const sizes = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.m?js$/.test(e.name)) {
        const t = readFileSync(p, 'utf8');
        sizes.push([relative(root, p), t.split('\n').length - (t.endsWith('\n') ? 1 : 0)]);
      }
    }
  };
  walk(join(root, 'src'));
  walk(join(root, 'tools'));
  sizes.sort((a, b) => b[1] - a[1]);

  if (claude.includes('за границей никого')) {
    const over = sizes.filter(([, n]) => n > 400).map(([f, n]) => `${f} (${n})`);
    assert.deepEqual(over, [], 'CLAUDE.md говорит «за границей никого»');
  }
  const [top, n] = sizes.find(([, k]) => k <= 400);
  assert.ok(top.endsWith(name), `CLAUDE.md называет ${name}, самый длинный — ${top} (${n})`);
  assert.equal(Number(said), n, `у ${top} в CLAUDE.md ${said} строк, на деле ${n}`);
});
