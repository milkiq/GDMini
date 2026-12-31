# 从源码构建与测试

Windows x64 使用 Node.js 24 和 Python 3.12，从 GDMini 仓库根目录运行命令。macOS 用户请参阅 [Apple Silicon CLI](#在-apple-silicon-上从源码使用-cli)。只使用已打包插件时，参见[首次导出](../README.md#第一次导出)。

## 构建插件

可下载[当前配套的 Windows x64 Recorder](https://github.com/milkiq/GDMini/releases/download/recorder-4.8-p6-v6-web-projection/gdmini-recorder-4.8-win64.zip)。将第二行的路径改为实际下载位置。安装和打包时都会对照[工具链锁定文件](../build/toolchain.json)校验两个可执行文件。

```powershell
npm ci
npm run setup:tools -- --recorder-zip "D:\tools\gdmini-recorder-4.8-win64.zip"
npm run build:plugin:full
```

旧版 [4.8-p6-v6-spatial](https://github.com/milkiq/GDMini/releases/download/recorder-4.8-p6-v6-spatial/gdmini-recorder-4.8-win64.zip) 仍可用于原有工程，但不包含 WebSocket、ZIP、GridMap 等模块。构建完整插件包必须使用当前配套的 Recorder，不能混用两个版本。

将 `.work/plugin-dist/` 中以 `-full-win64.zip` 结尾的插件包解压到游戏工程。若要跨工程共用 Recorder，可运行 `npm run build:plugin` 生成轻量包，在构建台指定配套的 Recorder 目录。

- **只编译 JS 运行时**可在安装依赖后运行 `npm run build`。
- **自行编译 Recorder** 需要 MinGW。使用 `npm run setup:tools`，或分开运行 `npm run setup:godot` 和 `npm run build:recorder`。缺少 SCons 或 zstandard 时可用 `python -X utf8 build/setup_tools.py recorder --install-deps`。编译环境可能影响哈希，详见 [Recorder 与 CI 制品](../compat/README.md#recorder-和-ci-制品)。
- **媒体处理**使用导出游戏时实际调用的 Python。图片优化需要 Pillow，3D 小游戏默认还会用 fontTools 裁剪字体。v1.2.1 的正式完整包已内置 fontTools，自己打包可按[3D 构建说明](spatial.md)加入，或在导出环境安装 `python -m pip install Pillow fonttools`。2D MP3 转码需要带 libmp3lame 的 FFmpeg。

## 选择测试

| 验证内容 | 命令 |
| --- | --- |
| 编译、模块边界、单元和配置检查 | `npm run test:all` |
| Godot 原版与两条实包路径的脚本对照 | `npm run test:web` |
| 加入本地 HTTP、WebSocket、Chrome 和小游戏 SDK 模拟 | `npm run test:web:full` |
| 3D 运行时、样例导出与编辑器预设 | `npm run test:spatial` |
| 2D 和 3D 异步加载与场景切换 | `npm run test:package-delivery` |
| 2D 导出变体、绘制与存档 | `npm run test:export2d` |

使用本机 Chrome 做宿主测试前，运行 `npm ci --prefix compat --ignore-scripts`。运行 `npm run test:package-delivery -- --chrome` 可验证微信分包。构建完整插件后，运行 `npm run test:smoke` 可检查四个 2D 宿主和 3D WebGL 2 示例。更多环境要求及原生对照见[兼容性测试](../compat/README.md)。

## 在 Apple Silicon 上从源码使用 CLI

使用原生 arm64 Python、Node.js 和官方 Godot 4.8-stable。工具链会选择 [macOS arm64 清单](../build/toolchain.macos-arm64.json)。Windows x64 仍使用 [Windows 清单](../build/toolchain.json)。当前 macOS 支持范围为源码和命令行导出，发布页的 Windows 插件包不能用作 macOS Recorder。

```sh
npm ci
npm run build
export GDMINI_GODOT="/Applications/Godot.app"
python3 -B build/setup_tools.py godot
export GDMINI_RECORDER="/path/to/recorder-directory"
python3 -B build/cli.py examples/spatial --target module --renderer webgl3d --out .work/demo-module
python3 -B tests/spatial_export.py
```

将示例中的路径换成本机的应用和 Recorder 目录。也可用 `--godot-exe` 和 `--recorder` 指定程序，支持 `.app`、`Contents/MacOS/Godot` 和 `godot.macos.template_debug.arm64`。设置工具会核对编辑器摘要，调用已安装的应用生成并校验 `extension_api.json`。默认缓存为 `.local`，可通过 `GDMINI_TOOLS` 指向独立目录。运行微信图片测试还需 Pillow 与 fontTools。

自行编译需要 Xcode、macOS SDK、SCons 和清单指定的 zstandard。运行 `python3 -B build/setup_tools.py recorder --install-deps`，默认下载并校验锁定的源码包，或用 `--src` 指定对应的 Git 检出。使用默认安装位置时不要设置 `GDMINI_RECORDER`。工具链不同可能导致二进制摘要不同，构建命令会保留候选文件并停止安装。核对源码、构建参数和兼容性后，可在独立的 SDK 副本中用 `--force --update-pin` 更新该平台的清单。导出时仍会检查编辑器、Recorder、API 摘要、版本和脚本协议。
