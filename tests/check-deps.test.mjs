// Проверки сборки без нужного Python-пакета (бэклог 95).
//
// check-asset.py (Pillow) и check-glyphs.py (fontTools) стоят первыми шагами
// `npm run build`. На свежей машине без пакета сборка падала трассировкой
// Python, из которой не понять, что делать. Теперь скрипт печатает одну
// строку — какой пакет и как поставить — и выходит с кодом 1. Отсутствие
// пакета подделывается так: `sys.modules[имя] = None` — импорт падает
// с ModuleNotFoundError, как без пакета. Рабочее дерево не трогается.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PY = process.env.PYTHON || 'python3';

// запускает скрипт как __main__ с «вырезанным» пакетом
function runWithout(pkg, script, args = []) {
  const tools = join(root, 'tools');
  const code = [
    'import sys, runpy',
    `sys.modules[${JSON.stringify(pkg)}] = None`,
    `sys.path.insert(0, ${JSON.stringify(tools)})`,
    `sys.argv = ${JSON.stringify([script, ...args])}`,
    `runpy.run_path(${JSON.stringify(join(tools, script))}, run_name='__main__')`,
  ].join('\n');
  const r = spawnSync(PY, ['-B', '-c', code], { encoding: 'utf8' });
  return { status: r.status, out: r.stdout, err: r.stderr };
}

test('check-glyphs без fontTools — одна строка с подсказкой, код 1', () => {
  const r = runWithout('fontTools', 'check-glyphs.py');
  assert.equal(r.status, 1);
  assert.equal(r.err, 'check-glyphs: нет пакета fontTools — поставь: python3 -m pip install fonttools\n');
  assert.equal(r.out, '');
});

test('check-asset без Pillow — одна строка с подсказкой, код 1', () => {
  const r = runWithout('PIL', 'check-asset.py', ['--all']);
  assert.equal(r.status, 1);
  assert.equal(r.err, 'check-asset: нет пакета Pillow — поставь: python3 -m pip install pillow\n');
  assert.equal(r.out, '');
});
