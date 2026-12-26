/**
 * CR740: the media-modal folder filter must follow the library being queried, not the last
 * dropdown the user touched.
 *
 * Usage: node tests/js/test-cr740-modal-folder-filter.js [path/to/media-modal.js]
 *   (no npm deps: runs the real media-modal.js in a node vm with small jQuery / wp.media stubs)
 *
 * The request strings below are exactly what jQuery.param() makes from wp.media's
 * query-attachments call (checked against real jQuery 3): the library's props travel as
 * query[...] keys, e.g. query%5Btpf_media_folder%5D=5.
 *
 * The user picks folder 5 in the modal's folder dropdown, then:
 *  (1) clicks "All Media" in the sidebar (props now tpf_media_folder=''), and
 *  (2) opens a fresh frame such as Featured Image (no folder prop at all).
 * Neither request may be filtered to folder 5. FAILS on the pre-fix file: a module-level
 * currentModalFolder set by the dropdown was appended to every later query-attachments request.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const file = process.argv[2] || path.join(__dirname, '..', '..', 'assets', 'js', 'media-modal.js');
const src = fs.readFileSync(file, 'utf8');

let fails = 0;
function check(name, cond, detail) {
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (!cond && detail !== undefined ? `  [${detail}]` : ''));
  if (!cond) fails++;
}

function extend(proto) {
  const Parent = this;
  function Child() {}
  Child.prototype = Object.assign(Object.create(Parent.prototype || {}), proto);
  Child.extend = extend;
  return Child;
}
function Base() {}
Base.prototype.initialize = function() {};
Base.extend = extend;

const prefilters = [];
const $ = function() { throw new Error('no DOM expected in this test'); };
$.ajaxPrefilter = fn => prefilters.push(fn);

const wp = {
  media: {
    View: Base,
    view: { AttachmentsBrowser: Base, Attachment: { Details: Base } },
    model: { Query: Base },
  },
};
const ctx = {
  jQuery: $,
  wp,
  // CR743's decodeEntities() uses a textarea; these plain names need no decoding.
  document: { createElement: () => ({ set innerHTML(v) { this.value = v; } }) },
  tpfMediaOrganizerModal: {
    folders: [{ id: 5, name: 'Logos', depth: 0, count: 2 }, { id: 9, name: 'Team', depth: 0, count: 1 }],
    settings: { showUncategorized: true },
    strings: { allFolders: 'All Folders', uncategorized: 'Uncategorized' },
  },
};
vm.createContext(ctx);
vm.runInContext(src, ctx, { filename: file });

check('media-modal.js registers an ajaxPrefilter', prefilters.length === 1, prefilters.length);
check('media-modal.js defines the folder dropdown view', typeof wp.media.view.TPFFolderFilter === 'function');

// The modal's folder dropdown, as created in AttachmentsBrowser.createToolbar().
function dropdown() {
  const props = {};
  const view = Object.create(wp.media.view.TPFFolderFilter.prototype);
  view.model = { set: p => Object.assign(props, p), get: k => props[k] };
  view.createFilters();
  view.pick = key => { view.$el = { val: () => key }; view.change(); };
  view.props = props;
  return view;
}

// Run every registered prefilter the way jQuery does: on the already-serialised data string.
function send(data) {
  const options = { data, url: '/wp-admin/admin-ajax.php' };
  prefilters.forEach(fn => fn(options, { data }, {}));
  return options.data;
}
const topLevel = data => {
  const m = data.match(/(?:^|&)tpf_media_folder=([^&]*)/g);
  return m ? m.map(s => decodeURIComponent(s.replace(/^&?tpf_media_folder=/, ''))) : [];
};
const req = (folderProp, postId) => 'action=query-attachments&post_id=' + (postId || 0) +
  (folderProp === undefined ? '' : '&query%5Btpf_media_folder%5D=' + encodeURIComponent(folderProp)) +
  '&query%5Borderby%5D=date&query%5Border%5D=DESC&query%5Bposts_per_page%5D=80&query%5Bpaged%5D=1';

// The dropdown still filters its own library.
const dd = dropdown();
dd.pick('folder_5');
check('picking folder 5 sets the library prop', dd.props.tpf_media_folder === '5', dd.props.tpf_media_folder);
let out = send(req('5'));
check('the library query for folder 5 is sent with tpf_media_folder=5', topLevel(out).join() === '5', out);

dd.pick('uncategorized');
out = send(req('uncategorized'));
check('the library query for Uncategorized is sent with tpf_media_folder=uncategorized',
  topLevel(out).join() === 'uncategorized', out);

// (1) Folder 5 picked in the dropdown, then the sidebar's "All Media" sets props to ''.
dd.pick('folder_5');
out = send(req(''));
check('after the sidebar picks All Media, the request is not filtered to folder 5', topLevel(out).length === 0, out);

// (2) Folder 5 picked in one frame, then a new frame (e.g. Featured Image) opens with no folder prop.
dd.pick('folder_5');
out = send(req(undefined, 12));
check('a new media frame with no folder is not silently filtered to folder 5', topLevel(out).length === 0, out);

// A second dropdown in another frame on folder 9 is not overridden by the first one.
const dd2 = dropdown();
dd2.pick('folder_9');
out = send(req('5'));
check("frame A's folder-5 query still asks for folder 5 after frame B picked 9", topLevel(out).join() === '5', out);

// Unrelated admin-ajax calls are left alone.
const other = 'action=save-attachment&id=10&nonce=n';
check('non query-attachments requests are untouched', send(other) === other, send(other));

console.log('\nFAILURES: ' + fails);
process.exit(fails ? 1 : 0);
