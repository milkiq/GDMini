extends SceneTree

const CONFIG := "res://gdmini.json"
const LEGACY := "res://gdmini.packages.json"
var panel

func _initialize():
    run.call_deferred()

func must(ok: bool, detail: String):
    if not ok:
        push_error("WORKBENCH_TEST " + detail + "\n" + panel.status_label.text + "\n" + panel.log_box.text)
        quit(16)

func write_config(text: String, path := CONFIG):
    var file := FileAccess.open(path, FileAccess.WRITE)
    file.store_string(text)
    file.close()

func choose_target(id: String):
    for i in range(panel.TARGETS.size()):
        if panel.TARGETS[i].id == id:
            panel.target_opt.select(i)
            panel.target_opt.item_selected.emit(i)
            return
    must(false, "missing target " + id)

func wait_for_job():
    must(panel.worker != null, "no background job")
    while panel.worker != null:
        await process_frame
    must(not panel.save_btn.disabled and not panel.reload_btn.disabled, "still busy")

func check_bad_configs():
    for text in ['{"version":', '[]', '{"options":"bad"}', '{"options":{"trusted_plugins":"false"}}',
            '{"options":{"single_package":"false"}}', '{"packages":{"packages":null}}',
            '{"packages":{"strategy":"unknown"}}', '{"packages":{"strategy":"startup","prefetch":"first_present"}}',
            '{"a":1,}']:
        write_config(text)
        panel._load_config()
        must(panel.save_btn.disabled and panel.review_btn.disabled and panel.build_btn.disabled, "bad file enabled")
        must(not panel._save_config(), "invalid config saved")
        panel._run_review()
        panel._run_build()
        must(panel.worker == null and FileAccess.get_file_as_string(CONFIG) == text, "overwrote " + text)
    DirAccess.remove_absolute(ProjectSettings.globalize_path(CONFIG))
    write_config("{", LEGACY)
    panel._load_config()
    must(not panel._save_config() and not FileAccess.file_exists(CONFIG), "masked invalid legacy rules")
    DirAccess.remove_absolute(ProjectSettings.globalize_path(LEGACY))

func check_preservation():
    write_config("""{
        "extension":{"id":9007199254740993},
        "options":{"custom":["keep"],"trusted_plugins":false},
        "platforms":{"wechat":{"setting":{"autoAudits":true},"networkTimeout":{"request":5000}},
            "other":{"id":1}},
        "packages":{"version":1,"main_budget":0,"total_budget":0,
            "packages":[{"name":"reef","roots":["res://reef/lagoon.tscn"],"budget":0,"prefetch":"manual"}],
            "media":{"audio":{"wav_to_mp3_kbps":96,"mp3_kbps":80}}}
    }""")
    panel.reload_btn.pressed.emit()
    must(panel.main_budget_edit.text == "0" and panel.total_budget_edit.text == "0" and
        panel.pkg_rows[0].budget.text == "0", "zero budgets not loaded")
    panel.media_edits.mp3_kbps.clear()
    panel.plat_fields.wechat.setting.enhance.button_pressed = false
    panel.touch_edit.text = "res://controls.json"
    must(panel._save_config(), "write config with extensions")
    var saved := FileAccess.get_file_as_string(CONFIG)
    var data = JSON.parse_string(saved)
    must(saved.contains("9007199254740993") and data.options.custom == ["keep"] and
        data.options.touch_layout == "res://controls.json" and data.platforms.other.id == 1 and
        data.platforms.wechat.setting.autoAudits and not data.platforms.wechat.setting.enhance, "lost extension")
    must(data.packages.main_budget == 0 and data.packages.total_budget == 0 and
        data.packages.packages[0].budget == 0 and data.packages.packages[0].prefetch == "manual" and
        data.packages.media.audio.wav_to_mp3_kbps == 96 and not data.packages.media.audio.has("mp3_kbps"),
        "lost budget or audio")
    write_config(saved + "\n")
    panel.touch_edit.clear()
    must(not panel._save_config() and panel.status_label.text.contains("外部"), "external edit detection")
    panel._run_review()
    panel._run_build()
    must(panel.worker == null and FileAccess.get_file_as_string(CONFIG) == saved + "\n", "stale form used")
    panel.reload_btn.pressed.emit()
    var dialog = panel.get_child(-1)
    must(dialog is ConfirmationDialog and panel.touch_edit.text.is_empty(), "reload discarded unsaved edits")
    dialog.get_ok_button().pressed.emit()
    must(panel.touch_edit.text == "res://controls.json" and panel._save_config(), "reload after external edit")
    DirAccess.remove_absolute(ProjectSettings.globalize_path(CONFIG))
    must(not panel._save_config() and not FileAccess.file_exists(CONFIG), "recreated externally removed config")
    panel._load_config()
    must(panel.plat_fields.wechat.networkTimeout.request.text == "10000" and
        panel.plat_fields.wechat.setting.enhance.button_pressed and panel.touch_edit.text.is_empty(), "stale fields")

func check_module():
    must(panel._collect_config().renderer == "webgl2", "expected default renderer")
    choose_target("module")
    must(panel.renderer_opt.disabled and panel._collect_config().renderer == "canvas2d", "stale module renderer")
    panel.output_dir_edit.text = "../workbench-module"
    var sdk := OS.get_environment("GDMINI_SDK")
    OS.unset_environment("GDMINI_SDK")
    panel._run_build()
    OS.set_environment("GDMINI_SDK", sdk)
    must(panel.worker == null and not FileAccess.file_exists(CONFIG), "saved before checking tools")
    panel._run_review()
    await wait_for_job()
    must(not FileAccess.file_exists(CONFIG) and panel.log_box.text.contains("module / none"), "module review")
    panel._run_build()
    await wait_for_job()
    must(FileAccess.file_exists(ProjectSettings.globalize_path("res://").path_join("../workbench-module/game.mjs"))
        and panel.log_box.text.contains("module / none"), "module build")
    choose_target("douyin")
    must(not panel.renderer_opt.disabled and panel._collect_config().renderer == "webgl2", "renderer not restored")

func check_packages():
    must(not panel._collect_config().packages.has("strategy") and
        not panel._collect_config().packages.has("prefetch"), "legacy defaults overridden")
    panel.strategy_opt.select(1)
    panel.strategy_opt.item_selected.emit(1)
    panel.prefetch_opt.select(1)
    must(panel.prefetch_opt.get_parent().visible and panel._save_config(), "save automatic strategy")
    panel._load_config()
    var automatic = JSON.parse_string(FileAccess.get_file_as_string(CONFIG)).packages
    must(automatic.strategy == "auto" and automatic.prefetch == "first_present" and
        panel.strategy_opt.selected == 1 and panel.prefetch_opt.selected == 1, "automatic prefetch round trip")
    panel.strategy_opt.select(2)
    panel.strategy_opt.item_selected.emit(2)
    must(not panel.prefetch_opt.get_parent().visible and panel._save_config(), "save startup strategy")
    var startup = JSON.parse_string(FileAccess.get_file_as_string(CONFIG)).packages
    must(startup.strategy == "startup" and not startup.has("prefetch"), "saved stale auto preference")
    panel._add_pkg_row({"name":"reef","prefetch":"first_present"}, "res://reef/lagoon.tscn")
    must(panel._collect_config().is_empty(), "startup allowed lazy roots")
    panel.strategy_opt.select(0)
    panel.strategy_opt.item_selected.emit(0)
    panel._add_pkg_row({"name":"reef","prefetch":"first_present"}, "res://reef/")
    panel.main_budget_edit.text = "-2"
    must(panel._collect_config().is_empty(), "negative budget")
    panel.main_budget_edit.text = "3"
    panel.total_budget_edit.text = "770000"
    panel.startup_budget_edit.text = "7"
    must(panel._collect_config().is_empty(), "entry overhead")
    panel.startup_budget_edit.text = "2200000"
    panel.media_edits.jpeg_quality.text = "110"
    must(panel._collect_config().is_empty(), "invalid image setting")
    panel.media_edits.jpeg_quality.text = "85"
    panel.media_edits.rgb_bits.text = "6"
    panel.media_edits.min_bytes.text = "0"
    panel.media_edits.mp3_kbps.text = "83"
    must(panel._collect_config().is_empty(), "invalid audio setting")
    panel.media_edits.mp3_kbps.text = "80"
    panel.media_edits.wav_rate.text = "22050"
    panel.pkg_rows[1].policy.select(0)
    must(panel._collect_config().is_empty(), "conflicting prefetch")
    panel.pkg_rows[1].policy.select(1)
    must(panel._save_config(), "initial write")
    panel._load_config()
    var rules = panel._collect_config().packages
    must(not rules.has("strategy") and not rules.has("prefetch"), "explicit strategy not restored")
    must(panel.pkg_rows.size() == 2 and rules.packages.size() == 1, "reload")
    must(panel.pkg_rows[0].policy.selected == 1 and rules.main_budget == 3, "prefetch and limit")
    must(rules.startup_pack_bytes == 2200000 and rules.media == {
        "audio":{"mp3_kbps":80,"wav_rate":22050},"images":{"jpeg_quality":85,"rgb_bits":6,"min_bytes":0}
    }, "delivery settings round trip")
    panel.startup_budget_edit.clear()
    for field in panel.media_edits.values():
        field.clear()
    panel._remove_pkg_row(panel.pkg_rows[1].panel)
    panel.pkg_rows[0].policy.select(0)
    panel.total_budget_edit.clear()
    panel.main_budget_edit.text = "0"
    var saved := FileAccess.get_file_as_bytes(CONFIG)
    panel._run_review()
    await wait_for_job()
    must(FileAccess.get_file_as_bytes(CONFIG) == saved, "preflight modified the project")
    var item = panel.report_tree.get_root().get_first_child()
    must(item.get_text(0) == "PACKAGE_BUDGET" and panel.log_box.text.contains("启动合计") and
        panel.log_box.text.contains("> 0"), "incomplete budget breakdown")
    panel.main_budget_edit.clear()
    must(panel._save_config(), "save valid policy")

func check_discovery():
    var manifest := "res://gdmini.resources.json"
    var report := {"coverage":"test","path":manifest,"revision":"missing","existing":{},
        "sites":[],"draft":null,"status":"scanned","candidates":[
            {"kind":"dynamicProperties","path":"res://entry.gd","value":"points","reason":"test"},
            {"kind":"dynamicMethods","value":"score","reason":"test"}]}
    panel._show_result(report)
    var dialog = panel.get_child(-1)
    must(dialog.get_ok_button().disabled, "empty scope offered")
    for item in dialog.choices.get_root().get_children():
        item.set_checked(0, true)
    dialog._refresh()
    must(dialog.draft.dynamicProperties["res://entry.gd"] == ["points"] and
        dialog.draft.dynamicMethods == ["score"] and not dialog.get_ok_button().disabled, "preview")
    dialog.canceled.emit()
    await process_frame
    must(not FileAccess.file_exists(manifest), "cancel wrote a scope")
    panel.scan_btn.pressed.emit()
    await wait_for_job()
    dialog = panel.get_child(-1)
    must(dialog is ConfirmationDialog and dialog.report.status == "scanned", "scan failed")
    must(panel.report_tree.get_root().get_child_count() > 0 and panel.log_box.text.contains("启动依赖"),
        "missing 2D graph summary")
    dialog.canceled.emit()
    must(not FileAccess.file_exists(manifest), "scan wrote to project")
    var scope := {"version":1, "resources":["res://reef/lagoon.tscn"]}
    panel._start_job("apply", {"path":dialog.report.path, "revision":dialog.report.revision, "draft":scope})
    await wait_for_job()
    must(FileAccess.file_exists(manifest) and panel.log_box.text.contains("已写入"), "apply did not save")
    must(JSON.parse_string(FileAccess.get_file_as_string(manifest)).resources == scope.resources, "wrong manifest")
    DirAccess.remove_absolute(ProjectSettings.globalize_path(manifest))

func run():
    write_config('{"version":')
    panel = load("res://addons/gdmini/workbench.gd").new()
    root.add_child(panel)
    must(panel.save_btn.disabled, "invalid file at startup")
    check_bad_configs()
    check_preservation()
    await check_module()
    for color in ["#12345", "#1234567", "fff", "#123G"]:
        panel.plat_fields.browser.backgroundColor.text = color
        must(panel._collect_config().is_empty(), "accepted " + color)
    for color in ["#123", "#1234", "#abcdef", "#abcdef78"]:
        panel.plat_fields.browser.backgroundColor.text = color
        must(not panel._collect_config().is_empty(), "rejected " + color)
    panel.plat_fields.browser.title.text = "Lab\\New & <A> \\temp"
    await check_packages()
    await check_discovery()
    print("WORKBENCH_TEST_OK")
    panel.queue_free()
    quit()
