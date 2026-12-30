// Файлы палитры для редакторов собираются из tools/palette.py (бэклог 108).
//
// Архивного `tarot-journey.hex` в репозитории нет (решение 2026-10-15), а
// docs/design-system.md и docs/pixel-assets-howto.md велят импортировать
// палитру в Aseprite / Pixelorama. Теперь файл даёт
// `palette.py --hexfile` / `--gpl`. Тест: в обоих файлах ровно канон
// (14 цветов, без исключений камня), формат читается редакторами,
// документы называют команду, а не мёртвый путь. Пишет только во временную
// папку.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PY = process.env.PYTHON || 'python3';

function run(...args) {
  const r = spawnSync(PY, ['tools/palette.py', ...args], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return r.stdout;
}

const canon = () => run('--hex').trim().split(/\s+/).map((h) => h.toUpperCase()).sort();

function withTmp(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'palette-'));
  try { return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('--hexfile: по цвету на строку без решётки, ровно канон', () => withTmp((dir) => {
  const p = join(dir, 'p.hex');
  run('--hexfile', p);
  const lines = readFileSync(p, 'utf8').trim().split('\n');
  for (const l of lines) assert.match(l, /^[0-9a-f]{6}$/);
  const got = lines.map((l) => '#' + l.toUpperCase()).sort();
  assert.deepEqual(got, canon());
  assert.equal(got.length, 14);
  assert.ok(!got.includes('#232323') && !got.includes('#A0A0A0'), 'исключения камня не в общей палитре');
}));

test('--gpl: заголовок GIMP Palette и ровно канон', () => withTmp((dir) => {
  const p = join(dir, 'p.gpl');
  run('--gpl', p);
  const lines = readFileSync(p, 'utf8').trim().split('\n');
  assert.equal(lines[0], 'GIMP Palette');
  const rows = lines.filter((l) => /^\s*\d+\s+\d+\s+\d+/.test(l));
  const got = rows.map((l) => {
    const [r, g, b] = l.trim().split(/\s+/).map(Number);
    const hex = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
    assert.ok(l.includes(hex), `имя строки совпадает с числами: ${l}`);
    return hex;
  }).sort();
  assert.deepEqual(got, canon());
}));

test('документы называют команду palette.py, а не мёртвый путь', () => {
  for (const f of ['docs/design-system.md', 'docs/pixel-assets-howto.md']) {
    const text = readFileSync(join(root, f), 'utf8');
    assert.ok(!text.includes('../design-system/tarot-journey.hex'), `${f}: путь в архив`);
    assert.ok(text.includes('palette.py --hexfile'), `${f}: нет команды --hexfile`);
  }
});
