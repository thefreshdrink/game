// Тесты точки входа (src/main.js, бэклог 77): роутер сцен, сцена загрузки,
// сборка списка картинок, регистрация экранов после загрузки, игровой цикл
// и отладочные хуки gameGoto / gameStep. Без браузера: node:test.
//
// main.js — не модуль с экспортами, а сценарий: всё делает при импорте.
// Поэтому всё, что он импортирует, подменено хуком загрузчика заглушками,
// которые пишут в общий журнал (globalThis.__M), а в самом main.js
// `import.meta.env` и `__ASSET_VERSION__` (их подставляет Vite) заменены
// на значения теста. Каждый сценарий импортирует main.js заново с другим
// ?query — модуль исполняется с нуля. Код main.js не трогается.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const M = {
  log: [],
  manifests: [],
  spritesResult: null, // () => Promise — что вернёт loadSprites
  minigames: {},
  // ctx канваса: пишет цвет заливки и текст
  ctx: {
    calls: [],
    set fillStyle(v) { this.calls.push(['fill', v]); },
    set font(v) { this.calls.push(['font', v]); },
    set textAlign(v) {},
    fillRect() {},
    fillText(s, x, y) { this.calls.push(['text', s, x, y]); },
  },
};
globalThis.__M = M;

const screenStub = (name) => `export function create${name}Screen(deps) {
  const M = globalThis.__M;
  M.log.push(['create', '${name}', deps]);
  return {
    enter: (prev) => M.log.push(['enter', '${name}', prev]),
    exit: () => M.log.push(['exit', '${name}']),
    update: (dt, w, h) => M.log.push(['update', '${name}', dt, w, h]),
    draw: (ctx, w, h) => M.log.push(['draw', '${name}', w, h]),
  };
}`;

const STUBS = {
  '/core/canvas.js': `export function createCanvas(el) { globalThis.__M.log.push(['canvas', el]); return { ctx: globalThis.__M.ctx, width: 390, height: 844 }; }`,
  '/core/input.js': `export function createInput(el) { globalThis.__M.log.push(['input', el]); return { tag: 'input' }; }`,
  '/core/sprites.js': `export function loadSprites(manifest) { globalThis.__M.manifests.push(manifest); return globalThis.__M.spritesResult(); }`,
  '/screens/question.js': screenStub('Question'),
  '/screens/deck.js': screenStub('Deck'),
  '/screens/draw.js': screenStub('Draw'),
  '/screens/reveal.js': screenStub('Reveal'),
  '/screens/prediction.js': screenStub('Prediction'),
  // Реестр собирается import.meta.glob Vite — в node его нет. Отдаём
  // объект, который тест наполняет до импорта main.js.
  '/minigames/index.js': `export const MINIGAMES = globalThis.__M.minigames;`,
};

const hooks = `
const STUBS = ${JSON.stringify(STUBS)};
export async function resolve(spec, ctx, next) {
  for (const [end, src] of Object.entries(STUBS)) {
    if (spec.endsWith(end) && ctx.parentURL && ctx.parentURL.includes('/src/main.js')) {
      return { url: 'data:text/javascript,' + encodeURIComponent(src), shortCircuit: true };
    }
  }
  return next(spec, ctx);
}
export async function load(url, ctx, next) {
  const r = await next(url, ctx);
  if (url.includes('/src/main.js')) {
    const src = String(r.source)
      .replaceAll('import.meta.env', 'globalThis.__ENV')
      .replaceAll('__ASSET_VERSION__', '"test"');
    return { ...r, source: src, shortCircuit: true };
  }
  return r;
}`;
register('data:text/javascript,' + encodeURIComponent(hooks));

// --- окружение браузера ---------------------------------------------------

globalThis.__ENV = { DEV: false, PROD: false, BASE_URL: '/' };
const canvasEl = { id: 'game' };
const fontsLoaded = [];
globalThis.document = {
  getElementById: (id) => (id === 'game' ? canvasEl : null),
  fonts: { load: (f) => { fontsLoaded.push(f); return Promise.resolve(); } },
};
globalThis.window = globalThis;
let rafQueue = [];
globalThis.requestAnimationFrame = (cb) => { rafQueue.push(cb); return rafQueue.length; };

const warns = [];
const errors = [];
console.warn = (...a) => warns.push(a);
console.error = (...a) => errors.push(a);

const { CARDS, cardArt } = await import('../src/data/cards.js');

// Поддельные мини-игры: у первой есть prepare и картинки.
function fakeMinigame(verb, assets = {}) {
  return {
    verb,
    assets,
    prepare: (images) => M.log.push(['prepare', verb, images]),
    createScene: (deps) => {
      M.log.push(['create', verb, deps]);
      return {
        enter: (prev) => M.log.push(['enter', verb, prev]),
        exit: () => M.log.push(['exit', verb]),
        draw: () => {},
      };
    },
  };
}

let run = 0;
async function boot({ minigames, sprites }) {
  M.log = [];
  M.manifests = [];
  rafQueue = [];
  warns.length = 0;
  errors.length = 0;
  fontsLoaded.length = 0;
  for (const k of Object.keys(M.minigames)) delete M.minigames[k];
  Object.assign(M.minigames, minigames);
  M.spritesResult = sprites;
  await import(`../src/main.js?run=${++run}`);
  // дать отработать then/catch после загрузки
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
}

const IMAGES = { tag: 'images' };

test('при старте: канвас и ввод на #game, сцена загрузки, цикл запрошен', async () => {
  let release;
  await boot({
    minigames: { leap: fakeMinigame('leap') },
    sprites: () => new Promise((r) => { release = r; }),
  });
  assert.deepEqual(M.log.slice(0, 2), [['canvas', canvasEl], ['input', canvasEl]]);
  assert.equal(window.gameCurrentScene(), 'loading');
  assert.deepEqual(window.gameScenes(), ['loading']);
  assert.equal(rafQueue.length, 1, 'requestAnimationFrame запрошен один раз');
  // пока грузится — серое «loading…»
  M.ctx.calls = [];
  window.gameStep(1);
  const ti = M.ctx.calls.findIndex((c) => c[0] === 'text');
  assert.deepEqual(M.ctx.calls.slice(0, ti).filter((c) => c[0] === 'fill').at(-1), ['fill', '#B8B8B8']);
  assert.equal(M.ctx.calls[ti][1], 'loading…');
  // все три шрифта, включая веса 500 и 700
  assert.ok(fontsLoaded.some((f) => f.includes('Kingdom')));
  assert.ok(fontsLoaded.includes('500 16px Alagard'));
  assert.ok(fontsLoaded.includes('700 16px "Pixelify Sans"'));
  release(IMAGES);
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  assert.equal(window.gameCurrentScene(), 'question');
});

test('список картинок: ритуал + портрет каждой карты + картинки мини-игр', async () => {
  await boot({
    minigames: { leap: fakeMinigame('leap', { foolRoad: 'assets/fool/road.png' }) },
    sprites: () => Promise.resolve(IMAGES),
  });
  const [manifest] = M.manifests;
  assert.equal(manifest.cardBack, 'assets/card/back_side_card_final.png');
  assert.equal(manifest.futureTellerBody, 'assets/future_teller/oracle_body.png');
  for (const c of Object.values(CARDS)) {
    const a = cardArt(c.id);
    assert.equal(manifest[a.key], a.path, `портрет ${c.id}`);
  }
  assert.equal(manifest.foolRoad, 'assets/fool/road.png');
});

test('после загрузки: prepare до сцен, все экраны зарегистрированы, переход на вопрос', async () => {
  await boot({
    minigames: { leap: fakeMinigame('leap'), release: fakeMinigame('release') },
    sprites: () => Promise.resolve(IMAGES),
  });
  const kinds = M.log.map((e) => `${e[0]}:${e[1]}`);
  // prepare всех мини-игр раньше любой фабрики сцены
  const lastPrepare = Math.max(kinds.indexOf('prepare:leap'), kinds.indexOf('prepare:release'));
  const firstCreate = kinds.findIndex((k) => k.startsWith('create:'));
  assert.ok(lastPrepare >= 0 && lastPrepare < firstCreate);
  assert.deepEqual(M.log.find((e) => e[0] === 'prepare')[2], IMAGES);
  // всем фабрикам — одни и те же deps с input, images и goto
  const deps = M.log.find((e) => e[0] === 'create')[2];
  assert.deepEqual(Object.keys(deps).sort(), ['goto', 'images', 'input']);
  assert.equal(deps.images, IMAGES);
  assert.equal(deps.goto, window.gameGoto);
  for (const e of M.log.filter((x) => x[0] === 'create')) assert.equal(e[2], deps);
  assert.deepEqual(window.gameScenes(),
    ['loading', 'question', 'deck', 'draw', 'reveal', 'leap', 'release', 'prediction']);
  assert.deepEqual(M.log.find((e) => e[0] === 'enter'), ['enter', 'Question', 'loading']);
  assert.equal(window.gameCurrentScene(), 'question');
  assert.equal(errors.length, 0);
});

test('goto: exit старой сцены, enter новой с именем прошлой; неизвестная — предупреждение и ничего', async () => {
  await boot({ minigames: { leap: fakeMinigame('leap') }, sprites: () => Promise.resolve(IMAGES) });
  M.log = [];
  window.gameGoto('deck');
  assert.deepEqual(M.log, [['exit', 'Question'], ['enter', 'Deck', 'question']]);
  M.log = [];
  window.gameGoto('leap');
  assert.deepEqual(M.log, [['exit', 'Deck'], ['enter', 'leap', 'deck']]);
  M.log = [];
  window.gameGoto('magic');
  assert.deepEqual(M.log, [], 'чужое имя — ни exit, ни enter');
  assert.equal(window.gameCurrentScene(), 'leap');
  assert.equal(warns.length, 1);
  assert.match(String(warns[0][0]), /unknown scene "magic"/);
});

test('цикл: update и draw текущей сцены с размером канваса; шаг кадра не больше 0.1 с', async () => {
  await boot({ minigames: {}, sprites: () => Promise.resolve(IMAGES) });
  M.log = [];
  window.gameStep(2);
  assert.deepEqual(M.log, [
    ['update', 'Question', 1 / 60, 390, 844], ['draw', 'Question', 390, 844],
    ['update', 'Question', 1 / 60, 390, 844], ['draw', 'Question', 390, 844],
  ]);
  // кадр через requestAnimationFrame после долгой паузы (вкладка спала)
  M.log = [];
  const cb = rafQueue.shift();
  cb(performance.now() + 5000);
  assert.equal(M.log[0][0], 'update');
  assert.equal(M.log[0][2], 0.1, 'длинная пауза обрезана до 0.1 с');
  assert.equal(rafQueue.length, 1, 'кадр запросил следующий');
});

test('картинка с тем же ключом и другим путём — загрузка падает, сцена загрузки пишет ошибку', async () => {
  const anyCard = Object.values(CARDS)[0];
  const { key } = cardArt(anyCard.id);
  await boot({
    minigames: { leap: fakeMinigame('leap', { [key]: 'assets/other.png' }) },
    sprites: () => Promise.resolve(IMAGES),
  });
  assert.equal(window.gameCurrentScene(), 'loading', 'дальше загрузки не ушли');
  assert.deepEqual(window.gameScenes(), ['loading']);
  assert.equal(M.manifests.length, 0, 'до загрузки картинок не дошло');
  assert.equal(errors.length, 1);
  assert.match(errors[0][0].message, new RegExp(`"${key}".*уже занят`));

  // сцена загрузки рисует причину золотом, по центру, Pixelify Sans
  M.ctx.calls = [];
  window.gameStep(1);
  assert.deepEqual(M.ctx.calls.slice(0, 1), [['fill', '#111111']]);
  const i = M.ctx.calls.findIndex((c) => c[0] === 'text');
  assert.deepEqual(M.ctx.calls.slice(0, i).filter((c) => c[0] === 'fill').at(-1), ['fill', '#EBA331']);
  assert.match(M.ctx.calls[i][1], /^sprite load failed: .*уже занят/);
  assert.deepEqual(M.ctx.calls[i].slice(2), [195, 422]);
  assert.ok(M.ctx.calls.some((c) => c[0] === 'font' && c[1].includes('Pixelify Sans')));
});

test('тот же путь под тем же ключом — не ошибка', async () => {
  await boot({
    minigames: { leap: fakeMinigame('leap', { cardBack: 'assets/card/back_side_card_final.png' }) },
    sprites: () => Promise.resolve(IMAGES),
  });
  assert.equal(window.gameCurrentScene(), 'question');
  assert.equal(errors.length, 0);
});

test('картинки не загрузились — остаёмся на загрузке, ошибка в консоль', async () => {
  await boot({
    minigames: { leap: fakeMinigame('leap') },
    sprites: () => Promise.reject(new Error('assets/fool/road.png')),
  });
  assert.equal(window.gameCurrentScene(), 'loading');
  assert.equal(errors.length, 1);
  assert.equal(errors[0][0].message, 'assets/fool/road.png');
});
