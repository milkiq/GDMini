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
    must(not panel.save_btn.disabled and panel.scan_btn.disabled, "invalid 3D controls after job")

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
    must(panel.renderer_opt.disabled and panel.scan_btn.disabled and not panel.physics_opt.get_parent().visible,
        "2D controls visible in 3D")
    panel._run_build()
    must(panel.worker == null and not FileAccess.file_exists(CONFIG) and panel.log_box.text.contains("Rapier2D")
        and panel.log_box.text.contains("按需分包"), "2D conflicts reached the build")
    choose(panel.profile_opt, 0)
    must(panel._collect_config() == old and not panel.scan_btn.disabled, "lost 2D options")
    panel._load_config()
    choose(panel.profile_opt, 1)
    for host in ["douyin", "wechat", "taptap", "browser", "module"]:
        target(host)
        var form = panel._collect_config()
        must(form.renderer == "webgl3d" and not form.options.has("compact_3d"), "profile lost for " + host)
    target("wechat")
    panel.startup_budget_edit.text = "1000000"
    panel.main_budget_edit.text = "3000000"
    panel.total_budget_edit.text = "4000000"
    for selection in [1, 2, 0]:
        choose(panel.compact_3d_opt, selection)
        must(panel._save_config(), "save compact setting")
        panel._load_config()
        var data = JSON.parse_string(FileAccess.get_file_as_string(CONFIG))
        must(panel._is_spatial() and panel.compact_3d_opt.selected == selection and
            data.options.get("compact_3d") == ([null, true, false][selection]), "compact round trip")
        must(data.packages.startup_pack_bytes == 1000000, "lost startup budget")
    var saved := FileAccess.get_file_as_bytes(CONFIG)
    panel._run_review()
    await wait_for_job()
    must(saved == FileAccess.get_file_as_bytes(CONFIG) and panel.log_box.text.contains("预检通过")
        and panel.log_box.text.contains("网格 1") and panel.log_box.text.contains("压缩开启"), "3D review")
    var media = panel.report_tree.get_root().get_first_child()
    var entry = media.get_first_child()
    must(entry != null and entry.get_text(0) == "res://sample.png" and entry.get_text(3).contains("jpeg88"),
        "missing media path or codec")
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
