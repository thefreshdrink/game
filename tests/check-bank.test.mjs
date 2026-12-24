// Тесты проверки банка при сборке (`tools/check-bank.mjs`, бэклог 87).
//
// check-bank стоит в `npm run build` и должен ронять сборку, если у карты,
// которая попадает в раздачу (есть своя сцена), нет текста предсказания или
// он помечен TODO (BUILD-SPEC-07 задача 4). Сам скрипт до сих пор не
// проверялся: если бы он молча отвечал «в порядке», дыра в банке уехала бы
// на сайт. Здесь он запускается на выдуманном банке во временной папке
// (скрипт ищет корень от своего файла), рабочее дерево не трогается.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const FULL = { work: 'w.', love: 'l.', mental: 'm.' };

// cards — { id: { minigame, reading } }, scenes — { папка: текст index.js }
function check(cards, scenes) {
  const dir = mkdtempSync(join(tmpdir(), 'check-bank-'));
  try {
    cpSync(join(root, 'tools/check-bank.mjs'), join(dir, 'tools/check-bank.mjs'));
    mkdirSync(join(dir, 'src/data'), { recursive: true });
    writeFileSync(join(dir, 'src/data/cards.js'),
      `export const CATEGORIES = ['work', 'love', 'mental'];\nexport const CARDS = ${JSON.stringify(cards)};\n`);
    mkdirSync(join(dir, 'src/minigames'), { recursive: true });
    // общие файлы реестра лежат рядом с папками сцен — их скрипт пропускает
    writeFileSync(join(dir, 'src/minigames/index.js'), "export const verb = 'nope';\n");
    for (const [folder, text] of Object.entries(scenes)) {
      mkdirSync(join(dir, 'src/minigames', folder), { recursive: true });
      if (text !== null) writeFileSync(join(dir, 'src/minigames', folder, 'index.js'), text);
    }
    const r = spawnSync(process.execPath, [join(dir, 'tools/check-bank.mjs')], { encoding: 'utf8' });
    return { status: r.status, out: r.stdout, err: r.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const passport = (verb) => `export default {\n  verb: '${verb}',\n  createScene() {},\n};\n`;

test('check-bank: полный банк у проходимой карты — сборка идёт дальше', () => {
  const r = check({ fool: { minigame: 'leap', reading: FULL } }, { fool: passport('leap') });
  assert.equal(r.status, 0, r.err);
  assert.match(r.out, /проходимых карт 1 \(fool\), текстов 3 из 3 в порядке/);
});

test('check-bank: пустой текст, пробелы и нет категории — сборка падает, названа карта и категория', () => {
  const r = check(
    { fool: { minigame: 'leap', reading: { work: '', love: '   ' } } },
    { fool: passport('leap') },
  );
  assert.equal(r.status, 1);
  for (const cat of ['work', 'love', 'mental']) assert.match(r.err, new RegExp(`fool\\.reading\\.${cat}: нет текста`));
  assert.match(r.out, /текстов 0 из 3/);
});

test('check-bank: текст с пометкой TODO — сборка падает', () => {
  const r = check(
    { tower: { minigame: 'release', reading: { ...FULL, love: 'TODO: написать' } } },
    { tower: passport('release') },
  );
  assert.equal(r.status, 1);
  assert.match(r.err, /tower\.reading\.love: помечен TODO/);
  assert.doesNotMatch(r.err, /tower\.reading\.(work|mental)/);
});

test('check-bank: нет reading вовсе — три дыры, а не падение скрипта', () => {
  const r = check({ fool: { minigame: 'leap' } }, { fool: passport('leap') });
  assert.equal(r.status, 1);
  assert.equal(r.err.match(/нет текста/g)?.length, 3, r.err);
  assert.doesNotMatch(r.err, /TypeError/);
});

test('check-bank: карта без сцены в раздачу не попадает и не проверяется', () => {
  const r = check(
    {
      fool: { minigame: 'leap', reading: FULL },
      magician: { minigame: 'conjure', reading: {} },
    },
    { fool: passport('leap') },
  );
  assert.equal(r.status, 0, r.err);
  assert.match(r.out, /проходимых карт 1 \(fool\)/);
});

test('check-bank: сцену находит по глаголу в паспорте, а не по имени папки', () => {
  // папка без index.js и паспорт с чужим глаголом — карта не проходима;
  // папка с другим именем, но с её глаголом — проходима
  const cards = {
    fool: { minigame: 'leap', reading: {} },
    tower: { minigame: 'release', reading: {} },
    empress: { minigame: 'bloom', reading: {} },
  };
  const r = check(cards, { fool: null, tower: passport('other'), garden: passport('bloom') });
  assert.equal(r.status, 1);
  assert.match(r.out, /проходимых карт 1 \(empress\)/);
  assert.doesNotMatch(r.err, /fool|tower/);
});

test('check-bank: настоящий банк проекта проходит', () => {
  const r = spawnSync(process.execPath, [join(root, 'tools/check-bank.mjs')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /в порядке/);
});
