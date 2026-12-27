extends SceneTree

# Run only in the disposable project created by spatial_editor.py.
const CONFIG := "res://gdmini.json"
var panel

func _initialize():
    run.call_deferred()

func must(ok: bool, detail: String):
    if not ok:
        push_error(detail + "\n" + panel.status_label.text + "\n" + panel.log_box.text)
        quit(16)

func choose(field: OptionButton, index: int):
    field.select(index)
    field.item_selected.emit(index)

func target(host: String):
    for i in range(panel.TARGETS.size()):
        if panel.TARGETS[i].id == host:
            choose(panel.target_opt, i)
            return
    must(false, "missing host " + host)

func wait_for_job():
    must(panel.worker != null, "job did not start")
    while panel.worker != null:
        await process_frame
    must(not panel.save_btn.disabled and not panel.scan_btn.disabled, "invalid 3D controls after job")

func run():
    panel = load("res://addons/gdmini/workbench.gd").new()
    root.add_child(panel)
    must(panel._collect_config().renderer == "webgl2", "default 2D backend changed")
    var guide = panel.Locator.explain_issue({"code":"MISSING_CLASS", "feature":"Node3D"})
    must(guide.contains("webgl3d"), "missing 3D switch guidance")
    var budget = panel.Locator.explain_issue({"code":"PACKAGE_BUDGET", "diagnosis":{"hint":"2D"}}, true)
    must(budget.contains("启动分包") and not budget.contains("2D"), "wrong 3D budget guidance")
    panel.physics_opt.select(1)
    panel.touch_edit.text = "res://controls.json"
    panel.resources_edit.text = "res://scope.json"
    panel.media_edits.jpeg_quality.text = "85"
    panel._add_pkg_row({"name":"optional"}, "res://levels/")
    var old = panel._collect_config()
    choose(panel.profile_opt, 1)
    must(panel.renderer_opt.disabled and not panel.scan_btn.disabled and not panel.physics_opt.get_parent().visible,
        "2D controls visible in 3D")
    must(panel.pkg_rows_box.visible and panel.strict_chk.visible and panel._collect_config().packages == old.packages,
        "package rules not shared between profiles")
    panel._run_build()
    must(panel.worker == null and not FileAccess.file_exists(CONFIG) and panel.log_box.text.contains("Rapier2D")
        and panel.log_box.text.contains("2D 图片或音频") and not panel.log_box.text.contains("按需分包"), "2D conflicts reached the build")
    choose(panel.profile_opt, 0)
    must(panel._collect_config() == old and not panel.scan_btn.disabled, "lost 2D options")
    panel._load_config()
    choose(panel.profile_opt, 1)
    for host in ["douyin", "wechat", "taptap", "browser", "module"]:
        target(host)
        var form = panel._collect_config()
        must(form.renderer == "webgl3d" and not form.options.has("compact_3d"), "profile lost for " + host)
    target("wechat")
    must(not panel._collect_config().packages.has("strategy") and panel.package_hint.text.contains("自动分包"),
        "missing default dependency analysis")
    choose(panel.strategy_opt, 1)
    choose(panel.prefetch_opt, 1)
    panel.single_pkg_chk.button_pressed = true
    must(not panel.package_controls.visible and panel._collect_config().options.single_package, "single package")
    panel.single_pkg_chk.button_pressed = false
    must(panel.package_controls.visible and panel.prefetch_opt.selected == 1, "lost automatic prefetch")
    # The late texture's JPEG and PNG each fit but cannot share one physical pack.
    panel.startup_budget_edit.text = "36000"
    panel.main_budget_edit.text = "3000000"
    panel.total_budget_edit.text = "4000000"
    for selection in [1, 2, 0]:
        choose(panel.compact_3d_opt, selection)
        must(panel._save_config(), "save compact setting")
        panel._load_config()
        var data = JSON.parse_string(FileAccess.get_file_as_string(CONFIG))
        must(panel._is_spatial() and panel.compact_3d_opt.selected == selection and
            data.options.get("compact_3d") == ([null, true, false][selection]), "compact round trip")
        must(data.packages.startup_pack_bytes == 36000 and data.packages.strategy == "auto"
            and data.packages.prefetch == "first_present", "lost package settings")
    var saved := FileAccess.get_file_as_bytes(CONFIG)
    panel.scan_btn.pressed.emit()
    await wait_for_job()
    must(saved == FileAccess.get_file_as_bytes(CONFIG) and not FileAccess.file_exists("res://gdmini.resources.json")
        and panel.status_label.text.contains("只读") and panel.log_box.text.contains("启动依赖"),
        "3D dependency scan did not stay read-only")
    var group = panel.report_tree.get_root().get_first_child()
    while group != null and group.get_text(0) != "资源依赖":
        group = group.get_next()
    must(group != null and group.get_child_count() >= 6,
        "missing dependency graph")
    var found := false
    var requested := false
    for row in group.get_children():
        if row.get_text(0) == "res://bonus.tscn":
            found = row.get_tooltip_text(3).contains("res://star.png") and row.get_text(3).contains("按需")
        if row.get_text(0) == "res://entry.gd":
            requested = row.get_tooltip_text(3).contains("load_threaded_request → res://bonus.tscn")
    must(found and requested, "missing direct or threaded reference in scan")
    panel._start_job("apply", {})
    must(panel.worker == null and not FileAccess.file_exists("res://gdmini.resources.json"), "3D applied a 2D manifest")
    panel._run_review()
    await wait_for_job()
    must(saved == FileAccess.get_file_as_bytes(CONFIG) and panel.log_box.text.contains("预检通过")
        and panel.log_box.text.contains("网格 1") and panel.log_box.text.contains("压缩开启")
        and panel.log_box.text.contains("按依赖自动分包") and panel.log_box.text.contains("首屏后预取 1 个")
        and panel.log_box.text.contains("延后加载") and not panel.log_box.text.contains("延后加载 0 B"), "3D review")
    var media = panel.report_tree.get_root().get_first_child()
    var entry = media.get_first_child()
    must(entry != null and entry.get_text(0) == "res://sample.png" and entry.get_text(3).contains("jpeg88"),
        "missing media path or codec")
    var automatic := false
    var segments := 0
    for row in panel.report_tree.get_root().get_children():
        if row.get_text(3).contains("自动识别") and row.get_text(3).contains("首屏后预取"):
            if row.get_text(3).contains("/2 段"):
                segments += 1
            if row.get_first_child().get_text(0) == "res://bonus.tscn":
                automatic = true
    must(automatic and segments == 2, "missing auto group or physical package segments")
    target("module")
    panel.output_dir_edit.text = "../module"
    panel.startup_budget_edit.clear()
    panel._run_build()
    await wait_for_job()
    must(panel.log_box.text.contains("module / 3D / ESM") and panel.log_box.text.contains("压缩关闭"),
        "module build or compression default")
    print("SPATIAL_WORKBENCH_OK")
    panel.queue_free()
    quit()
