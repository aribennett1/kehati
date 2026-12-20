const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(`${__dirname}/../app.js`, 'utf8').replace(/init\(\)\.catch\([\s\S]*$/, '');

function element() {
  return {
    hidden: true, children: [], attributes: {}, style: { setProperty() {} },
    classList: { toggle() {} },
    setAttribute(name, value) { this.attributes[name] = value; },
    removeAttribute(name) { delete this.attributes[name]; },
    replaceChildren() { this.children = []; },
    append(child) { this.children.push(child); },
    addEventListener(name, handler) { this[name] = handler; },
    focus() { this.focused = true; },
  };
}

function app(storage = new Map()) {
  const elements = new Map();
  const context = vm.createContext({
    navigator: {},
    document: {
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
  return { run, storage, elements };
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
