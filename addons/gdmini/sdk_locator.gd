@tool
extends RefCounted

const SETTING_RECORDER := "gdmini/paths/recorder_dir"
const SETTING_SDK_FALLBACK := "gdmini/paths/sdk_root"
const RECORDER_NAMES := [
    "godot.windows.template_debug.x86_64.console.exe",
    "godot.windows.template_debug.x86_64.exe",
    "godot.linuxbsd.template_debug.x86_64",
]

static func _settings() -> EditorSettings:
    if Engine.is_editor_hint():
        return EditorInterface.get_editor_settings()
    return null

static func get_saved_recorder() -> String:
    var s := _settings()
    if s != null and s.has_setting(SETTING_RECORDER):
        return str(s.get_setting(SETTING_RECORDER)).strip_edges()
    return ""

static func save_recorder(path: String) -> void:
    var s := _settings()
    if s != null:
        s.set_setting(SETTING_RECORDER, path.strip_edges())

static func get_saved_sdk() -> String:
    var s := _settings()
    if s != null and s.has_setting(SETTING_SDK_FALLBACK):
        return str(s.get_setting(SETTING_SDK_FALLBACK)).strip_edges()
    return ""

static func save_sdk(path: String) -> void:
    var s := _settings()
    if s != null:
        s.set_setting(SETTING_SDK_FALLBACK, path.strip_edges())

# Locate GDMini SDK root:
# 1. Embedded res://addons/gdmini/sdk (standard self-contained plugin)
# 2. EditorSettings gdmini/paths/sdk_root (optional shared SDK folder)
# 3. GDMINI_SDK environment variable (dev / CI convenience)
static func resolve_sdk_root() -> String:
    var embedded := ProjectSettings.globalize_path("res://addons/gdmini/sdk")
    if FileAccess.file_exists(embedded.path_join("build/cli.py")):
        return embedded
    var saved := get_saved_sdk()
    if not saved.is_empty() and FileAccess.file_exists(saved.path_join("build/cli.py")):
        return saved
    var env := OS.get_environment("GDMINI_SDK").strip_edges()
    if not env.is_empty() and FileAccess.file_exists(env.path_join("build/cli.py")):
        return env
    return ""

static func cli_path() -> String:
    var root := resolve_sdk_root()
    return "" if root.is_empty() else root.path_join("build/cli.py")

static func _find_recorder_in(path: String) -> String:
    if path.is_empty():
        return ""
    if FileAccess.file_exists(path):
        return path
    var names := ["godot.macos.template_debug.arm64"] if OS.get_name() == "macOS" else RECORDER_NAMES
    for name in names:
        var cand := path.path_join(name)
        if FileAccess.file_exists(cand):
            return cand
    return ""

# Locate custom GDScript trace recorder:
# 1. Embedded <sdk>/bin/
# 2. EditorSettings gdmini/paths/recorder_dir
# 3. GDMINI_RECORDER environment variable
# 4. Locked Web Recorder, then the previous spatial build (dev repo fallback)
static func resolve_recorder() -> Dictionary:
    var root := resolve_sdk_root()
    if not root.is_empty():
        var embedded_bin := _find_recorder_in(root.path_join("bin"))
        if not embedded_bin.is_empty():
            return {"path": embedded_bin, "source": "插件内置 (sdk/bin)"}
    var saved := get_saved_recorder()
    var saved_bin := _find_recorder_in(saved)
    if not saved_bin.is_empty():
        return {"path": saved_bin, "source": "编辑器全局设置"}
    var env := OS.get_environment("GDMINI_RECORDER").strip_edges()
    var env_bin := _find_recorder_in(env)
    if not env_bin.is_empty():
        return {"path": env_bin, "source": "环境变量 GDMINI_RECORDER"}
    if not root.is_empty():
        var folders := ["4.8-p6-v6-macos-arm64"] if OS.get_name() == "macOS" else ["4.8-p6-v6-web-projection", "4.8-p6-v6-spatial"]
        for folder in folders:
            var dev_bin := _find_recorder_in(root.path_join(".local/recorders").path_join(folder))
            if not dev_bin.is_empty():
                return {"path": dev_bin, "source": "开发仓库 (.local)"}
    return {"path": "", "source": "未找到"}

static func godot_exe() -> String:
    return OS.get_executable_path()

static func check_editor_version() -> Dictionary:
    var root := resolve_sdk_root()
    if root.is_empty():
        return {"ok": false, "message": "未找到 GDMini SDK（缺少 addons/gdmini/sdk/build/cli.py）。"}
    var lock_path := root.path_join("build/toolchain.json")
    if not FileAccess.file_exists(lock_path):
        return {"ok": false, "message": "缺少 SDK 版本锁定文件：" + lock_path}
    var lock = JSON.parse_string(FileAccess.get_file_as_string(lock_path))
    if not lock is Dictionary:
        return {"ok": false, "message": "build/toolchain.json 格式无效。"}
    var info := Engine.get_version_info()
    var expected_commit := str(lock.get("commit", ""))
    var ok: bool = str(info.get("status", "")) == "stable" and str(info.get("build", "")) == "official" and str(info.get("hash", "")) == expected_commit
    if not ok:
        return {
            "ok": false,
            "message": "当前 Godot 版本与插件锁定版本不匹配：需要官方 %s (%s)，当前为 %s.%s (%s)。" % [
                str(lock.get("release", "4.8-stable")),
                expected_commit.left(9),
                str(info.get("string", "")),
                str(info.get("build", "")),
                str(info.get("hash", "")).left(9),
            ]
        }
    return {"ok": true, "message": "Godot %s 官方版已就绪" % str(lock.get("release", "4.8-stable"))}

static func parse_result(text: String, exit_code: int) -> Dictionary:
    # The CLI ends with a single report or a top-level diagnostic on stderr.
    var lines := text.split("\n")
    for i in range(lines.size() - 1, -1, -1):
        var line := lines[i].strip_edges()
        if line.begins_with("{"):
            var parsed = JSON.parse_string(line)
            if parsed is Dictionary and (parsed.has("status") or parsed.has("code")):
                if not parsed.has("status"):
                    return {"status": "blocked", "issues": [parsed], "_raw": text}
                parsed["_raw"] = text
                return parsed
    return {"status": "blocked", "issues": [{"code": "CLI_EXIT_" + str(exit_code), "where": "cli.py", "detail": text.right(2000)}], "_raw": text}

static func explain_issue(issue: Dictionary, spatial := false) -> String:
    var code := str(issue.get("code", "BUILD_ERROR"))
    var where := str(issue.get("where", ""))
    var feature := str(issue.get("feature", ""))
    var detail := str(issue.get("detail", ""))
    var hint := ""
    match code:
        "PACKAGE_CONFLICT":
            hint = "建议：主场景或启动期同步预加载的资源必须留在主包 main 中，请将该入口从子包列表移除、改为 main，或关闭「同步依赖冲突时停止」。"
        "MISSING_RECORDER", "TOOL_VERSION":
            hint = "建议：GDMini 需要配套的自定义 Godot 4.8 GDScript 记录器二进制。请前往 Release 下载 recorder，解压到 addons/gdmini/sdk/bin/ 或在「基础与输出」中选择该目录。"
        "MISSING_EDITOR", "EDITOR_VERSION":
            hint = "建议：请使用与当前插件版本匹配的官方 Godot 4.8-stable 编辑器打开工程。"
        "DESTINATION":
            hint = "建议：小游戏输出目录及 ZIP 路径必须位于 Godot 工程目录之外（例如 ../build/douyin），避免递归扫描。"
        "SHADER_RENDERER":
            hint = "建议：工程使用了 ShaderMaterial，请将「渲染后端」切换为 webgl2。"
        "IMPORT_PLUGIN":
            hint = "建议：工程启用了其他编辑器插件。确认项目可信后，可在「分包与资源压缩 → 高级选项」勾选「信任项目插件」。"
        "PACKAGE_BUDGET", "BUDGET":
            hint = "建议：包体超出所设预算，请在「分包与资源压缩」启用图片/音频压缩、拆分按需子包或调整预算上限。"
        "SHAPE_SCALE":
            hint = "建议：CircleShape2D / CapsuleShape2D 仅支持均匀缩放（scale.x == scale.y），请检查对应节点的缩放值。"
        "SHAPE_SIZE":
            hint = "建议：碰撞形状尺寸非法（如半径为 0 或胶囊高度不足），请检查对应节点参数。"
        "MODULE_DISABLED":
            hint = "建议：工程使用了已禁用的功能模块，请移除对应的 --without 禁用项。"
        "IMAGE_OPTIMIZE_TOOL":
            hint = "建议：启用图片交付压缩需要 Python 安装 Pillow（pip install pillow），或留空图片压缩参数关闭此功能。"
        "SPATIAL_OPTIONS":
            hint = "建议：3D 工程请选择 webgl3d。请移除 Rapier2D、触控布局和动态资源清单配置，并检查工程根目录是否有 gdmini.resources.json。"
        "SPATIAL_CLASS", "SPATIAL_SINGLETON":
            hint = "建议：3D 运行时尚不支持该节点、资源或单例。请检查上方位置和脚本的基类。"
        "SPATIAL_SCRIPT":
            hint = "建议：3D 脚本编译器无法转换该指令。请检查对应函数及其表达式。"
        "SPATIAL_SHADER":
            hint = "建议：检查 3D 着色器的 #include 路径、文件扩展名和循环引用。"
        "SPATIAL_TRANSLATION":
            hint = "建议：请保留翻译资源对应的 CSV，并检查表头是否包含该语言列。"
        "SPATIAL_FONT":
            hint = "建议：请检查字体文件并用构建所用的 Python 安装 fonttools，或关闭「3D 资源压缩」。"
    var advice: Dictionary = issue.get("diagnosis", {})
    if advice.has("hint"):
        hint = "建议：" + str(advice.hint)
    if advice.has("example"):
        hint += "\n  " + str(advice.file) + " 示例（请替换为实际值并合并）\n" + JSON.stringify(advice.example, "  ")
    if not spatial and code in ["MISSING_CLASS", "SCENE_FEATURE", "RESOURCE_TYPE"]:
        if feature.ends_with("3D") or feature in ["Variant Vector3", "resource BoxMesh", "resource ArrayMesh"]:
            hint = "建议：若工程包含 3D 场景，请在「基础与输出 → 工程类型」选择 3D 场景（webgl3d），或使用 GDMini 3D 导出预设。"
    if spatial:
        # CLI hints for common diagnostics may refer to 2D-only controls.
        match code:
            "IMAGE_OPTIMIZE_TOOL":
                hint = "建议：请用构建所用的 Python 安装 Pillow，或关闭「3D 资源压缩」。"
            "PACKAGE_BUDGET", "BUDGET":
                hint = "建议：请检查主包、总包、启动分包和按需分包上限。可开启「3D 资源压缩」或精简素材，确保单个文件能放入一个分包。"
            "PACKAGE_RULE":
                if where == "webgl3d":
                    hint = "建议：请在「基础与输出」设置「3D 资源压缩」，清除仅 2D 使用的图片和音频压缩参数。"
            "BUNDLE":
                if detail.replace("\\", "/").contains("dist/spatial/") and ("Could not resolve" in detail or "ERR_MODULE_NOT_FOUND" in detail):
                    hint = "建议：SDK 缺少已编译的 3D 运行时。请安装完整的插件，源码开发时请在 SDK 根目录运行 npm run build。"
    var lines := PackedStringArray()
    lines.append("[%s] %s%s" % [code, where, "" if feature.is_empty() else " (" + feature + ")"])
    if not detail.is_empty():
        lines.append("  详情：" + detail)
    if not hint.is_empty():
        lines.append("  " + hint)
    return "\n".join(lines)
