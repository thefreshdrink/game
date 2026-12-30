// Тесты проверки цветов в коде (`tools/check-colors.py`, бэклог 90).
//
// check-colors стоит в `npm run build` и роняет сборку, если в src/,
// index.html или манифесте встретился цвет вне палитры (`tools/palette.py`).
// Это автоматический пункт «grep -n "#" src -r» из проверки перед «готово»
// (CLAUDE.md). Сам скрипт до сих пор не проверялся: если он перестанет
// видеть файлы или цвета, оранжевый не по канону молча уедет на сайт.
// Здесь он запускается на выдуманных файлах во временной папке (скрипт ищет
// корень от своего файла и берёт палитру рядом с собой), рабочее дерево не
// трогается.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PY = process.env.PYTHON || 'python3';

// files — { путь от корня: текст }
function check(files) {
  const dir = mkdtempSync(join(tmpdir(), 'check-colors-'));
  try {
    mkdirSync(join(dir, 'src'), { recursive: true });
    for (const f of ['check-colors.py', 'palette.py']) cpSync(join(root, 'tools', f), join(dir, 'tools', f));
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    // -B: без __pycache__ во временной папке
    const r = spawnSync(PY, ['-B', join(dir, 'tools/check-colors.py')], { encoding: 'utf8' });
    return { status: r.status, out: r.stdout, err: r.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const summary = (ok, all) => new RegExp(`цвета в коде: ${ok} из ${all} в палитре\\n$`);

test('check-colors: все цвета из палитры — проходит и считает их', () => {
  const r = check({
    'src/a.js': "ctx.fillStyle = '#111111';\nconst A = '#EBA331', G = '#b07a1c';\n",
    'src/b.css': 'body { background: #000; color: #FFF; }\n',
  });
  assert.equal(r.status, 0, r.out + r.err);
  assert.equal(r.err, '');
  assert.match(r.out, summary(5, 5));
});

test('check-colors: цвет вне палитры — сборка падает, называет файл, строку и цвет', () => {
  const r = check({
    'src/ok.js': "const a = '#111111';\n",
    'src/bad.js': "// первая строка\nctx.fillStyle = '#DB53FD';\n",
  });
  assert.equal(r.status, 1);
  assert.match(r.out, /^src\/bad\.js:2: #DB53FD — нет в палитре$/m);
  assert.match(r.out, summary(1, 2));
});

test('check-colors: регистр не важен, короткая запись #RGB раскрывается', () => {
  const ok = check({ 'src/a.js': "'#ffffff' '#fff' '#FFF' '#eba331'\n" });
  assert.equal(ok.status, 0, ok.out);
  assert.match(ok.out, summary(4, 4));
  // #C00 = #CC0000, красный прототипа — устарел
  const bad = check({ 'src/a.js': "'#c00'\n" });
  assert.equal(bad.status, 1);
  assert.match(bad.out, /src\/a\.js:1: #c00 — нет в палитре/);
});

test('check-colors: в #RRGGBBAA прозрачность не мешает, проверяется сам цвет', () => {
  const ok = check({ 'src/a.js': "'#EBA33180' '#11111100'\n" });
  assert.equal(ok.status, 0, ok.out);
  assert.match(ok.out, summary(2, 2));
  const bad = check({ 'src/a.js': "'#CC000080'\n" });
  assert.equal(bad.status, 1);
  assert.match(bad.out, /#CC000080 — нет в палитре/);
});

test('check-colors: rgb() и rgba() с числами проверяются, со вставкой ${…} — нет', () => {
  const ok = check({ 'src/a.js': "'rgb(17, 17, 17)' 'rgba(235,163,49,0.5)'\n" });
  assert.equal(ok.status, 0, ok.out);
  assert.match(ok.out, summary(2, 2));
  const bad = check({ 'src/a.js': "x\n'rgba(219, 83, 253, 0.4)'\n" });
  assert.equal(bad.status, 1);
  assert.match(bad.out, /^src\/a\.js:2: rgba\(219, 83, 253\) — нет в палитре$/m);
  // цвет из пикселей ассета — его проверяет check-asset.py
  const tpl = check({ 'src/a.js': 'ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;\n' });
  assert.equal(tpl.status, 0, tpl.out);
  assert.match(tpl.out, summary(0, 0));
});

test('check-colors: несколько цветов в строке — каждый отдельно', () => {
  const r = check({ 'src/a.js': "['#111111', '#123456', '#000000', '#654321']\n" });
  assert.equal(r.status, 1);
  assert.match(r.out, /src\/a\.js:1: #123456 — нет в палитре/);
  assert.match(r.out, /src\/a\.js:1: #654321 — нет в палитре/);
  assert.match(r.out, summary(2, 4));
});

test('check-colors: #RGBA — цвет без прозрачности проверяется, слова из букв a–f — нет', () => {
  // бэклог 98: четырёхзначную запись скрипт раньше не видел вовсе
  const r = check({ 'src/a.js': "ctx.fillStyle = '#c00a'; const ok = '#0008', w = '#fFf0';\n'#fade'; '#face';\n" });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /^src\/a\.js:1: #c00a — нет в палитре$/m);
  assert.doesNotMatch(r.out, /#0008 —|#fFf0 —|#fade|#face/);
  assert.match(r.out, summary(2, 3));
});

test('check-colors: якоря и слова с # не считаются цветом', () => {
  // #fade — четыре буквы, #top / #game — не hex
  const r = check({ 'src/a.js': "document.getElementById('game'); location.hash = '#top'; '#game'; '#fade';\n" });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, summary(0, 0));
});

test('check-colors: rgb() через пробел проверяется, как через запятую', () => {
  const r = check({
    'src/a.js': "a = 'rgb(17 17 17)'; b = 'rgba(235 163 49 / 0.5)';\nc = 'rgb(219 83 253)';\n",
  });
  assert.equal(r.status, 1);
  assert.match(r.out, /^src\/a\.js:2: rgb\(219 83 253\) — нет в палитре$/m);
  assert.match(r.out, summary(2, 3));
});

test('check-colors: hsl() переводится в RGB и сверяется с палитрой', () => {
  const r = check({
    // hsl(0 0% 7%) ≈ #121212 — мимо #111111; hsl(0, 0%, 100%) = #FFFFFF; hsl(0deg 100% 40%) = #CC0000
    'src/a.js': "a = 'hsl(0, 0%, 100%)';\nb = 'hsla(0deg 100% 40% / 1)';\nc = 'hsl(0 0% 0%)';\n",
  });
  assert.equal(r.status, 1);
  assert.match(r.out, /^src\/a\.js:2: hsla\(0deg 100% 40%\) — нет в палитре$/m);
  assert.match(r.out, summary(2, 3));
});

test('check-colors: цвет словом в canvas, CSS и манифесте — проверяется; black и white в палитре', () => {
  const r = check({
    'src/a.js': "ctx.fillStyle = 'black';\nctx.strokeStyle = \"orange\";\ng.addColorStop(0.5, 'red');\nctx.shadowColor = 'white';\n",
    'src/b.css': 'p { color: purple; background: transparent; fill: currentColor }\n',
    'index.html': '<meta name="theme-color" content="gold">\n<style>a { color: var(--x); background-color: white !important; }</style>\n',
    'public/manifest.webmanifest': '{ "theme_color": "navy" }\n',
  });
  assert.equal(r.status, 1);
  assert.match(r.out, /^src\/a\.js:2: orange — нет в палитре$/m);
  assert.match(r.out, /^src\/a\.js:3: red — нет в палитре$/m);
  assert.match(r.out, /^src\/b\.css:1: purple — нет в палитре$/m);
  assert.match(r.out, /^index\.html:1: gold — нет в палитре$/m);
  assert.match(r.out, /^public\/manifest\.webmanifest:1: navy — нет в палитре$/m);
  assert.match(r.out, summary(3, 8));
});

test('check-colors: слово вне места цвета (имя бруска, ключ, текст) не считается', () => {
  const r = check({
    'src/a.js': "const TONES = ['gold', 'black', 'red'];\nconst kind = 'orange';\nlabel('color: red');\nctx.fillStyle = TONES[0];\n",
  });
  assert.equal(r.status, 0, r.out + r.err);
  assert.match(r.out, summary(0, 0));
});

test('check-colors: смотрит вложенные папки src/, .js .mjs .css .html', () => {
  const r = check({
    'src/minigames/x/deep/scene.js': "'#123456'\n",
    'src/core/a.mjs': "'#123457'\n",
    'src/style.css': 'a { color: #123458 }\n',
    'src/page.html': '<b style="color:#123459">\n',
  });
  assert.equal(r.status, 1);
  for (const f of ['src/minigames/x/deep/scene.js', 'src/core/a.mjs', 'src/style.css', 'src/page.html']) {
    assert.match(r.out, new RegExp(`^${f.replace(/[./]/g, '\\$&')}:1: #12345\\d — нет в палитре$`, 'm'));
  }
  assert.match(r.out, summary(0, 4));
});

test('check-colors: index.html и манифест в корне тоже проверяются', () => {
  const r = check({
    'index.html': '<meta name="theme-color" content="#222222">\n',
    'public/manifest.webmanifest': '{ "background_color": "#333333" }\n',
  });
  assert.equal(r.status, 1);
  assert.match(r.out, /^index\.html:1: #222222 — нет в палитре$/m);
  assert.match(r.out, /^public\/manifest\.webmanifest:1: #333333 — нет в палитре$/m);
});

test('check-colors: .json, .ts, .md и файлы вне src/ не смотрит', () => {
  const r = check({
    'src/data.json': '{ "c": "#123456" }\n',
    'src/a.ts': "'#123456'\n",
    'src/notes.md': '#123456\n',
    'tools/x.js': "'#123456'\n",
    'public/other.html': '#123456\n',
  });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, summary(0, 0));
});

test('check-colors: исключения палитры (#232323, #A0A0A0) разрешены', () => {
  const r = check({ 'src/a.js': "'#232323' '#A0A0A0'\n" });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, summary(2, 2));
});

test('check-colors: настоящий код проекта проходит', () => {
  const r = spawnSync(PY, ['-B', join(root, 'tools/check-colors.py')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /цвета в коде: (\d+) из \1 в палитре\n$/);
});
