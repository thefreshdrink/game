// Все скрипты в tools/ хотя бы разбираются (бэклог 107).
//
// Проверки сборки (check-*.py, check-*.mjs) запускает `npm run build`, но
// половина tools/ — арт-пайплайн (plate-fit.py, iso-block.py, cut-sprites.py,
// subset-kingdom.py и др.) и робот ночного прогона: их зовут руками, раз в
// несколько недель. Опечатка в таком скрипте жила бы до первого запуска,
// когда он нужен срочно. Тест только разбирает код — ничего не запускает,
// картинок и шрифтов не трогает, файлов не пишет (__pycache__ не появляется).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tools = join(root, 'tools');
const PY = process.env.PYTHON || 'python3';

const files = readdirSync(tools).sort();
const py = files.filter((f) => f.endsWith('.py'));
const js = files.filter((f) => f.endsWith('.mjs') || f.endsWith('.js'));

// ast.parse вместо py_compile: тот пишет __pycache__ рядом со скриптами
const PARSE = 'import ast,sys\nfor p in sys.argv[1:]:\n    ast.parse(open(p, encoding="utf-8").read(), p)';

test('в tools/ есть что проверять (защита от пустого прохода)', () => {
  assert.ok(py.length >= 15, `Python-скриптов ${py.length}, ждали не меньше 15`);
  assert.ok(js.length >= 5, `JS-скриптов ${js.length}, ждали не меньше 5`);
});

test('каждый tools/*.py разбирается Python', () => {
  for (const f of py) {
    const r = spawnSync(PY, ['-I', '-c', PARSE, join(tools, f)], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${f}: ${r.stderr.trim().split('\n').slice(-2).join(' ')}`);
  }
});

test('каждый tools/*.mjs разбирается node', () => {
  for (const f of js) {
    const r = spawnSync(process.execPath, ['--check', join(tools, f)], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${f}: ${r.stderr.trim().split('\n').slice(0, 3).join(' ')}`);
  }
});

test('проверка ловит сломанный файл (тест не зеленеет вхолостую)', () => {
  const bad = spawnSync(PY, ['-I', '-c', 'import ast; ast.parse("def f(:\\n  pass")'], { encoding: 'utf8' });
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /SyntaxError/);
  const dir = mkdtempSync(join(tmpdir(), 'tools-syntax-'));
  try {
    writeFileSync(join(dir, 'good.mjs'), 'const a = 1;\nexport default a;\n');
    writeFileSync(join(dir, 'bad.mjs'), 'const = 1;\n');
    const good = spawnSync(process.execPath, ['--check', join(dir, 'good.mjs')], { encoding: 'utf8' });
    assert.equal(good.status, 0, good.stderr);
    const badJs = spawnSync(process.execPath, ['--check', join(dir, 'bad.mjs')], { encoding: 'utf8' });
    assert.notEqual(badJs.status, 0);
    assert.match(badJs.stderr, /SyntaxError/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
