/**
 * CR741: dragging an item that is NOT selected files that item, not the current selection.
 *
 * Usage: node tests/js/test-cr741-drag-unselected.js [path/to/media-library.js]
 *   (no npm deps: runs the real media-library.js in a node vm with a small jQuery stub that
 *   models only what initDragDrop touches: delegated mouseenter, draggable/droppable options,
 *   .selected, data('id'), closest().data('folder-id'))
 *
 * Grid: items 1 and 2 are selected (bulk select), item 3 is not.
 *  - drag item 3 onto folder 7  -> only [3] is filed (the reported bug: [1, 2] were filed)
 *  - drag item 1 onto folder 7  -> the selection [1, 2] is filed (multi-drag still works)
 *  - nothing selected, drag 3   -> [3]
 * FAILS on the pre-fix file: the helper always took '.attachments .attachment.selected' when
 * anything was selected, whichever item was being dragged.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const file = process.argv[2] || path.join(__dirname, '..', '..', 'assets', 'js', 'media-library.js');
const src = fs.readFileSync(file, 'utf8');
const close = src.lastIndexOf('})(jQuery);');
if (close < 0) throw new Error('media-library.js no longer ends with })(jQuery);');
const exposed = src.slice(0, close) + 'globalThis.__tpfMO = TPF_MediaOrganizer;\n' + src.slice(close);

let fails = 0;
function check(name, cond, detail) {
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (!cond && detail !== undefined ? `  [${detail}]` : ''));
  if (!cond) fails++;
}

// --- minimal DOM-ish model -------------------------------------------------------------
function el(kind, attrs) { return Object.assign({ kind, classes: new Set(), data: {} }, attrs); }
let grid = [];
const folderItem = el('folder-item', { data: { 'folder-id': 7 } });
const folderLink = el('folder-link', { parent: folderItem });
const document = el('document');
const delegated = {};

function wrap(list) {
  const w = {
    length: list.length,
    on(evt, sel, fn) { delegated[evt + ' ' + sel] = fn; return w; },
    ready() { return w; },
    hasClass(c) { return list.some(e => e.classes.has(c)); },
    addClass(c) { list.forEach(e => e.classes.add(c)); return w; },
    removeClass(c) { list.forEach(e => e.classes.delete(c)); return w; },
    data(k) {
      const e = list[0];
      if (!e) return undefined;
      if (k === 'id') return e.id;
      return e.data[k];
    },
    draggable(opts) { list.forEach(e => { e.data['ui-draggable'] = opts; }); return w; },
    droppable(opts) { list.forEach(e => { e.data['ui-droppable'] = opts; }); return w; },
    closest() { return wrap(list.map(e => e.parent).filter(Boolean)); },
    map(fn) { const out = list.map((e, i) => fn.call(e, i, e)); return { get: () => out }; },
    each(fn) { list.forEach((e, i) => fn.call(e, i, e)); return w; },
  };
  return w;
}
function $(x) {
  if (x === document) return wrap([document]);
  if (typeof x === 'string') {
    if (x.trim().charAt(0) === '<') return wrap([el('html', { html: x })]);
    if (x === '.attachments .attachment.selected') return wrap(grid.filter(e => e.classes.has('selected')));
    if (x === '.attachments .attachment') return wrap(grid);
    return wrap([]);
  }
  if (x && x.kind) return wrap([x]);
  return wrap([]);
}
$.ajaxPrefilter = () => {};
$.ajax = () => { throw new Error('no AJAX expected'); };

const ctx = { jQuery: $, document, window: { location: { search: '' } }, console };
vm.createContext(ctx);
vm.runInContext(exposed, ctx);
const mo = ctx.__tpfMO;
mo.settings = { enableDragDrop: true };
mo.strings = {};
const filed = [];
mo.assignToFolder = (ids, folder) => filed.push({ ids: ids.slice(), folder });
mo.initDragDrop();

function dragAndDrop(item) {
  delegated['mouseenter .attachments .attachment'].call(item);
  const drag = item.data['ui-draggable'];
  drag.helper.call(item, {});
  delegated['mouseenter .tpf-mo-folder-link'].call(folderLink);
  folderLink.data['ui-droppable'].drop.call(folderLink, {}, {});
  return filed.pop();
}
function setGrid(selectedIds) {
  grid = [1, 2, 3].map(id => el('attachment', { id }));
  grid.forEach(e => { if (selectedIds.includes(e.id)) e.classes.add('selected'); });
}

setGrid([1, 2]);
let r = dragAndDrop(grid[2]);
check('items 1,2 selected, drag unselected item 3: only item 3 is filed', r && JSON.stringify(r.ids) === '[3]', JSON.stringify(r));
check('... into the folder it was dropped on', r && r.folder === 7, JSON.stringify(r));

setGrid([1, 2]);
r = dragAndDrop(grid[0]);
check('items 1,2 selected, drag selected item 1: the whole selection is filed', r && JSON.stringify(r.ids) === '[1,2]', JSON.stringify(r));

setGrid([]);
r = dragAndDrop(grid[2]);
check('nothing selected, drag item 3: item 3 is filed', r && JSON.stringify(r.ids) === '[3]', JSON.stringify(r));

console.log(`\nFAILURES: ${fails}`);
process.exit(fails ? 1 : 0);
