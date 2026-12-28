# 从源码构建与测试

在 Windows x64 上使用 Node.js 24 和 Python 3.12，从 GDMini 仓库根目录运行命令。只使用已打包插件时，参见[首次导出](../README.md#第一次导出)。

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
- **媒体处理**使用导出游戏时实际调用的 Python。图片优化需要 Pillow，3D 小游戏默认还会用 fontTools 裁剪字体。v1.2.0 的正式完整包已内置 fontTools，自己打包可按[3D 构建说明](spatial.md)加入，或在导出环境安装 `python -m pip install Pillow fonttools`。2D MP3 转码需要带 libmp3lame 的 FFmpeg。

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
