# 分包与交付检查

## 先看启动时要加载多少

在 `--review` 的 `layout` 中查看 `main_bytes`、`startup_bytes`、`deferred_bytes`、`total_bytes` 和每个 `packages[name].bytes`。启动合计已包含主包和 `gmboot*` 启动分包。没有 `layout` 时检查分包是否启用，并核对实际输出文件。包体按平台开发者工具二次编译前的字节计量，加载耗时需要另测。

- **基线** 2D 默认沿用已有策略，3D 未指定分包入口时默认自动分析。用 `--package-strategy auto` 比较效果。主场景、自动加载项和同步引用的资源启动时就要就绪。可确定的 `ResourceLoader.load_threaded_request` 及其独有依赖才适合自动延后。
- **加载时机** 自动策略下，`--package-prefetch manual` 等脚本请求，`first_present` 在首帧提交后预取。保留已有分包入口和各自的预取设置。全部启动加载用 `--package-strategy startup`，只允许 `main` 入口。`--single-package` 会忽略分包与预算，不能用它证明满足平台限制。
- **归属与预算** 查看 `report/dependencies.json` 的同步和异步引用，再用 `report/packages.json` 的 `resources`、`promotions`、`inferred`、`inline` 和 `mounts` 解释实际布局。对照 `main_budget`、`total_budget` 和 `startup_pack_bytes`。单个编码文件和分包入口须能同时放进一个物理包。保留用户设定的预算。

## 按工程类型处理媒体和输入

- **2D** 按需使用 `packages.media`。图片优化需要 Pillow，`images.webp_quality` 与 `jpeg_quality`、`rgb_bits` 互斥，可用 `min_bytes` 限制处理范围。音频选项有 `audio.mp3_kbps`、`wav_rate` 和 `wav_to_mp3_kbps`。核对 FFmpeg、循环和时长。
- **2D 触控** 已支持触摸时避免重复注入。仅键盘游戏可用 `options.touch_layout` 指向独立 JSON，如 `{"version":1,"zones":[{"action":"jump","rect":[0.6,0.5,0.4,0.5]}]}`。动作须存在，矩形使用归一化坐标。验证多点、松手、方向和菜单。
- **3D** 小游戏默认压缩贴图并裁剪字体，浏览器和模块默认关闭。用 `--compact-3d` 或 `--no-compact-3d` 对比透明度、动态文字与体积。微信即使关闭压缩也可能要将 WebP 转为 PNG、将字体转为 TrueType。

## 验证实际产物

用同一配置复检，在新的工程外目录执行[构建命令](configuration.md)。确认 `status` 为 `built`。交付 `payload/` 目录或以其内容为根的 `export.zip`，将含源码信息的 `report/` 留作本地诊断。

小游戏在对应开发者工具中打开含 `game.js` 和 `game.json` 的目录。浏览器通过 HTTP(S) 访问，模块通过宿主加载 `game.mjs`。核对首次启动、关卡切换、分包失败重试、触摸、音画与存档。记录配置差异、输出路径、主包与各分包大小、已测环境和剩余阻塞。
