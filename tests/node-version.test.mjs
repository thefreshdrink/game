// Версия Node — в одном файле .nvmrc (бэклог 106).
//
// `npm test` зовёт `node --test tests/*.test.mjs`: шаблон со звёздочкой
// node понимает сам только с версии 21. Раньше версия жила строкой
// `node-version: 22` в двух workflow, а локально нигде не была записана.
// Теперь источник один — .nvmrc; workflow читают его, package.json
// называет ту же нижнюю границу в engines.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const major = read('.nvmrc').trim();

test('.nvmrc — одна мажорная версия Node, не ниже 21', () => {
  assert.match(major, /^\d+$/);
  assert.ok(Number(major) >= 21);
});

test('workflow берут версию из .nvmrc, а не строкой', () => {
  for (const f of ['check.yml', 'deploy.yml']) {
    const y = read(`.github/workflows/${f}`);
    assert.match(y, /node-version-file:\s*\.nvmrc/, f);
    assert.doesNotMatch(y, /node-version:\s*\d/, f);
  }
});

test('engines в package.json = версия из .nvmrc', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.engines?.node, `>=${major}`);
});
