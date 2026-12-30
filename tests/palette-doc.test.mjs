// Палитра в .claude/rules/art.md и в tools/palette.py — одна и та же (бэклог 104).
//
// Канон палитры — таблица в разделе «Визуал» .claude/rules/art.md. Проверки сборки
// (check-colors, check-asset, iso-block, new-card) берут цвета не из неё, а
// из `tools/palette.py` — «если таблица меняется, правится этот файл». Если
// поправить одно и забыть другое, сборка начнёт пропускать цвет, которого в
// каноне нет, или ронять тот, что в нём есть. Тест сверяет:
// таблица = канон palette.py; исключения из текста раздела = исключения
// palette.py; цвета, объявленные устаревшими, в палитру не вернулись.
// Рабочее дерево не трогается, palette.py только импортируется.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PY = process.env.PYTHON || 'python3';

// Раздел «## Визуал» до следующего заголовка второго уровня.
function visualSection() {
  const text = readFileSync(join(root, '.claude/rules/art.md'), 'utf8');
  const start = text.indexOf('\n## Визуал');
  assert.ok(start >= 0, 'в .claude/rules/art.md нет раздела «## Визуал»');
  const end = text.indexOf('\n## ', start + 1);
  return text.slice(start, end < 0 ? undefined : end);
}

// Все 6-значные hex в строке; в таблице градации пустоты записаны одной
// ячейкой и без решётки у второго и дальше: `#161616 1C1C1C 212121 …`.
function hexes(line, { bare = false } = {}) {
  const re = bare ? /#?\b[0-9A-Fa-f]{6}\b/g : /#[0-9A-Fa-f]{6}\b/g;
  return (line.match(re) || []).map((h) => '#' + h.replace('#', '').toUpperCase());
}

function palettePy() {
  const code = [
    'import sys; sys.path.insert(0, "tools")',
    'from palette import CANON, EXCEPTIONS',
    'f = lambda s: " ".join(sorted("#%02X%02X%02X" % c for c in s))',
    'print(f(CANON)); print(f(EXCEPTIONS))',
  ].join('\n');
  const r = spawnSync(PY, ['-c', code], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const [canon, exceptions] = r.stdout.trim().split('\n').map((l) => l.split(' ').filter(Boolean));
  return { canon, exceptions };
}

const sorted = (xs) => [...new Set(xs)].sort();

test('таблица палитры в правилах графики = канон tools/palette.py', () => {
  const rows = visualSection().split('\n').filter((l) => l.startsWith('|') && !/^\|\s*-/.test(l));
  // Строка заголовка «| роль | hex |» цветов не содержит — отфильтруется сама.
  const table = sorted(rows.flatMap((l) => {
    const cell = l.split('|')[2] || '';
    return hexes(cell, { bare: true });
  }));
  assert.ok(table.length >= 10, `в таблице найдено всего ${table.length} цветов — разметка поменялась?`);
  assert.deepEqual(table, palettePy().canon);
});

test('исключения из текста правил графики = исключения tools/palette.py', () => {
  // Абзацы «Исключение, принятое сознательно: … несёт `#232323` и `#A0A0A0`
  // … `#232323` разрешён и в кладке Башни». Золото Башни (#B07A1C) — тоже
  // «исключение», но оно уже в таблице, то есть в каноне. Абзац про
  // устаревшие цвета тоже говорит «исключение» — его не берём.
  const paras = visualSection().split('\n\n')
    .filter((p) => /Исключени/.test(p) && !/устарели/i.test(p));
  assert.ok(paras.length > 0, 'не найден абзац с исключениями');
  const { canon, exceptions } = palettePy();
  const named = sorted(paras.flatMap((p) => hexes(p))).filter((h) => !canon.includes(h));
  assert.deepEqual(named, exceptions);
});

test('устаревшие цвета не вернулись в палитру', () => {
  const para = visualSection().split('\n\n').find((p) => /устарели/i.test(p));
  assert.ok(para, 'не найден абзац с устаревшими цветами');
  const old = hexes(para).filter((h) => h !== '#EBA331' && h !== '#B07A1C');
  assert.ok(old.length >= 3, `найдено ${old.length} устаревших — разметка поменялась?`);
  const { canon, exceptions } = palettePy();
  for (const h of old) assert.ok(![...canon, ...exceptions].includes(h), `${h} объявлен устаревшим, но есть в palette.py`);
});
