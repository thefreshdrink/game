// Python-пакеты сборки — в одном файле requirements.txt (бэклог 96).
//
// Проверки сборки на Python (check-asset.py, check-glyphs.py) и арт-скрипты
// в tools/ тянут сторонние пакеты. Раньше их список жил в двух workflow
// строкой `pip install pillow fonttools`, а свежая машина узнавала о нём
// только по ошибке. Теперь список один — requirements.txt, и тест следит,
// чтобы он не разошёлся с кодом и с CI.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PY = process.env.PYTHON || 'python3';

// имя модуля в import → имя пакета в pip
const PIP_NAME = { PIL: 'pillow', fontTools: 'fonttools' };

function requirements() {
  return readFileSync(join(root, 'requirements.txt'), 'utf8')
    .split('\n')
    .map((l) => l.replace(/#.*/, '').trim())
    .filter(Boolean)
    .map((l) => l.split(/[<>=!~ ;\[]/)[0].toLowerCase());
}

// верхние модули из import/from во всех tools/*.py
function toolImports() {
  const mods = new Set();
  for (const f of readdirSync(join(root, 'tools')).filter((n) => n.endsWith('.py'))) {
    for (const line of readFileSync(join(root, 'tools', f), 'utf8').split('\n')) {
      const from = line.match(/^\s*from\s+([A-Za-z_]\w*)/);
      const imp = line.match(/^\s*import\s+(.+)/);
      if (from) mods.add(from[1]);
      else if (imp) for (const part of imp[1].replace(/#.*/, '').split(',')) {
        const m = part.trim().match(/^([A-Za-z_]\w*)/);
        if (m) mods.add(m[1]);
      }
    }
  }
  return [...mods];
}

// модули стандартной библиотеки — у самого Python
function stdlib() {
  const r = spawnSync(PY, ['-c', 'import sys; print("\\n".join(sys.stdlib_module_names))'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return new Set(r.stdout.split('\n').filter(Boolean));
}

test('requirements.txt: каждый сторонний пакет из tools/*.py в списке', () => {
  const std = stdlib();
  const local = new Set(readdirSync(join(root, 'tools')).filter((n) => n.endsWith('.py')).map((n) => n.slice(0, -3)));
  const third = toolImports().filter((m) => !std.has(m) && !local.has(m));
  const req = new Set(requirements());
  const missing = third.filter((m) => !req.has((PIP_NAME[m] || m).toLowerCase()));
  assert.deepEqual(missing, [], `нет в requirements.txt: ${missing.join(', ')}`);
  assert.ok(third.includes('PIL') && third.includes('fontTools'), 'сканер импортов ослеп');
});

test('requirements.txt: лишних пакетов нет', () => {
  const used = new Set(toolImports().map((m) => (PIP_NAME[m] || m).toLowerCase()));
  const extra = requirements().filter((p) => !used.has(p));
  assert.deepEqual(extra, [], `в requirements.txt, но не импортируется: ${extra.join(', ')}`);
});

test('CI: оба workflow ставят пакеты из requirements.txt, а не своим списком', () => {
  for (const wf of ['check.yml', 'deploy.yml']) {
    const text = readFileSync(join(root, '.github', 'workflows', wf), 'utf8');
    const installs = text.split('\n').filter((l) => /pip install/.test(l) && !/^\s*#/.test(l));
    assert.ok(installs.length > 0, `${wf}: нет установки Python-пакетов`);
    for (const l of installs) assert.match(l, /-r requirements\.txt\s*$/, `${wf}: ${l.trim()}`);
  }
});
