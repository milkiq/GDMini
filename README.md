# GDMini

GDMini 是 Godot 4.8 的 2D 和 3D 导出插件，支持**微信小游戏、抖音小游戏、TapTap 小游戏和 Web**。你可以在编辑器里预检包体、按资源依赖分包。游戏逻辑以 JavaScript 运行，无需加载 Godot Wasm 引擎。

[更新日志](CHANGELOG.md) · [正式发布页](https://github.com/milkiq/GDMini/releases/latest) · [Apple Silicon 源码构建](docs/build.md#在-apple-silicon-上从源码使用-cli)

## 第一次导出

准备 Windows x64、官方 [Godot 4.8-stable](https://godotengine.org/download/archive/4.8-stable/)、Python 3.10+ 和 Node.js 18+。导入会执行工程代码，请只构建可信工程。

1. 从[正式发布页](https://github.com/milkiq/GDMini/releases/latest)下载以 `-full-win64.zip` 结尾的完整插件包，内含配套 Recorder 和 fontTools。**v1.2.1 起支持 3D 和按依赖自动分包**。3D 浏览器运行需要 WebGL 2，小游戏默认的图片压缩还需安装 Pillow。
2. 解压到游戏工程根目录，确认存在 `res://addons/gdmini/plugin.cfg`。在 **项目 → 项目设置 → 插件** 中启用 GDMini。
3. 点击工具栏的 **GDMini**，选择平台和工程类型，填写平台参数，把输出目录设在工程外。
4. 点击 **预检体积与兼容性**，通过后点击 **一键构建小游戏**。将输出目录导入对应平台的开发者工具，Web 产物可直接部署到静态站点。

## 文档与示例

- [Web 与小游戏兼容范围](docs/web-compatibility.md) · [API 清单与缺口](docs/web-api.md) · [专项回归](docs/web-compatibility.md#从源代码复测)
- [资源与运行状态](docs/web-introspection.md) · [场景瓦片](docs/tile-scenes.md) · [2D 网格](docs/mesh2d.md) · [骨骼蒙皮](docs/skeleton2d.md) · [关节](docs/joints2d.md)
- [2D 示例](examples/island-hop) · [3D 示例](examples/spatial) · [配置示例](examples/gdmini.example.json)
- [3D 导出操作](docs/spatial-editor.md) · [3D 支持范围](docs/spatial.md#支持范围) · [分包与依赖分析](docs/packages.md)
- [智能体适配 Skill](skills/gdmini-adapt/SKILL.md) · [源码构建与测试](docs/build.md)

[MIT 许可证](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md) · [Godot 许可](Godot-MIT.txt)
