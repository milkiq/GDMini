# 排错手册

先查首个相关错误的 `code`、`where`、`feature`、`detail` 和 `diagnosis`。将 `example` 里的占位值替换为工程中确认的值。每次只调整与根因相关的设置，再用原参数复检。若缺少运行时能力，保留最小复现、脚本位置和原始堆栈。

| 错误 | 排查顺序 |
| --- | --- |
| `MISSING_RECORDER` / `TOOL_VERSION` / `EDITOR_VERSION` / `API_VERSION` | 对照 SDK 的 `build/toolchain.json` 核对官方编辑器、两个 Recorder 程序和扩展 API。相同 Godot 版本也可能使用不同 Recorder。 |
| `FRONTEND` / `SCENE_READ` / `SCENE_FEATURE` / `SCENE_MISMATCH` | 从官方编辑器的首个解析错误或与 Recorder 的首个差异开始，检查场景、导入和工具脚本。 |
| `IMPORT_PLUGIN` / `IMPORT_SETTINGS` | 核实插件可信性和启用状态、设置命名空间及已有覆盖。 |
| `RESOURCE_LITERAL` / `RESOURCE_SCOPE` / `FILE_SCOPE` / `FILE_MODE` / `FILE_ENCODING` | 2D 对照[清单字段和文本读取规则](dynamic-dependencies.md)。线程加载和路径切场景需要静态路径。 |
| `METHOD_SCOPE` / `PROPERTY_SCOPE` / `CLASS_SCOPE` / `METADATA_SCOPE` | 核对已链接脚本、实例成员、字段类型、直接遍历及无参 RefCounted 类。 |
| `SCAN_CONFLICT` | 重新读取清单并扫描，仅追加已确认的项，保留原值和 `includeLinked`。 |
| `EXPORT_VARIANT` / `VARIANT_MISMATCH` | 2D 变体必须位于工程内。检查原文是否仍唯一匹配，避免将变体改动直接写回原工程。 |
| `SPATIAL_OPTIONS` / `PACKAGE_RULE` | 对照[工程配置](configuration.md)检查 3D 与 2D 专用参数混用、清单自动读取、分包策略和预取条件。 |
| `SPATIAL_CLASS` / `SPATIAL_SINGLETON` / `SPATIAL_SCRIPT` / `SPATIAL_SHADER` | 定位不支持的节点、单例或脚本指令。着色器检查工程内 `.gdshaderinc` 路径与循环引用。 |
| `IMAGE_OPTIMIZE_TOOL` / `SPATIAL_FONT` / `AUDIO_OPTIMIZE_TOOL` / `AUDIO_OPTIMIZE_CODEC` | 核对实际运行 CLI 的 Python 能否导入 Pillow 和 fontTools，音频转码检查 FFmpeg 与 libmp3lame。 |
| `PACKAGE_CONFLICT` / `PACKAGE_BUDGET` | 按[分包报告](adaptation.md)检查启动依赖、单文件大小和物理分段。 |

微信 3D 真机出现 `Texture not loaded` 且路径仍为 `.webp` 时，先检查实际导入的 `game.js`、`game.json` 和整个 `packs/` 是否来自同一次微信导出。保留原项目的 AppID 和私有配置，用当前 SDK 导出到新目录复测。单独的字体回退警告不能解释贴图加载失败。
