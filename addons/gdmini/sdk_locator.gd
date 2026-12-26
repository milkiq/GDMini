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
    for name in RECORDER_NAMES:
        var cand := path.path_join(name)
        if FileAccess.file_exists(cand):
            return cand
    return ""

# Locate custom GDScript trace recorder:
# 1. Embedded <sdk>/bin/
# 2. EditorSettings gdmini/paths/recorder_dir
# 3. <sdk>/.local/recorders/4.8-p6-v6-accessors (dev repo fallback)
# 4. GDMINI_RECORDER environment variable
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
        var dev_bin := _find_recorder_in(root.path_join(".local/recorders/4.8-p6-v6-accessors"))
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

static func explain_issue(issue: Dictionary) -> String:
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
    var advice: Dictionary = issue.get("diagnosis", {})
    if advice.has("hint"):
        hint = "建议：" + str(advice.hint)
    if advice.has("example"):
        hint += "\n  " + str(advice.file) + " 示例（请替换为实际值并合并）\n" + JSON.stringify(advice.example, "  ")
    var lines := PackedStringArray()
    lines.append("[%s] %s%s" % [code, where, "" if feature.is_empty() else " (" + feature + ")"])
    if not detail.is_empty():
        lines.append("  详情：" + detail)
    if not hint.is_empty():
        lines.append("  " + hint)
    return "\n".join(lines)
