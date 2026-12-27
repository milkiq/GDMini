# 从源码构建与测试

在 Windows x64 上使用 Node.js 24 和 Python 3.12，从 GDMini 仓库根目录运行命令。只使用已打包插件时，参见[首次导出](../README.md#第一次导出)。

## 构建插件

完整的 Web 与小游戏功能需要当前源码配套的 Recorder。建议从 Godot 4.8 源码构建，或使用与 [工具链锁定文件](../build/toolchain.json) 两个文件摘要都匹配的独立 ZIP。下列命令需要 MinGW、SCons 和 zstandard。

```powershell
npm ci
npm run setup:tools
npm run build:plugin:full
```

已有配套 ZIP 时，把上面的第二行换成 `npm run setup:tools -- --recorder-zip "D:\tools\gdmini-recorder-4.8-win64.zip"`。旧版 [4.8-p6-v6-spatial](https://github.com/milkiq/GDMini/releases/download/recorder-4.8-p6-v6-spatial/gdmini-recorder-4.8-win64.zip) 仍可用于原有工程，但不包含 WebSocket、ZIP、GridMap 等模块。安装程序只接受完整匹配的二进制组合，不能混用两个版本。

将 `.work/plugin-dist/` 中以 `-full-win64.zip` 结尾的插件包解压到游戏工程。若要跨工程共用 Recorder，可运行 `npm run build:plugin` 生成轻量包，在构建台指定配套的 Recorder 目录。

- **只编译 JS 运行时**可在安装依赖后运行 `npm run build`。
- **自行编译 Recorder** 需要 MinGW。使用 `npm run setup:tools`，或分开运行 `npm run setup:godot` 和 `npm run build:recorder`。缺少 SCons 或 zstandard 时可用 `python -X utf8 build/setup_tools.py recorder --install-deps`。编译环境可能影响哈希，详见 [Recorder 与 CI 制品](../compat/README.md#recorder-和-ci-制品)。
- **媒体处理**使用构建插件或导出游戏时实际调用的 Python。2D 图片优化需要 Pillow，3D 小游戏默认压缩使用 Pillow 和 fontTools，可运行 `python -m pip install Pillow fonttools`。2D MP3 转码需要带 libmp3lame 的 FFmpeg。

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
