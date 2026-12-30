// Каждый файл в public/assets/ назван в ASSETS.md (бэклог 100).
//
// ASSETS.md — «что из арта есть и чего нет» (CLAUDE.md, приоритет 8). Новый
// файл легко положить в public/assets/ и не внести в список — так было со
// шрифтами kingdom.ttf и pixelify-sans.ttf. Тест берёт из ASSETS.md всё, что
// стоит в `обратных кавычках` и кончается на .png или .ttf, и понимает два
// сокращения, которыми список уже пользуется: `<тон>` — любое слово, `01…11`
// — любой номер. Путь можно писать с папкой или без. Размеры, описания и
// «чего не хватает» не проверяет — это глазами.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'public', 'assets');

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Образцы имён из текста ASSETS.md. */
function namePatterns(doc) {
  return [...doc.matchAll(/`([^`]+)`/g)]
    .flatMap((m) => m[1].split(/,\s*/))
    .map((t) => t.trim())
    .filter((t) => /\.(png|ttf)$/.test(t))
    .map((t) => new RegExp('(^|/)' + escape(t)
      .replace(/<[^>]+>/g, '[^/]+')
      .replace(/\d+…\d+/g, '\\d+') + '$'));
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]);
}

test('образцы: <тон>, диапазон номеров, путь с папкой и без', () => {
  const p = namePatterns('`tower/block_<тон>.png`, `near_p_01…11.png` и `alagard.ttf`, `vision.md`');
  const hit = (f) => p.some((r) => r.test(f));
  assert.equal(p.length, 3);
  assert.ok(hit('tower/block_gold.png'));
  assert.ok(hit('fool/clouds/near_p_07.png'));
  assert.ok(hit('alagard.ttf'));
  assert.ok(!hit('tower/block_gold/x.png'));
  assert.ok(!hit('kingdom.ttf'));
});

test('каждый файл в public/assets/ назван в ASSETS.md', () => {
  const p = namePatterns(readFileSync(join(root, 'ASSETS.md'), 'utf8'));
  const missing = walk(assets)
    .map((f) => relative(assets, f).split(sep).join('/'))
    .filter((f) => !p.some((r) => r.test(f)));
  assert.deepEqual(missing, [], 'внеси в ASSETS.md');
});
