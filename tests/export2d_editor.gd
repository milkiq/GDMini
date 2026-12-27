extends SceneTree

# Run inside the disposable editor fixture created by export2d_editor.py.
var panel

func _initialize() -> void:
    exercise.call_deferred()

func must(value: bool, description: String) -> void:
    if not value:
        push_error(description + "\n" + panel.status_label.text + "\n" + panel.log_box.text)
        quit(16)

func exercise() -> void:
    panel = load("res://addons/gdmini/workbench.gd").new()
    root.add_child(panel)
    var form: Dictionary = panel._collect_config()
    must(not form.is_empty() and form.target == "taptap" and form.renderer == "webgl2", "initial config")
    must(form.options.variant == "res://tools/release.json", "initial variant")
    must(form.packages.media.images.webp_quality == 82 and form.packages.media.images.min_bytes == 0, "initial media")
    must(panel._spatial_conflicts()[0].contains("导出变体"), "3D switch would lose the 2D variant")
    panel.media_edits.jpeg_quality.text = "83"
    must(panel._collect_config().is_empty() and panel.last_errors[0].contains("WebP"), "conflicting codecs")
    panel.media_edits.jpeg_quality.clear()
    panel.variant_edit.clear()
    panel.media_edits.webp_quality.text = "79"
    must(panel._save_config(), "clear variant")
    panel._load_config()
    form = panel._collect_config()
    must(not form.options.has("variant") and form.packages.media.images.webp_quality == 79, "intentional clear")
    panel.variant_edit.text = "res://tools/release.json"
    panel.media_edits.webp_quality.text = "82"
    must(panel._save_config(), "restore variant")
    panel._load_config()
    var saved := FileAccess.get_file_as_bytes("res://gdmini.json")
    panel._run_review()
    must(panel.worker != null, "preflight did not start")
    while panel.worker != null:
        await process_frame
    must(panel.log_box.text.contains("预检通过") and not panel.save_btn.disabled, "preflight failed")
    must(saved == FileAccess.get_file_as_bytes("res://gdmini.json"), "preflight changed the config")
    panel._run_build()
    must(panel.worker != null, "build did not start")
    while panel.worker != null:
        await process_frame
    var entry := ProjectSettings.globalize_path("res://").path_join("../mini/game.js").simplify_path()
    must(FileAccess.file_exists(entry), "build failed")
    print("EXPORT2D_EDITOR_OK")
    panel.queue_free()
    quit()
