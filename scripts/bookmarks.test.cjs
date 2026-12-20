const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(`${__dirname}/../app.js`, 'utf8').replace(/init\(\)\.catch\([\s\S]*$/, '');

function element() {
  return {
    hidden: true, children: [], attributes: {}, style: { setProperty() {} },
    classList: { toggle() {}, add() {}, remove() {} },
    setAttribute(name, value) { this.attributes[name] = value; },
    removeAttribute(name) { delete this.attributes[name]; },
    replaceChildren() { this.children = []; },
    append(child) { this.children.push(child); },
    addEventListener(name, handler) { this[name] = handler; },
    focus() { this.focused = true; },
    remove() { this.removed = true; },
    querySelector() { return { getBoundingClientRect: () => ({left: 90, top: 185, width: 24, height: 30}) }; },
  };
}

function app(storage = new Map()) {
  const elements = new Map();
  const timers = new Map();
  let nextTimer = 0;
  const context = vm.createContext({
    navigator: {},
    setTimeout(handler) { const id = ++nextTimer; timers.set(id, handler); return id; },
    clearTimeout(id) { timers.delete(id); },
    requestAnimationFrame() { return 1; },
    cancelAnimationFrame() {},
    document: {
      body: element(),
      querySelector(selector) {
        if (!elements.has(selector)) elements.set(selector, element());
        return elements.get(selector);
      },
      querySelectorAll() { return []; },
      createElement: element,
    },
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
  });
  const run = (code) => vm.runInContext(code, context);
  run(source);
  run(`state.index = {
    mishnayot: Array.from({length: 20}, (_, i) => ({id: i + 1, massechet_id: 1, perek: 4, mishna_num: i + 1})),
    masechtot: [{id: 1, he_name: 'פרה'}]
  }; loadBookmarks();`);
  return { run, storage, elements, timers };
}

test('migrates the legacy bookmark once with green and survives deleting it', () => {
  const storage = new Map([['kehatiBookmark', '3']]);
  const { run } = app(storage);
  assert.equal(run('JSON.stringify(bookmarks)'), '[{"id":3,"color":0}]');
  assert.equal(storage.has('kehatiBookmark'), false);
  run('setBookmark(3)');
  assert.equal(app(storage).run('bookmarks.length'), 0);
});

test('adds independently, cycles six colors, and preserves colors and sequence across removal and reload', () => {
  const { run, storage } = app();
  run('for (let id = 1; id <= 7; id++) setBookmark(id)');
  assert.equal(run('bookmarks.map(b => b.color).join()'), '0,1,2,3,4,5,0');
  run('setBookmark(2)');
  const restored = app(storage);
  assert.equal(restored.run('bookmarks.map(b => b.color).join()'), '0,2,3,4,5,0');
  restored.run('setBookmark(8)');
  assert.equal(restored.run('bookmarks.at(-1).color'), 1);
  assert.equal(restored.run('bookmarks.length'), 7);
});

test('dropdown shows Hebrew references, counts bookmarks, navigates and closes', () => {
  const { run, elements } = app();
  run('setBookmark(1); setBookmark(2); setBookmarkMenuOpen(true)');
  const menu = elements.get('#bookmarkMenu');
  assert.equal(elements.get('#bookmarkJump').textContent, 'סימניות (2)');
  assert.equal(menu.children[0].children[0].textContent, 'פרה ד:א');
  run('showMishna = (id) => { state.currentId = id; }');
  menu.children[1].click();
  assert.equal(run('state.currentId'), 2);
  assert.equal(menu.hidden, true);
  run('setBookmark(2); setBookmark(1)');
  assert.equal(elements.get('#bookmarkJump').disabled, true);
});

test('validates saved records and keeps an empty collection authoritative over legacy data', () => {
  const storage = new Map([
    ['kehatiBookmark', '3'],
    ['kehatiBookmarks', JSON.stringify({bookmarks: [], nextColor: 4})],
  ]);
  assert.equal(app(storage).run('bookmarks.length'), 0);
  storage.set('kehatiBookmarks', JSON.stringify({bookmarks: [
    {id: 1, color: 2}, {id: 1, color: 3}, {id: 999, color: 1}, {id: 2, color: -1},
  ], nextColor: 5}));
  assert.equal(app(storage).run('JSON.stringify(bookmarks)'), '[{"id":1,"color":2}]');
});

test('moves bookmarks across perakim and masechtot, preserving color and next color after reload', () => {
  const { run, storage } = app();
  run(`state.index.masechtot.push({id: 2, he_name: 'ברכות'});
    state.index.mishnayot[19].massechet_id = 2;
    state.index.mishnayot[19].perek = 9;
    setBookmark(1); setBookmark(2); moveBookmark(2, 20);`);
  assert.equal(run('JSON.stringify(bookmarks)'), '[{"id":1,"color":0},{"id":20,"color":1}]');
  assert.equal(run('nextBookmarkColor'), 2);
  assert.equal(app(storage).run('JSON.stringify(bookmarks)'), '[{"id":1,"color":0},{"id":20,"color":1}]');
});

test('moving onto an existing bookmark keeps the dragged color; invalid and same-location moves do nothing', () => {
  const { run } = app();
  run('setBookmark(1); setBookmark(2); moveBookmark(2, 1); moveBookmark(1, 1); moveBookmark(1, 999); moveBookmark(3, 4)');
  assert.equal(run('JSON.stringify(bookmarks)'), '[{"id":1,"color":1}]');
});

test('drag and drop moves the bookmark and canceled drags leave it in place', () => {
  const { run } = app();
  run(`setBookmark(1);
    globalThis.sourceElement = document.createElement('button');
    globalThis.targetElement = document.createElement('button');
    makeBookmarkDraggable(sourceElement, 1);
    enableBookmarkDrop(targetElement, 20);
    globalThis.event = { clientX: 100, clientY: 200, preventDefault() {}, stopPropagation() {}, dataTransfer: { setData() {}, setDragImage(preview, x, y) { this.preview = preview; this.x = x; this.y = y; } } };
    sourceElement.dragstart(event);
    sourceElement.dragend();`);
  assert.equal(run('bookmarks[0].id'), 1);
  assert.equal(run('event.dataTransfer.x'), 11.5);
  assert.equal(run('event.dataTransfer.y'), 17.25);
  run('sourceElement.dragstart(event); targetElement.drop(event)');
  assert.equal(run('bookmarks[0].id'), 20);
  assert.equal(run('draggedBookmarkId'), null);
});

test('long press lifts a colored bookmark and release moves it; movement before holding allows scrolling', () => {
  const { run, timers } = app();
  run(`setBookmark(1);
    globalThis.touchSource = document.createElement('button');
    globalThis.touchTarget = document.createElement('button');
    touchTarget.dataset = {id: '20'};
    document.elementFromPoint = () => ({closest: selector => selector === '.mishna-nav-row' ? touchTarget : null});
    els.sidebar.getBoundingClientRect = () => ({left: 0, right: 300, top: 0, bottom: 600});
    enableBookmarkTouchDrag(touchSource, 1);
    globalThis.touchEvent = {touches: [{clientX: 100, clientY: 200}], preventDefault() { this.prevented = true; }};
    touchSource.touchstart(touchEvent);`);
  assert.equal(timers.size, 1);
  [...timers.values()][0]();
  timers.clear();
  assert.equal(run('document.body.children[0].className'), 'bookmark-drag-preview');
  assert.equal(run('document.body.children[0].innerHTML'), run('BOOKMARK_ICON'));
  assert.equal(run('document.body.children[0].style.left'), '88.5px');
  assert.equal(run('document.body.children[0].style.top'), '182.75px');
  assert.equal(run('document.body.children[0].style.width'), '27.599999999999998px');
  run('touchSource.touchend(touchEvent)');
  assert.equal(run('bookmarks[0].id'), 20);
  assert.equal(run('bookmarks[0].color'), 0);
  assert.equal(run('touchEvent.prevented'), true);
  run(`enableBookmarkTouchDrag(touchSource, 20);
    touchSource.touchstart(touchEvent);
    touchEvent.touches[0].clientY = 250;
    touchEvent.prevented = false;
    touchSource.touchmove(touchEvent);`);
  assert.equal(timers.size, 0);
  assert.equal(run('touchEvent.prevented'), false);
});
