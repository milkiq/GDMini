# GDMini

> **Godot 4.8 的 2D 与 3D 小游戏运行时和多平台导出插件**
> 将官方 Godot 4.8-stable 工程编译并打包至 **抖音小游戏**、**微信小游戏**、**TapTap 小游戏** 与 **Web H5**，无需 Godot Wasm 运行时。3D 支持范围以 Knotlings 工程为基准，详见 [3D 导出与验证](docs/spatial.md)。

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Godot](https://img.shields.io/badge/Godot-4.8--stable-478cbf.svg)](https://godotengine.org/)

## 核心特性

- **零环境变量、开箱即用**：每个 Release 直接提供标准 `addons/gdmini/` 插件压缩包，内置 JS 运行时、构建管线、esbuild 与可选 GDScript Recorder，并自动复用当前运行的官方 Godot 4.8 编辑器。
- **统一小游戏构建台**：顶部工具栏一键打开，集中管理多平台参数（AppID / Client ID / 方向 / 超时 / 编译选项）、工程外输出目录、分包预算预检与图片/音频交付压缩。完整配置示例见 [`examples/gdmini.example.json`](examples/gdmini.example.json)。
- **3D 导出**可在构建台选择「3D 场景 · WebGL 2」，也可使用标准 **GDMini 3D** 预设或 CLI 参数 `--renderer webgl3d`。支持自定义着色器、动态网格、触控、子视口和 2D 界面。参见 [编辑器操作](docs/spatial-editor.md) 与 [独立样例](examples/spatial)。
- **导出期双 2D 物理后端切换**：默认 **Planck.js**（纯 JS 轻量，零 Wasm 开销），可选 **Rapier2D**（Rust + Wasm，适合高密度多体碰撞）；未选中后端 0 字节打入产物。

## 快速开始

### 1. 环境要求

- 官方 [Godot 4.8-stable](https://godotengine.org/download/archive/4.8-stable/)（Windows x64 标准版）
- Python 3.10+（3D 小游戏默认压缩需 `python -m pip install Pillow fonttools`，2D 图片优化需 Pillow，MP3 转码需本机 `ffmpeg`）
- Node.js 18+

### 2. 安装插件

前往 **[Releases](https://github.com/milkiq/GDMini/releases)** 下载对应压缩包：

| 发行包 | 体积（约） | 说明 |
|---|---:|---|
| `gdmini-godot-plugin-vX.Y.Z-full-win64.zip` | ~26 MB | **推荐 · 一体化开箱即用包**，已内嵌 GDScript Recorder |
| `gdmini-godot-plugin-vX.Y.Z-win64.zip` | ~7 MB | **轻量插件包**（适合提交至项目仓库），配合独立 Recorder 跨项目共享 |
| `gdmini-recorder-4.8-win64.zip` | ~19 MB | 配套无头 Godot 4.8 GDScript 字节码记录器 |

1. 解压至 Godot 4.8 工程根目录，使目录结构为 `res://addons/gdmini/plugin.cfg`。
2. 在编辑器打开 **项目 → 项目设置 → 插件（Plugins）** 启用 **GDMini**。
3. 点击顶部工具栏 **GDMini**（或 **项目 → 工具 → GDMini · 小游戏构建台**），填写输出路径与目标平台配置后即可一键预检与构建。

### 3. 在 2D 工程中用 FileAccess 读取文本

导出器会打包 `FileAccess.get_file_as_string()` 和 `FileAccess.open(..., FileAccess.READ)` 直接读取的 `res://` 文本。路径来自参数或运行时计算时，在工程根目录的 `gdmini.resources.json` 中列出所有可能读取的文件。已有的 `resources` 列表仍供 `ResourceLoader` 使用。

```json
{"version": 1, "dataFiles": ["res://data/zh.txt", "res://data/en.txt"]}
```

- 支持 UTF-8 文本（可含 BOM），扩展名限 `txt/json/csv/cfg/ini/xml/dat/md/yaml/yml`。保留原始换行和字节长度。导出时排除隐藏文件、含 `.gdignore` 的目录及其他工程忽略项。
- 静态路径缺失会发出警告，`open` 返回 `null`，`get_file_as_string` 返回空串。清单文件缺失、读取被排除的文件、动态读取没有清单或无法确认只读模式时，构建会报错。
- 动态读取只接受 `dataFiles` 中的精确路径。可先用 `FileAccess.file_exists(path)` 判断，直接读取未声明路径会抛出 `TypeError`。可在 `report/linked.json` 的 `data_files` 中核对入包路径、正文和字节数。

### 4. 2D 动态清单与 AI 辅助适配

在「分包与资源压缩 → 高级工程选项」点击「扫描并预览动态清单」，查看调用位置、筛选候选并勾选运行时需要的目标。右侧可以复制完整 JSON。点击「预检通过后合并写入」仅更新动态清单，默认写入 `gdmini.resources.json`。扫描后清单被修改时请重新扫描。导入会执行工程代码，请仅对可信工程使用，第三方编辑器插件需要单独确认信任。

安装版的命令行示例（从游戏工程根目录运行，替换官方编辑器路径，轻量包另加 `--recorder` 指定 Recorder）：

```sh
python -B -X utf8 addons/gdmini/sdk/build/cli.py . --godot-exe "EDITOR" --scan-dependencies
python -B -X utf8 addons/gdmini/sdk/build/cli.py . --godot-exe "EDITOR" --apply-scan ../scan.json
python -B -X utf8 addons/gdmini/sdk/build/cli.py . --install-skill
```

有统一配置时两条扫描相关命令都加 `--config gdmini.json`。将首次输出保存为工程外 UTF-8 JSON，核对候选后修改其中的 draft，再运行第二条命令。无法可靠推断时 draft 可能为 null，需根据实际调用补全。详情见[动态依赖速查](skills/gdmini-adapt/references/dynamic-dependencies.md)。

构建台可将 [gdmini-adapt](skills/gdmini-adapt/SKILL.md) 安装到工程的 `.agents/skills/`，已有目录不会被覆盖。也可以直接复制提示词，让编码助手读取随插件分发的指引。

### 5. 2D 和 3D 的分包与依赖分析

在构建台的「分包与资源压缩」选择「按依赖自动分包」，再点「预检体积与兼容性」。两种工程共用资源依赖图和分包规划器。主场景、自动加载项和同步引用在启动时就绪。能确认目标的 `ResourceLoader.load_threaded_request` 及其独有资源可延后到脚本请求时加载，也可在首帧显示后预取。

3D 未配置分包入口时默认使用自动策略。已有 2D 工程保留原有策略，可显式启用 `--package-strategy auto`。如果所有资源都需要同步访问，导出结果可能只有启动分包。详见[分包策略、诊断报告和 ESM 宿主接入](docs/packages.md)。

## 从源码构建与测试

```bash
npm ci
npm run test:all

# 一键下载官方 Godot 4.8 + 生成 extension_api.json 并从源码构建自定义 Recorder（本地与 CI 统一入口）
npm run setup:tools           # 等价于先跑 npm run setup:godot 再跑 npm run build:recorder
# 若缺失 Python 依赖（scons / zstandard），可追加自动安装参数：
python -X utf8 build/setup_tools.py recorder --install-deps

# 3D 运行时、示例导出、错误处理和 Godot 编辑器预设
npm run test:spatial

# 真实导出 2D 和 3D 样例，检查异步加载与切换场景
npm run test:package-delivery
# 安装 compat 依赖后，可在本机 Chrome 中追加微信宿主测试
npm ci --prefix compat
npm run test:package-delivery -- --chrome

# 打包 Godot 插件（轻量包 / 含 Recorder 一体包）并运行四端导出冒烟测试
npm run build:plugin
npm run build:plugin:full
npm run test:smoke
```

## 目录结构

```text
addons/gdmini/      Godot 4.8 编辑器插件与小游戏构建台
build/              导出管线、GDScript 编译器、分包规划器、媒体压缩与插件打包脚本
engine/             @gdmini/engine2d TypeScript 运行时源码
features/           特性清单与模块树摇元数据
hosts/              抖音 / 微信 / TapTap / 浏览器宿主适配层
examples/           示例工程与配置文件模板（gdmini.example.json）
tests/              单元测试、模块边界守卫与回归套件
```

## 开源协议

基于 [MIT License](LICENSE) 开源。第三方组件版权声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [Godot-MIT.txt](Godot-MIT.txt)。
