<?php
/**
 * CR742: filing into a deleted or nonexistent folder must not strip items of their folders.
 *
 * Usage: php tests/test-cr742-missing-folder.php [path/to/plugin/root]
 *
 * Folder 3 exists and holds attachments 10 and 11. Folder 99 was deleted in another tab, but a
 * stale sidebar / bulk-action menu still offers it. wp_set_object_terms() is stubbed the way core
 * behaves: an int term ID that doesn't exist is skipped, the item's other terms are still
 * replaced (append=false), and an empty array comes back, not a WP_Error.
 *
 * Every filing path (sidebar drop ajax_assign_folder, ajax_bulk_assign move/add, list-table
 * "Move to:" bulk action) is sent folder 99: each must refuse, leave 10 and 11 in folder 3, and
 * not report items moved. Filing into folder 3 and "remove from folders" (0) still work.
 * FAILS on the pre-fix code: the items lost folder 3 and the reply said "2 items moved".
 *
 * Loads the real Taxonomy, FolderManager and BulkActions classes against WordPress stubs.
 */

define('ABSPATH', '/tmp/');
$root = $argv[1] ?? dirname(__DIR__);

$GLOBALS['folders'] = array(3 => 'Logos', 4 => 'Team');
$GLOBALS['json'] = null;

class WP_Error {}
class WP_Term { public $term_id; public $name; public $slug; public $parent = 0; public $taxonomy = 'tpf_media_folder'; }
function add_action() {}
function add_filter() {}
function __($s) { return $s; }
function _n($a, $b, $n) { return $n === 1 ? $a : $b; }
function esc_html($s) { return htmlspecialchars((string) $s, ENT_QUOTES); }
function esc_html__($s) { return esc_html($s); }
function absint($v) { return abs((int) $v); }
function sanitize_text_field($v) { return trim((string) $v); }
function check_ajax_referer() { return true; }
function is_wp_error($v) { return $v instanceof WP_Error; }
function get_post_type($id) { return 'attachment'; }
function current_user_can($cap, $id = null) { return true; }
function get_term($id, $tax = '') {
    $id = (int) $id;
    if (!isset($GLOBALS['folders'][$id])) return null;
    $t = new WP_Term(); $t->term_id = $id; $t->name = $GLOBALS['folders'][$id]; $t->slug = 's' . $id;
    return $t;
}
function wp_get_object_terms($id) { return $GLOBALS['terms'][$id] ?? array(); }
function wp_set_object_terms($id, $terms, $tax = '', $append = false) {
    // Core: unknown int term IDs are skipped; with append=false the old terms are replaced anyway.
    $kept = array();
    foreach ((array) $terms as $t) {
        if (isset($GLOBALS['folders'][(int) $t])) $kept[] = (int) $t;
    }
    $GLOBALS['terms'][$id] = $append ? array_values(array_unique(array_merge($GLOBALS['terms'][$id] ?? array(), $kept))) : $kept;
    return $kept;
}
function wp_update_term_count_now() {}
function clean_term_cache() {}
function add_query_arg($a, $url) { return $url . '?' . http_build_query($a); }
function wp_send_json_success($d = null) { $GLOBALS['json'] = array('success' => true, 'data' => $d); }
function wp_send_json_error($d = null) { $GLOBALS['json'] = array('success' => false, 'data' => $d); }

require $root . '/includes/Core/Taxonomy.php';
require $root . '/includes/Admin/FolderManager.php';
require $root . '/includes/Admin/BulkActions.php';

$fails = 0;
function check($name, $cond, $detail = '') {
    global $fails;
    echo ($cond ? 'ok   ' : 'FAIL ') . $name . (!$cond && $detail !== '' ? "  [$detail]" : '') . "\n";
    if (!$cond) $fails++;
}
function reset_world() { $GLOBALS['terms'] = array(10 => array(3), 11 => array(3)); $GLOBALS['json'] = null; }
function kept_folders($what) {
    check("$what: items keep their folder", $GLOBALS['terms'] === array(10 => array(3), 11 => array(3)), json_encode($GLOBALS['terms']));
}
function refused($what) {
    $j = $GLOBALS['json'];
    check("$what: reply is an error, not success", $j && $j['success'] === false, json_encode($j));
}

$fm = TPFMediaOrganizer\Admin\FolderManager::get_instance();
$ba = TPFMediaOrganizer\Admin\BulkActions::get_instance();
$ids = array(10, 11);

// The reported case: drop on a deleted folder from a stale sidebar.
reset_world();
$_POST = array('nonce' => 'n', 'attachment_ids' => $ids, 'folder_id' => 99);
$fm->ajax_assign_folder();
kept_folders('sidebar drop on deleted folder');
refused('sidebar drop on deleted folder');

reset_world();
$_POST = array('nonce' => 'n', 'attachment_ids' => $ids, 'folder_id' => 99, 'action_type' => 'move');
$ba->ajax_bulk_assign();
kept_folders('ajax_bulk_assign move to deleted folder');
refused('ajax_bulk_assign move to deleted folder');

reset_world();
$_POST = array('nonce' => 'n', 'attachment_ids' => $ids, 'folder_id' => 99, 'action_type' => 'add');
$ba->ajax_bulk_assign();
kept_folders('ajax_bulk_assign add to deleted folder');
refused('ajax_bulk_assign add to deleted folder');

reset_world();
$url = $ba->handle_bulk_action('upload.php', 'tpf_mo_move_99', $ids);
kept_folders('list-table "Move to:" deleted folder');
check('list-table "Move to:" deleted folder: reports 0 processed', strpos($url, 'tpf_mo_processed=0') !== false, $url);
$_GET = array('tpf_mo_bulk_action' => 'tpf_mo_move_99', 'tpf_mo_processed' => '0');
ob_start(); $ba->bulk_action_notice(); $notice = ob_get_clean();
check('list-table "Move to:" deleted folder: shows an error notice', strpos($notice, 'notice-error') !== false && strpos($notice, 'no longer exists') !== false, $notice);
$_GET = array();

// Direct helper: a missing folder is a failure, not success.
reset_world();
check('assign_to_folder() returns false for a missing folder', TPFMediaOrganizer\Core\Taxonomy::assign_to_folder(10, 99) === false);
kept_folders('assign_to_folder() to missing folder');

// Real folders and "no folder" still work.
reset_world();
$_POST = array('nonce' => 'n', 'attachment_ids' => $ids, 'folder_id' => 4);
$fm->ajax_assign_folder();
check('sidebar drop on an existing folder files the items', $GLOBALS['terms'] === array(10 => array(4), 11 => array(4)), json_encode($GLOBALS['terms']));
check('sidebar drop on an existing folder replies success', $GLOBALS['json']['success'] === true, json_encode($GLOBALS['json']));

reset_world();
$_POST = array('nonce' => 'n', 'attachment_ids' => $ids, 'folder_id' => 0);
$fm->ajax_assign_folder();
check('drop on Uncategorized (0) still clears folders', $GLOBALS['terms'] === array(10 => array(), 11 => array()), json_encode($GLOBALS['terms']));
check('drop on Uncategorized (0) replies success', $GLOBALS['json']['success'] === true, json_encode($GLOBALS['json']));

reset_world();
$_POST = array('nonce' => 'n', 'attachment_ids' => $ids, 'folder_id' => 4, 'action_type' => 'add');
$ba->ajax_bulk_assign();
check('ajax_bulk_assign add to an existing folder still adds', $GLOBALS['terms'] === array(10 => array(3, 4), 11 => array(3, 4)), json_encode($GLOBALS['terms']));

reset_world();
$url = $ba->handle_bulk_action('upload.php', 'tpf_mo_move_4', $ids);
check('list-table "Move to:" existing folder processes both', strpos($url, 'tpf_mo_processed=2') !== false, $url);

echo "\nFAILURES: $fails\n";
exit($fails ? 1 : 0);
