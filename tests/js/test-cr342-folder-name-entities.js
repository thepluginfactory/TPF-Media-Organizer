/**
 * CR342: a folder name holding & < > " ' shows as typed in the sidebar, not as &amp; etc.
 *
 * Usage: NODE_PATH=<folder with jsdom + jquery in node_modules> node tests/js/test-cr342-folder-name-entities.js [path/to/media-library.js]
 *   (one-off setup: cd /tmp/h && npm i jsdom jquery)
 *
 * WordPress stores term names through _wp_specialchars, so "Logos & Icons" reaches the script as
 * "Logos &amp; Icons" (wp_localize_script does not decode the nested folders array). Loads the real
 * media-library.js into jsdom with real jQuery, builds sidebar items from such stored names and
 * checks the visible text and the rename input. Markup in a name must stay text.
 * FAILS on the pre-fix file: escapeHtml re-encoded the stored name, so the sidebar read "Logos &amp; Icons".
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const file = process.argv[2] || path.join(__dirname, '..', '..', 'assets', 'js', 'media-library.js');
const src = fs.readFileSync(file, 'utf8');
const close = src.lastIndexOf('})(jQuery);');
if (close < 0) throw new Error('media-library.js no longer ends with })(jQuery);');
const exposed = src.slice(0, close) + 'window.__tpfMO = TPF_MediaOrganizer;\n' + src.slice(close);

let fails = 0;
function check(name, cond, detail) {
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (!cond && detail !== undefined ? `  [${detail}]` : ''));
  if (!cond) fails++;
}

const cases = [
  // [stored by WordPress, shown to the user]
  ['Logos &amp; Icons', 'Logos & Icons'],
  ['A &lt;b&gt; &quot;q&quot; &#039;s&#039;', 'A <b> "q" \'s\''],
  ['&lt;img src=x onerror=window.__pwned=1&gt;', '<img src=x onerror=window.__pwned=1>'],
  ['Plain', 'Plain'],
];

for (const [stored, shown] of cases) {
  const dom = new JSDOM('<!DOCTYPE html><body></body>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.eval(fs.readFileSync(require.resolve('jquery'), 'utf8'));
  w.eval(exposed);
  const $ = w.jQuery;
  const mo = w.__tpfMO;
  mo.settings = { showFolderCount: true, folderTreeExpanded: true };
  mo.strings = {};

  const $item = mo.createFolderItem({ id: 5, name: stored, count: 2,
    children: [{ id: 6, name: stored, count: 0, children: [] }] });
  $('<ul></ul>').append($item).appendTo(w.document.body);

  const names = [...w.document.querySelectorAll('.tpf-mo-folder-name')].map(n => n.textContent);
  check(`${JSON.stringify(stored)}: sidebar shows ${JSON.stringify(shown)}`,
        names.length === 2 && names.every(n => n === shown), JSON.stringify(names));
  check(`${JSON.stringify(stored)}: no markup created`,
        !w.document.querySelector('.tpf-mo-folder-name *') && !w.__pwned);

  mo.startRename('5');
  const input = w.document.querySelector('.tpf-mo-rename-input');
  check(`${JSON.stringify(stored)}: rename input pre-filled with ${JSON.stringify(shown)}`,
        input && input.value === shown, input ? input.value : 'no input');
}

console.log(`\nFAILURES: ${fails}`);
process.exit(fails ? 1 : 0);
