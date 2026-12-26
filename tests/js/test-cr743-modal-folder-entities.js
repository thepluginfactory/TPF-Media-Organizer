/**
 * CR743: the media modal shows folder names with & < > " ' as typed, not as &amp; entities.
 *
 * Usage: node tests/js/test-cr743-modal-folder-entities.js [path/to/media-modal.js]
 *   (no npm deps: runs the real media-modal.js in a node vm with small jQuery / wp.media / DOM
 *   stubs. The DOM stub does what a browser does for the two elements the script makes:
 *   <textarea>.innerHTML = s parses entities into .value as plain text; <div>.textContent = s
 *   gives .innerHTML with & < > escaped.)
 *
 * WordPress stores term names through _wp_specialchars, so "R&D" reaches the modal as "R&amp;D":
 * nested in the localized folders array (wp_localize_script decodes only top-level scalars) and
 * in each attachment's tpfFolders. Checks the folder dropdown's option text and the folder tags in
 * the attachment details. Markup in a name must stay text.
 * FAILS on the pre-fix file: the dropdown read "R&amp;D" and the details HTML was escaped twice.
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

// --- DOM stub: entity decode / escape the way a browser does for these two elements -------------
const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return Object.prototype.hasOwnProperty.call(named, e.toLowerCase()) ? named[e.toLowerCase()] : m;
  });
}
const escapeText = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const document = {
  createElement(tag) {
    const node = { tag, _text: '' };
    if (tag === 'textarea') {
      Object.defineProperty(node, 'innerHTML', { set(v) { node._text = decode(String(v)); }, get() { return escapeText(node._text); } });
      Object.defineProperty(node, 'value', { get() { return node._text; } });
    } else {
      Object.defineProperty(node, 'textContent', { set(v) { node._text = v == null ? '' : String(v); }, get() { return node._text; } });
      Object.defineProperty(node, 'innerHTML', { get() { return escapeText(node._text); } });
    }
    return node;
  },
};

// --- jQuery stub: just enough for render() of the dropdown and the details panel ----------------
function q(html) {
  const o = {
    html: html || '', children: [], textValue: undefined, value: undefined,
    append(x) { o.children.push(x); return o; },
    empty() { o.children = []; return o; },
    val(v) { if (v === undefined) return o.value; o.value = v; return o; },
    text(t) { o.textValue = t; return o; },
    find() { return Object.assign(q(), { length: 0 }); },
  };
  return o;
}
// Serialise what the details view appended as HTML.
function htmlOf(node) {
  if (typeof node === 'string') return node;
  return node.html.replace(/<\/div>$/, '') + node.children.map(htmlOf).join('') + (node.html.endsWith('</div>') ? '</div>' : '');
}
// What a browser shows for an HTML fragment (tags dropped, entities decoded).
const shownText = html => decode(html.replace(/<[^>]*>/g, ''));

const $ = function(x) { return q(typeof x === 'string' ? x : ''); };
$.ajaxPrefilter = () => {};

function extend(proto) {
  const Parent = this;
  function Child() {}
  Child.prototype = Object.assign(Object.create(Parent.prototype || {}), proto);
  Child.extend = extend;
  return Child;
}
function Base() {}
Base.prototype.initialize = function() {};
Base.prototype.render = function() { return this; };
Base.extend = extend;

const cases = [
  // [stored by WordPress, shown to the user]
  ['R&amp;D', 'R&D'],
  ['A &lt;b&gt; &quot;q&quot; &#039;s&#039;', 'A <b> "q" \'s\''],
  ['&lt;img src=x onerror=alert(1)&gt;', '<img src=x onerror=alert(1)>'],
  ['Plain', 'Plain'],
];

for (const [stored, shown] of cases) {
  const wp = { media: { View: Base, view: { AttachmentsBrowser: Base, Attachment: { Details: Base } }, model: { Query: Base } } };
  const ctx = {
    jQuery: $, wp, document,
    tpfMediaOrganizerModal: {
      folders: [{ id: 5, name: stored, depth: 0, count: 0 }],
      settings: { showUncategorized: false },
      strings: { allFolders: 'All Folders', uncategorized: 'Uncategorized', filterLabel: 'Filter by Folder' },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: file });

  // Folder dropdown in the modal toolbar.
  const dd = Object.create(wp.media.view.TPFFolderFilter.prototype);
  dd.model = { get: () => '' };
  dd.$el = q('<select>');
  dd.createFilters();
  dd.render();
  const opt = dd.$el.children.find(o => o.value === 'folder_5');
  check(`${JSON.stringify(stored)}: dropdown option reads ${JSON.stringify(shown)}`,
        opt && opt.textValue === shown, opt ? opt.textValue : 'no option');

  // Attachment details: folder tags.
  const info = q('<div class="attachment-info"></div>');
  info.find = () => Object.assign(q(), { length: 0 });
  const details = Object.create(wp.media.view.Attachment.Details.prototype);
  details.model = { get: k => (k === 'tpfFolders' ? [{ id: 5, name: stored, slug: 's5' }] : undefined) };
  details.$el = { find: () => info };
  details.render();
  const html = htmlOf(info);
  const tag = html.match(/<span class="tpf-mo-folder-tag"><span class="dashicons dashicons-category"><\/span>([\s\S]*?)<\/span>/);
  const tagHtml = tag ? tag[1] : undefined;
  check(`${JSON.stringify(stored)}: details folder tag reads ${JSON.stringify(shown)}`,
        tagHtml !== undefined && shownText(tagHtml) === shown, tagHtml);
  check(`${JSON.stringify(stored)}: details folder tag creates no markup`,
        tagHtml !== undefined && !/[<>]/.test(tagHtml), tagHtml);
}

console.log(`\nFAILURES: ${fails}`);
process.exit(fails ? 1 : 0);
