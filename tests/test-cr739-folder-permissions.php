<?php
/**
 * CR739: renaming, moving and deleting a folder needs more than upload_files.
 *
 * Usage: php tests/test-cr739-folder-permissions.php [path/to/plugin/root]
 *
 * Rule under test: a folder records its creator (term meta _tpf_mo_owner) when it is created.
 * Anyone with manage_categories (Editors, Administrators) may rename, move or delete any folder.
 * A user with only upload_files (Author) may rename, move or delete only folders they created,
 * and may delete one only if every item in it is one they could file themselves (CR339), so
 * deleting cannot un-file other users' media. Folders made before this fix have no owner and
 * need manage_categories. Creating folders still needs only upload_files. The same rule guards
 * core's Media > Folders screen through the edit_term / delete_term meta caps.
 *
 * Loads the real Taxonomy and FolderManager classes against WordPress stubs.
 * FAILS on the pre-fix code (an Author could rename, move and delete an admin's folder).
 */

define('ABSPATH', '/tmp/');
$root = $argv[1] ?? dirname(__DIR__);

// Users: 1 admin, 2 author, 3 editor.
$GLOBALS['caps'] = array(
    1 => array('upload_files', 'manage_categories', 'edit_others_posts'),
    2 => array('upload_files'),
    3 => array('upload_files', 'manage_categories', 'edit_others_posts'),
);
$GLOBALS['me'] = 2;
// Attachments: 10 author's own, 11 admin's.
$GLOBALS['att_owner'] = array(10 => 2, 11 => 1);
$GLOBALS['hooks'] = array();
$GLOBALS['json'] = null;
$GLOBALS['ops'] = array();

function reset_world() {
    // 5 admin's folder, 6 author's folder with only the author's media, 7 author's folder that
    // also holds the admin's media, 8 a folder created before owners were recorded.
    $GLOBALS['folders'] = array(
        5 => array('name' => 'Admin', 'parent' => 0),
        6 => array('name' => 'Mine', 'parent' => 0),
        7 => array('name' => 'Shared', 'parent' => 0),
        8 => array('name' => 'Legacy', 'parent' => 0),
    );
    $GLOBALS['meta'] = array(5 => array('_tpf_mo_owner' => 1), 6 => array('_tpf_mo_owner' => 2),
                             7 => array('_tpf_mo_owner' => 2), 8 => array());
    $GLOBALS['contents'] = array(5 => array(11), 6 => array(10), 7 => array(10, 11), 8 => array(10));
    $GLOBALS['ops'] = array();
}

class WP_Error { public $m; function __construct($c = '', $m = '') { $this->m = $m; } function get_error_message() { return $this->m; } }
class WP_Term { public $term_id; public $name; public $slug; public $parent; public $taxonomy = 'tpf_media_folder'; }
function add_action($h, $cb) { $GLOBALS['hooks'][$h][] = $cb; }
function add_filter($h, $cb) { $GLOBALS['hooks'][$h][] = $cb; }
function do_action($h, ...$a) { foreach ($GLOBALS['hooks'][$h] ?? array() as $cb) call_user_func_array($cb, $a); }
function __($s) { return $s; }
function _n($a, $b, $n) { return $n === 1 ? $a : $b; }
function absint($v) { return abs((int) $v); }
function sanitize_text_field($v) { return trim((string) $v); }
function check_ajax_referer() { return true; }
function is_wp_error($v) { return $v instanceof WP_Error; }
function get_current_user_id() { return $GLOBALS['me']; }
function user_can($user, $cap, ...$args) {
    $user = is_object($user) ? $user->ID : (int) $user;
    if ($cap === 'edit_post') {
        $owner = $GLOBALS['att_owner'][$args[0]] ?? null;
        return $owner === $user || in_array('edit_others_posts', $GLOBALS['caps'][$user] ?? array(), true);
    }
    if ($cap === 'edit_term' || $cap === 'delete_term') {
        // Core: map_meta_cap() maps to the taxonomy's edit_terms/delete_terms (upload_files), then filters.
        $caps = array('upload_files');
        foreach ($GLOBALS['hooks']['map_meta_cap'] ?? array() as $cb) $caps = call_user_func($cb, $caps, $cap, $user, $args);
        foreach ($caps as $c) if (!in_array($c, $GLOBALS['caps'][$user] ?? array(), true)) return false;
        return true;
    }
    return in_array($cap, $GLOBALS['caps'][$user] ?? array(), true);
}
function current_user_can($cap, ...$args) { return user_can($GLOBALS['me'], $cap, ...$args); }
function get_post_type($id) { return isset($GLOBALS['att_owner'][$id]) ? 'attachment' : false; }
function get_term($id) {
    $id = (int) $id;
    if (!isset($GLOBALS['folders'][$id])) return null;
    $t = new WP_Term();
    $t->term_id = $id; $t->name = $GLOBALS['folders'][$id]['name']; $t->slug = 's' . $id; $t->parent = $GLOBALS['folders'][$id]['parent'];
    return $t;
}
function get_term_meta($id, $key, $single = false) { return $GLOBALS['meta'][$id][$key] ?? ''; }
function update_term_meta($id, $key, $v) { $GLOBALS['meta'][$id][$key] = $v; return true; }
function add_term_meta($id, $key, $v) { if (!isset($GLOBALS['meta'][$id][$key])) $GLOBALS['meta'][$id][$key] = $v; return true; }
function get_ancestors() { return array(); }
function wp_insert_term($name, $tax, $args = array()) {
    $id = max(array_keys($GLOBALS['folders'])) + 1;
    $GLOBALS['folders'][$id] = array('name' => $name, 'parent' => $args['parent'] ?? 0);
    $GLOBALS['meta'][$id] = array();
    do_action('created_term', $id, $id, $tax, $args);
    do_action('created_' . $tax, $id, $id, $args);
    return array('term_id' => $id, 'term_taxonomy_id' => $id);
}
function wp_update_term($id, $tax, $data) { $GLOBALS['ops'][] = array('update', $id, $data); foreach ($data as $k => $v) $GLOBALS['folders'][$id][$k] = $v; return array('term_id' => $id); }
function wp_delete_term($id) { $GLOBALS['ops'][] = array('delete', $id); unset($GLOBALS['folders'][$id]); return true; }
function wp_set_object_terms($id, $terms) { $GLOBALS['ops'][] = array('set_terms', $id, $terms); return $terms; }
function get_posts($args) { return $GLOBALS['contents'][$args['tax_query'][0]['terms']] ?? array(); }
function wp_send_json_success($d = null) { $GLOBALS['json'] = array('success' => true, 'data' => $d); }
function wp_send_json_error($d = null) { $GLOBALS['json'] = array('success' => false, 'data' => $d); }

require $root . '/includes/Core/Taxonomy.php';
require $root . '/includes/Admin/FolderManager.php';

$fails = 0;
function check($name, $cond, $detail = '') {
    global $fails;
    echo ($cond ? 'ok   ' : 'FAIL ') . $name . (!$cond && $detail !== '' ? "  [$detail]" : '') . "\n";
    if (!$cond) $fails++;
}

$fm = TPFMediaOrganizer\Admin\FolderManager::get_instance();

function run($user, $action, $post) {
    $GLOBALS['me'] = $user;
    $GLOBALS['json'] = null;
    $GLOBALS['ops'] = array();
    $_POST = array('nonce' => 'n') + $post;
    $GLOBALS['fm']->{'ajax_' . $action . '_folder'}();
    return $GLOBALS['json'];
}
$GLOBALS['fm'] = $fm;
function denied($what, $r) {
    check("$what is refused", $r && $r['success'] === false, json_encode($r));
    check("$what changes nothing", $GLOBALS['ops'] === array(), json_encode($GLOBALS['ops']));
}
function allowed($what, $r) {
    check("$what is allowed", $r && $r['success'] === true, json_encode($r));
    check("$what reaches the database", $GLOBALS['ops'] !== array());
}

// Author against the admin's folder: the reported attack.
reset_world(); denied("Author renaming the admin's folder", run(2, 'rename', array('folder_id' => 5, 'name' => 'pwned')));
check("admin's folder keeps its name", $GLOBALS['folders'][5]['name'] === 'Admin', $GLOBALS['folders'][5]['name']);
reset_world(); denied("Author moving the admin's folder", run(2, 'move', array('folder_id' => 5, 'parent_id' => 6)));
reset_world(); denied("Author deleting the admin's folder", run(2, 'delete', array('folder_id' => 5)));
check("admin's folder still exists", isset($GLOBALS['folders'][5]));

// Author against a folder with no recorded owner (created before this fix).
reset_world(); denied('Author renaming an ownerless folder', run(2, 'rename', array('folder_id' => 8, 'name' => 'x')));
reset_world(); denied('Author deleting an ownerless folder', run(2, 'delete', array('folder_id' => 8)));

// Author managing their own folder keeps working.
reset_world(); allowed('Author renaming their own folder', run(2, 'rename', array('folder_id' => 6, 'name' => 'Mine 2')));
reset_world(); allowed('Author moving their own folder', run(2, 'move', array('folder_id' => 6, 'parent_id' => 7)));
reset_world(); allowed('Author deleting their own folder of their own media', run(2, 'delete', array('folder_id' => 6)));

// Author deleting their own folder that holds someone else's media would un-file it (CR339).
reset_world(); denied("Author deleting their folder that holds the admin's media", run(2, 'delete', array('folder_id' => 7)));

// Editors and admins still manage every folder.
reset_world(); allowed("Editor renaming the admin's folder", run(3, 'rename', array('folder_id' => 5, 'name' => 'Renamed')));
reset_world(); allowed('Editor moving an ownerless folder', run(3, 'move', array('folder_id' => 8, 'parent_id' => 5)));
reset_world(); allowed("Editor deleting the author's folder that holds others' media", run(3, 'delete', array('folder_id' => 7)));
reset_world(); allowed("Admin deleting the admin's folder", run(1, 'delete', array('folder_id' => 5)));

// Creating still needs only upload_files, and records the creator.
reset_world();
$r = run(2, 'create', array('name' => 'New', 'parent_id' => 0));
check('Author can still create a folder', $r && $r['success'] === true, json_encode($r));
$new = $r['data']['folder']['id'] ?? 0;
check('the new folder records the Author as owner', (int) ($GLOBALS['meta'][$new]['_tpf_mo_owner'] ?? 0) === 2,
      json_encode($GLOBALS['meta'][$new] ?? null));
allowed('Author renaming the folder they just created', run(2, 'rename', array('folder_id' => $new, 'name' => 'Newer')));

// Core's Media > Folders screen checks edit_term / delete_term per term.
reset_world();
check("core screen: Author cannot edit the admin's folder", !user_can(2, 'edit_term', 5));
check("core screen: Author cannot delete the admin's folder", !user_can(2, 'delete_term', 5));
check('core screen: Author cannot edit an ownerless folder', !user_can(2, 'edit_term', 8));
check('core screen: Author can edit their own folder', user_can(2, 'edit_term', 6));
check("core screen: Author cannot delete their folder holding others' media", !user_can(2, 'delete_term', 7));
check("core screen: Editor can delete the admin's folder", user_can(3, 'delete_term', 5));

echo "\nFAILURES: $fails\n";
exit($fails ? 1 : 0);
