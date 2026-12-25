# GDMini

> **面向商业化小游戏交付的 Godot 4.8 2D 运行时与多平台导出插件**  
> 一键将官方 Godot 4.8-stable 2D 工程编译并打包至 **抖音小游戏**、**微信小游戏**、**TapTap 小游戏** 与 **Web H5**，无需 Godot Wasm 运行时，首包轻量、启动迅速。

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Godot](https://img.shields.io/badge/Godot-4.8--stable-478cbf.svg)](https://godotengine.org/)

---

## 核心特性

- **零环境变量、开箱即用的 Godot 插件**：每个 Release 直接产出标准 `addons/gdmini/` 插件压缩包，内置 JS 引擎运行时、构建管线、esbuild 与可选 GDScript Recorder，并自动复用当前运行的官方 Godot 4.8 编辑器。
- **统一小游戏构建台（Workbench）**：内置可滚动、自适应屏幕的商业化构建面板（顶部工具栏 `GDMini` 一键打开），集成：
  - **多平台商业化配置**：可视化填写抖音 / 微信 / TapTap 的 `appid`、`client_id`、`projectname`、`libVersion`、`deviceOrientation`、`showStatusBar`、`iOSHighPerformance`、`openDataContext`、`networkTimeout`、开发者工具编译选项（`urlCheck` / `es6` / `enhance` / `postcss` / `minified` / `bigPackageSizeSupport`）、小游戏跳转白名单以及 Web 页面标题与背景色。
  - **直出开发者工具目录 + ZIP 归档**：原子同步到工程外的指定输出目录，支持抖音/微信/TapTap 开发者工具直接打开热刷新。
  - **分包与体积预算预检**：可视化配置 `main_budget` / `total_budget` / `startup_pack_bytes`、按需子包与首屏后预取，冲突与超预算直接定位并给出中文修复建议。
  - **交付期图片/音频压缩**：仅作用于导出产物（不修改原工程素材），支持不透明图转 JPEG 4:4:4、透明 PNG 色深量化、MP3 码率与 WAV 采样率裁剪。
- **导出期可切换的双开源 2D 物理后端**：
  - **Planck.js（默认）**：纯 JS 刚体物理，零 Wasm 开销，首包极小，适合大多数休闲、动作与割草类小游戏。
  - **Rapier2D（Rust + Wasm）**：高密度多体碰撞性能更强，适合强物理交互玩法（微信小游戏自动生成 `.wasm.br`）。
  - 两种后端通过静态树摇严格隔离，**未选中的物理后端 0 字节打入产物**。
- **编辑器与 CI 共用同一份配置**：项目根目录的 `gdmini.json` 同时驱动 Godot 编辑器一键打包与命令行 / CI 自动化构建。

---

## 快速开始（Godot 编辑器插件）

### 1. 环境要求

- **官方 [Godot 4.8-stable](https://godotengine.org/download/archive/4.8-stable/)**（Windows x64 标准版）
- **Python 3.10+**（若需开启图片压缩，安装 `pip install pillow`；若需 MP3 转码，本机需有 `ffmpeg`）
- **Node.js 18+**（用于打包期模块捆绑）

### 2. 下载并安装插件

前往本仓库 **[Releases](https://github.com/milkiq/GDMini/releases)** 页面下载最新版本：

| 发行包 | 体积（约） | 适用场景 |
|---|---:|---|
| `gdmini-godot-plugin-vX.Y.Z-full-win64.zip` | ~26 MB | **推荐 · 一体化开箱即用包**，已内嵌 GDScript Recorder，解压即用 |
| `gdmini-godot-plugin-vX.Y.Z-win64.zip` | ~7 MB | **轻量插件包**（适合提交至业务项目 Git），配合独立 Recorder 跨项目共享 |
| `gdmini-recorder-4.8-win64.zip` | ~19 MB | 配套的无头 Godot 4.8 GDScript 字节码记录器 |

安装步骤：
1. 将插件压缩包解压到你的 Godot 4.8 工程根目录，使目录结构为 `res://addons/gdmini/plugin.cfg`。
2. 在 Godot 编辑器打开 **项目 → 项目设置 → 插件（Plugins）**，勾选启用 **GDMini**。
3. 点击编辑器顶部工具栏的 **GDMini** 按钮（或菜单 **项目 → 工具 → GDMini · 小游戏构建台**）打开构建台。
4. 若使用轻量版插件，在 **「1. 基础与输出 → GDScript Recorder 目录」** 选择一次解压好的 Recorder 目录即可（写入编辑器全局设置，所有工程共享）。

### 3. 配置并一键构建

1. 在 **「1. 基础与输出」** 选择目标平台（抖音 / 微信 / TapTap / Web）、渲染后端（推荐 `webgl2`）、2D 物理后端（`planck` 或 `rapier`）以及工程目录外的输出路径（如 `../gdmini-build/mygame-douyin`）。
2. 在 **「2. 平台配置」** 填入对应小游戏平台的 `AppID`（TapTap 同步填写 `Client ID`）、屏幕方向、基础库版本、网络超时与编译选项。
3. 按需在 **「3. 分包与资源压缩」** 配置子包入口、主包/总包预算及图片/音频压缩参数。
4. 点击 **「预检体积与兼容性」** 检查包体与兼容项，无误后点击 **「一键构建小游戏」**。
5. 点击 **「打开输出目录」**，直接使用抖音 / 微信 / TapTap 开发者工具导入该目录即可预览、调试与上传。

---

## 平台配置字段参考（`gdmini.json`）

在构建台点击「保存配置」会在工程根目录生成 `res://gdmini.json`（可提交至版本控制供团队与 CI 共用）：

```json
{
  "version": 1,
  "target": "douyin",
  "renderer": "webgl2",
  "physics": "planck",
  "output": {
    "dir": "../gdmini-build/mygame-douyin",
    "zip": true
  },
  "options": {
    "single_package": false,
    "trusted_plugins": false
  },
  "platforms": {
    "douyin": {
      "appid": "ttxxxxxxxxxxxxxxxx",
      "projectname": "MyGame",
      "deviceOrientation": "landscape",
      "showStatusBar": false,
      "networkTimeout": {
        "request": 10000,
        "connectSocket": 10000,
        "uploadFile": 10000,
        "downloadFile": 10000
      },
      "setting": {
        "urlCheck": true,
        "es6": true,
        "postcss": true,
        "minified": true
      },
      "navigateToMiniGameAppIdList": []
    },
    "wechat": {
      "appid": "wxxxxxxxxxxxxxxxxx",
      "projectname": "MyGame",
      "libVersion": "latest",
      "deviceOrientation": "landscape",
      "showStatusBar": false,
      "openDataContext": "",
      "networkTimeout": { "request": 10000 },
      "setting": {
        "urlCheck": true,
        "es6": true,
        "enhance": true,
        "postcss": true,
        "minified": true,
        "bigPackageSizeSupport": false
      }
    },
    "taptap": {
      "appid": "tap_app_id",
      "client_id": "tap_client_id",
      "projectname": "MyGame",
      "deviceOrientation": "landscape",
      "showStatusBar": false,
      "iOSHighPerformance": true,
      "setting": { "urlCheck": true, "es6": true, "minified": true }
    },
    "browser": {
      "title": "MyGame",
      "backgroundColor": "#101820"
    }
  },
  "packages": {
    "version": 1,
    "strict": true,
    "main_budget": 3900000,
    "total_budget": 19900000,
    "media": {
      "images": { "jpeg_quality": 82, "rgb_bits": 6, "min_bytes": 65536 },
      "audio": { "mp3_kbps": 96, "wav_rate": 22050 }
    },
    "packages": []
  }
}
```

---

## CI / 命令行构建

同一份插件包与 `gdmini.json` 无需图形界面即可在 CI 中直接执行：

```bash
# 读取项目根目录的 gdmini.json 一键导出
python -X utf8 my-game/addons/gdmini/sdk/build/cli.py my-game \
  --config my-game/gdmini.json \
  --godot-exe /path/to/Godot_v4.8-stable_win64_console.exe \
  --recorder /path/to/godot.windows.template_debug.x86_64.console.exe

# 在命令行覆盖目标平台、物理后端或输出目录
python -X utf8 my-game/addons/gdmini/sdk/build/cli.py my-game \
  --config my-game/gdmini.json \
  --godot-exe /path/to/Godot_v4.8-stable_win64_console.exe \
  --target wechat \
  --physics rapier \
  --deploy-dir ./out/wechat \
  --zip-out ./out/mygame-wechat.zip
```

> 若已将 Recorder 放入 `addons/gdmini/sdk/bin/`（即使用 `-full` 一体化插件包），可省略 `--recorder` 参数。

---

## GitHub Actions 自动构建与发版

本仓库内置两套开箱即用的 GitHub Actions 工作流：

- **持续集成（[`.github/workflows/ci.yml`](.github/workflows/ci.yml)）**：每次推送到 `main` 或发起 Pull Request 时，在 Windows 与 Ubuntu 上自动运行 TypeScript 编译、ES2020 模块边界检查、Planck + Rapier 全部单元测试、基准与清单守护测试以及插件打包冒烟测试。
- **打 Tag 自动发版（[`.github/workflows/release.yml`](.github/workflows/release.yml)）**：推送形如 `v1.0.0` 的标签时，自动拉取并校验官方 Godot 4.8-stable、导出 `extension_api.json`、从官方源码编译（并缓存）配套 GDScript Recorder、组装三份标准压缩包及 `SHA256SUMS.txt`、在示例工程上跑通四平台端到端导出测试，最后自动生成 Release Note 并发布到 GitHub Releases。

```bash
git tag v1.0.0
git push origin v1.0.0
```

---

## 从源码构建与本地测试

```bash
# 1. 安装依赖（自动执行 postinstall 准备 Rapier2D ESM 封装）
npm ci

# 2. 编译运行时并运行完整测试套件（边界检查 + Planck/Rapier 单元测试 + 守卫测试）
npm run test:all

# 3. 组装 Godot 插件包（若本机已准备 .local/extension_api.json 与 recorder，可加 --with-recorder）
python -X utf8 build/package_plugin.py --version 1.0.0 --out .work/plugin-dist
```

---

## 仓库结构

```text
addons/gdmini/      Godot 4.8 编辑器插件与小游戏构建台（plugin.gd / workbench.gd / sdk_locator.gd / platform.gd）
build/              Python 导出管线、GDScript 编译器、分包规划器、媒体压缩器、插件打包脚本及 Recorder 补丁
engine/             @gdmini/engine2d TypeScript 运行时源码（节点树、渲染、UI、动画、音频、寻路、Planck/Rapier 物理）
features/           支持特性清单与模块树摇元数据
hosts/              抖音 / 微信 / TapTap / 浏览器宿主适配层
scripts/            构建辅助脚本（含 Rapier2D ESM 打包预处理）
examples/           原生 Godot 4.8 示例工程（route-lab / island-hop）与独立 TS 示例
tests/              单元测试、模块边界守卫与回归套件
.github/workflows/  CI 与 Tag 自动发版工作流
```

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。第三方依赖与嵌入式算法的版权声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [Godot-MIT.txt](Godot-MIT.txt)。
