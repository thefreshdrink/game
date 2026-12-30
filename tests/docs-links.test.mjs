// Пути к файлам в живых документах ведут на существующие файлы (бэклог 109).
//
// Документы называют файлы проекта двумя способами: путём в обратных
// кавычках (`src/minigames/fool/leap.js`, `docs/open-questions.md`) и
// markdown-ссылкой `[текст](путь)`. Файл переименовали, разделили или
// унесли в архив — упоминание тихо умирает, и следующий читатель (человек
// или агент) ищет то, чего нет.
//
// Что проверяется: .md в корне и прямо в docs/. Не проверяются журналы —
// `decisions-log.md`, `agent-backlog.md`, `nightly-report.md`: они пишут, как
// было на свой день, и старые пути там правильны. Папки docs/archive/ и
// docs/reviews/ не обходятся по той же причине.
// В кавычках проверяются только пути, начинающиеся с docs/ src/ tools/
// tests/ public/ и с расширением; шаблоны со `*` и `<id>` пропускаются.
// В ссылках — относительный путь от файла; внешние (`https:`) и якоря
// (`#раздел`) пропускаются.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const JOURNALS = new Set(['decisions-log.md', 'agent-backlog.md', 'nightly-report.md']);

const PATH_IN_TICKS = /`((?:docs|src|tools|tests|public)\/[^`\s*<>]+\.[a-z0-9]+)`/g;
const MD_LINK = /\]\(([^)\s#]+)(?:#[^)]*)?\)/g;

/** Пути из текста, которых нет на диске. file — где лежит текст (для ссылок). */
export function deadPaths(text, file) {
  const bad = [];
  for (const [, p] of text.matchAll(PATH_IN_TICKS)) {
    if (!existsSync(join(root, p))) bad.push(p);
  }
  for (const [, p] of text.matchAll(MD_LINK)) {
    if (/^[a-z]+:/i.test(p)) continue;
    if (!existsSync(join(dirname(file), decodeURIComponent(p)))) bad.push(p);
  }
  return bad;
}

function livingDocs() {
  const md = (dir) => readdirSync(dir).filter((n) => n.endsWith('.md'))
    .filter((n) => !JOURNALS.has(n)).map((n) => join(dir, n));
  return [...md(root), ...md(join(root, 'docs'))];
}

test('в живых документах нет путей к несуществующим файлам', () => {
  const files = livingDocs();
  assert.ok(files.length >= 10, 'документы нашлись');
  const dead = files.flatMap((f) =>
    deadPaths(readFileSync(f, 'utf8'), f).map((p) => `${relative(root, f)} → ${p}`));
  assert.deepEqual(dead, [], 'поправь путь в документе или верни файл');
});

test('проверка ловит мёртвый путь и пропускает живой, внешний и шаблон', () => {
  const f = join(root, 'docs', 'x.md');
  const text = [
    '`src/data/cards.js`',             // есть
    '`src/data/no-such.js`',           // нет
    '`public/assets/card/<id>.png`',   // шаблон — пропуск
    '`tests/*.test.mjs`',              // шаблон — пропуск
    '[a](open-questions.md#a1)',       // есть, якорь отброшен
    '[b](gone.md)',                    // нет
    '[c](https://example.com)',        // внешняя — пропуск
  ].join(' ');
  assert.deepEqual(deadPaths(text, f), ['src/data/no-such.js', 'gone.md']);
});
