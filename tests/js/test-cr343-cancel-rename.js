/**
 * CR343: cancelling or failing a folder rename puts back the saved name, not the typed one.
 *
 * Usage: NODE_PATH=<folder with jsdom + jquery in node_modules> node tests/js/test-cr343-cancel-rename.js [path/to/media-library.js]
 *   (one-off setup: cd /tmp/h && npm i jsdom jquery)
 *
 * Loads the real media-library.js into jsdom with real jQuery, starts a rename, types a new name,
 * then (1) presses Escape, (2) gets a server "duplicate name" reply, (3) gets an AJAX error.
 * Each time the sidebar must show the original name.
 * FAILS on the pre-fix file: cancelRename() wrote back $input.val(), the unsaved typed text.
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

function setup(ajaxReply) {
  const dom = new JSDOM('<!DOCTYPE html><body></body>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.eval(fs.readFileSync(require.resolve('jquery'), 'utf8'));
  w.eval(exposed);
  const $ = w.jQuery;
  const mo = w.__tpfMO;
  mo.settings = {};
  mo.strings = { errorOccurred: 'An error occurred' };
  w.tpfMediaOrganizer = { ajaxUrl: '/wp-admin/admin-ajax.php', nonce: 'n' };
  $.ajax = function(opts) { ajaxReply(opts); };
  mo.bindEvents();
  $('<ul><li class="tpf-mo-folder-item" data-folder-id="5"><a class="tpf-mo-folder-link">' +
    '<span class="tpf-mo-folder-name"></span></a></li></ul>').appendTo(w.document.body)
    .find('.tpf-mo-folder-name').text('Logos');
  mo.startRename('5');
  const input = w.document.querySelector('.tpf-mo-rename-input');
  input.value = 'Logos 2024';
  return { w, $, mo, input };
}
const shown = w => w.document.querySelector('.tpf-mo-folder-name').textContent;

// 1. Escape (global keyup handler) after typing.
{
  const { w, $ } = setup(() => { throw new Error('no request expected'); });
  $(w.document).trigger($.Event('keyup', { key: 'Escape' }));
  check('Escape after typing shows the saved name', shown(w) === 'Logos', shown(w));
  check('Escape closes the input', !w.document.querySelector('.tpf-mo-rename-input'));
}

// 2. Server rejects the rename (duplicate name).
{
  const { w, $, input } = setup(o => o.success({ success: false, data: { message: 'A folder with this name already exists' } }));
  $(input).trigger($.Event('keypress', { which: 13 }));
  check('rejected rename shows the saved name', shown(w) === 'Logos', shown(w));
}

// 3. AJAX error.
{
  const { w, $, input } = setup(o => o.error());
  $(input).trigger($.Event('keypress', { which: 13 }));
  check('failed request shows the saved name', shown(w) === 'Logos', shown(w));
}

// 4. A name with markup characters is restored as text.
{
  const dom = setup(() => {});
  const { w, $, mo } = dom;
  w.document.querySelector('.tpf-mo-folder-name').textContent = '<b>x</b>';
  mo.startRename('5');
  w.document.querySelector('.tpf-mo-rename-input').value = 'other';
  mo.cancelRename();
  check('markup in a name is restored as text', shown(w) === '<b>x</b>' && !w.document.querySelector('.tpf-mo-folder-name b'), shown(w));
}

console.log(`\nFAILURES: ${fails}`);
process.exit(fails ? 1 : 0);
