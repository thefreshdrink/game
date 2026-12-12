// Карта документов (`docs/README.md`) знает про каждый документ (бэклог 99).
//
// CLAUDE.md отсылает к карте как к списку всей документации. Новый файл в
// docs/ легко положить и забыть внести в карту — так случилось с
// `docs/empress-proposal.md` (24.10). Тест сверяет: каждый .md прямо в
// docs/, каждая подпапка docs/ и документы в корне, на которые опирается
// CLAUDE.md, названы в карте. Описания и состояния не проверяет — это
// глазами. Содержимое подпапок не перечисляет: архив в карте назван
// диапазоном (`BUILD-SPEC-02` … `06`).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const docs = join(root, 'docs');
const map = readFileSync(join(docs, 'README.md'), 'utf8');

test('каждый документ в docs/ назван в карте', () => {
  const missing = readdirSync(docs)
    .filter((n) => n.endsWith('.md') && n !== 'README.md')
    .filter((n) => !map.includes(n));
  assert.deepEqual(missing, [], 'внеси в docs/README.md');
});

test('каждая подпапка docs/ названа в карте', () => {
  const missing = readdirSync(docs)
    .filter((n) => statSync(join(docs, n)).isDirectory())
    .filter((n) => !map.includes(`docs/${n}/`) && !map.includes(`\`${n}/\``));
  assert.deepEqual(missing, [], 'внеси в docs/README.md');
});

test('документы корня из CLAUDE.md названы в карте', () => {
  for (const n of ['CLAUDE.md', 'ASSETS.md']) {
    assert.ok(existsSync(join(root, n)), n);
    assert.ok(map.includes(n), n);
  }
  // последнее задание на сборку — по номеру
  const spec = readdirSync(root).filter((n) => /^BUILD-SPEC-\d+\.md$/.test(n)).sort().at(-1);
  assert.ok(spec, 'BUILD-SPEC в корне');
  assert.ok(map.includes(spec), spec);
});

// Число открытых вопросов в карте (бэклог 101). 10.12 в карте стояло
// «15 пунктов» при 13 на деле — правили руками. Открытые — разделы A и B
// `open-questions.md` (C — сознательно отложено), пункт — строка вида
// `**A1. …**`.
test('число открытых вопросов в карте совпадает с open-questions.md', () => {
  const oq = readFileSync(join(docs, 'open-questions.md'), 'utf8');
  const open = oq.split(/^## C\./m)[0];
  const n = (open.match(/^\*\*[AB]\d+\./gm) || []).length;
  const row = map.split('\n').find((l) => l.includes('`docs/open-questions.md`') && /\d+ пункт/.test(l));
  assert.ok(row, 'в карте нет строки open-questions.md с числом пунктов');
  const said = Number(row.match(/(\d+) пункт/)[1]);
  assert.equal(said, n, `в карте ${said} пунктов, в open-questions.md ${n} (разделы A и B)`);
});
