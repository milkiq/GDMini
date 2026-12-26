@tool
extends EditorExportPlatformExtension

const Locator = preload("res://addons/gdmini/sdk_locator.gd")
const SPATIAL_RENDERER := "webgl3d"

var spatial := false

func _init(use_3d := false):
    spatial = use_3d

static func renderer_for(host: String, renderer: String) -> String:
    # ESM omits the renderer, but the compiler still needs the 3D profile.
    return "canvas2d" if host == "module" and renderer != SPATIAL_RENDERER else renderer

func _get_name() -> String:
    return "GDMini 3D" if spatial else "GDMini 2D"

func _get_os_name() -> String:
    return "GDMini"

func _get_logo() -> Texture2D:
    return EditorInterface.get_base_control().get_theme_icon("Node3D" if spatial else "Script", "EditorIcons")

func _get_export_options() -> Array[Dictionary]:
    var options: Array[Dictionary] = [
        {"name": "gdmini/host", "type": TYPE_STRING, "hint": PROPERTY_HINT_ENUM, "hint_string": "douyin,wechat,taptap,browser,module", "default_value": "douyin"},
    ]
    if spatial:
        options.append({"name": "gdmini/compact_3d", "type": TYPE_STRING, "hint": PROPERTY_HINT_ENUM, "hint_string": "auto,on,off", "default_value": "auto"})
    else:
        options.append({"name": "gdmini/renderer", "type": TYPE_STRING, "hint": PROPERTY_HINT_ENUM, "hint_string": "webgl2,canvas2d", "default_value": "webgl2"})
        options.append({"name": "gdmini/physics", "type": TYPE_STRING, "hint": PROPERTY_HINT_ENUM, "hint_string": "planck,rapier", "default_value": "planck"})
        options.append({"name": "gdmini/touch_layout", "type": TYPE_STRING, "hint": PROPERTY_HINT_GLOBAL_FILE, "hint_string": "*.json", "default_value": ""})
    options.append_array([
        {"name": "gdmini/config", "type": TYPE_STRING, "hint": PROPERTY_HINT_FILE, "hint_string": "*.json", "default_value": "res://gdmini.json"},
        {"name": "gdmini/packages", "type": TYPE_STRING, "hint": PROPERTY_HINT_GLOBAL_FILE, "hint_string": "*.json", "default_value": ""},
        {"name": "gdmini/single_package", "type": TYPE_BOOL, "default_value": false},
        {"name": "gdmini/trusted_plugins", "type": TYPE_BOOL, "default_value": false},
    ])
    return options

func _get_preset_features(preset: EditorExportPreset) -> PackedStringArray:
    return PackedStringArray(["gdmini", str(preset.get("gdmini/host"))])

func _get_platform_features() -> PackedStringArray:
    return PackedStringArray(["gdmini"])

func _get_binary_extensions(_preset: EditorExportPreset) -> PackedStringArray:
    return PackedStringArray(["zip"])

func _has_valid_export_configuration(_preset: EditorExportPreset, _debug: bool) -> bool:
    if Locator.cli_path().is_empty():
        return false
    if not Locator.check_editor_version().get("ok", false):
        return false
    return not str(Locator.resolve_recorder().get("path", "")).is_empty()

func _has_valid_project_configuration(preset: EditorExportPreset) -> bool:
    return ProjectSettings.has_setting("application/run/main_scene") and str(preset.get("gdmini/host")) in ["douyin", "wechat", "taptap", "browser", "module"]

func _export_project(preset: EditorExportPreset, debug: bool, path: String, _flags: int) -> Error:
    if debug:
        push_error("GDMini 仅支持 Release 导出，请取消勾选「导出调试版」。")
        return ERR_UNAVAILABLE
    var cli := Locator.cli_path()
    if cli.is_empty():
        push_error("未找到 GDMini SDK，请确认 addons/gdmini/sdk 完整，或在「GDMini 小游戏构建台」中配置路径。")
        return ERR_UNCONFIGURED
    var ver := Locator.check_editor_version()
    if not ver.get("ok", false):
        push_error(str(ver.get("message", "Godot 版本不匹配")))
        return ERR_UNCONFIGURED
    var rec := Locator.resolve_recorder()
    if str(rec.get("path", "")).is_empty():
        push_error("未找到 GDScript Recorder，请打开「GDMini 小游戏构建台」配置 Recorder 目录或放入 addons/gdmini/sdk/bin/。")
        return ERR_UNCONFIGURED
    var host := str(preset.get("gdmini/host"))
    var args := PackedStringArray([
        "-X", "utf8", cli, ProjectSettings.globalize_path("res://"),
        "--godot-exe", Locator.godot_exe(),
        "--recorder", str(rec.path),
        "--target", host,
        "--zip", ProjectSettings.globalize_path(path),
    ])
    var cfg_path := str(preset.get("gdmini/config"))
    if not cfg_path.is_empty() and FileAccess.file_exists(cfg_path):
        args.append_array(PackedStringArray(["--config", ProjectSettings.globalize_path(cfg_path)]))
    var renderer := SPATIAL_RENDERER if spatial else str(preset.get("gdmini/renderer"))
    args.append_array(PackedStringArray(["--renderer", renderer_for(host, renderer)]))
    if spatial:
        # Auto inherits gdmini.json, then the host-specific CLI default.
        match preset.get("gdmini/compact_3d"):
            "on": args.append("--compact-3d")
            "off": args.append("--no-compact-3d")
    else:
        var phys := str(preset.get("gdmini/physics"))
        if phys in ["planck", "rapier"]:
            args.append_array(PackedStringArray(["--physics", phys]))
        var layout := str(preset.get("gdmini/touch_layout"))
        if not layout.is_empty():
            args.append_array(PackedStringArray(["--touch-layout", ProjectSettings.globalize_path(layout)]))
    var rules = preset.get("gdmini/packages")
    if preset.get("gdmini/single_package") == true:
        args.append("--single-package")
    elif rules is String and not rules.is_empty():
        args.append_array(PackedStringArray(["--packages", ProjectSettings.globalize_path(rules)]))
    if preset.get("gdmini/trusted_plugins") == true:
        args.append("--trusted-plugins")
    var output: Array = []
    var rc := OS.execute("python", args, output, true)
    if rc != 0:
        var info := Locator.parse_result("\n".join(output), rc)
        var details := PackedStringArray()
        for issue in info.get("issues", []):
            details.append(Locator.explain_issue(issue, spatial))
        push_error("GDMini 构建失败：\n" + "\n".join(details if not details.is_empty() else output))
        return FAILED
    print("GDMINI_EXPORT_OK ", host, " ", path)
    return OK
