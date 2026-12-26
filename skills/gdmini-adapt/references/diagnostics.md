# 排错手册

先看 code、where、feature、detail 和 diagnosis。example 是配置形状示例，替换成工程中确认的值。保留原始错误和首个相关堆栈。

| 错误 | 排查顺序 |
|---|---|
| MISSING_RECORDER / TOOL_VERSION / API_VERSION | 核对 SDK 内 build/toolchain.json、官方编辑器、Recorder 与 extension_api.json 是否同一发行版 |
| FRONTEND / SCENE_READ / SCENE_FEATURE | 从官方编辑器的首个解析错误开始，检查主场景与资源类型 |
| SCENE_MISMATCH | 对比官方与 Recorder 的首个差异，检查插件导入及工具脚本的非确定性 |
| IMPORT_PLUGIN / IMPORT_SETTINGS | 核实插件可信性和启用状态，检查设置命名空间及已有覆盖 |
| RESOURCE_LITERAL / RESOURCE_SCOPE | 普通动态加载核对 resources，线程加载与路径切场景要求常量 |
| FILE_SCOPE / FILE_MODE / FILE_ENCODING | 检查 dataFiles、忽略目录、只读模式和 UTF-8 |
| METHOD_SCOPE / PROPERTY_SCOPE | 检查已链接脚本、实例方法、声明范围、字段类型 |
| CLASS_SCOPE / METADATA_SCOPE | 检查直接遍历、无参 RefCounted 类及显式成员列表 |
| SCAN_CONFLICT | 读取当前清单，重新扫描并合并，不重用旧 revision |
| AUDIO_OPTIMIZE_TOOL / AUDIO_OPTIMIZE_CODEC | 检查 FFmpeg 与 libmp3lame，必要时关闭转码再测 |
| PACKAGE_CONFLICT / PACKAGE_BUDGET | 检查主场景同步依赖和启动大小，调整真正可以延迟的资源 |
