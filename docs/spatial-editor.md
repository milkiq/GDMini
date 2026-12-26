# 在 Godot 中导出 GDMini 3D

用官方 Godot 4.8-stable 打开可信工程，启用 GDMini 插件。点击工具栏的 **GDMini**，在「基础与输出」检查 SDK、编辑器和 Recorder 的路径。请使用同一版本的插件和 Recorder。构建台会通过本机的 `python` 和 Node.js 运行导出工具。

## 构建台

1. 在「基础与输出」选择抖音、微信、TapTap、Web 或 ESM 模块，将「工程类型」设为 **3D 场景 · WebGL 2（webgl3d）**。小游戏和浏览器运行时需要 WebGL 2。ESM 模块导出 `game.mjs` 和资源，渲染由外部宿主负责。
2. 把输出目录设在工程外，例如 `../gdmini-build/knotlings-wechat`。按需勾选同时导出 ZIP。
3. 在「平台配置」填写本次目标的项目名称、AppID、屏幕方向等信息。浏览器标题留空时使用工程名称。
4. 在「分包与资源压缩」设置主包、总包和启动分包的字节预算。小游戏默认按每个启动分包 3,800,000 字节拆分。每个资源须完整放入一个包，全部启动资源就绪后才开始游戏。单包模式会忽略分包和预算规则。
5. 点击「预检体积与兼容性」。预检使用当前表单，不写入工程配置。检查「预检与日志」中的 3D 资源统计、启动分包、压缩明细和预算。点击「一键构建小游戏」后会先保存 `res://gdmini.json`，再生成产物。

3D 资源压缩默认在小游戏开启，在浏览器和 ESM 模块关闭。压缩需要 Pillow 和 fontTools。若完整插件已包含 `sdk/tools/fonttools/`，只需在构建环境安装 Pillow，否则运行 `python -m pip install Pillow fonttools`。微信使用原尺寸 JPEG 和 PNG，抖音和 TapTap 可使用 WebP。导出时保留透明度，字体根据工程文本裁剪。请在真机检查运行时拼接的文字、用户输入和多语言文本。若动态文字缺字，可关闭压缩后重新构建。原始工程素材保持不变。

工程已有的 2D 设置在切换工程类型时会保留。3D 不支持 Rapier2D、虚拟触控布局、动态资源白名单、按需分包或 2D 图片与音频压缩参数。遇到冲突时切回 2D 调整对应选项，并检查工程根目录自动读取的 `gdmini.resources.json` 和 `gdmini.packages.json`。2D 物理后端的默认值 `planck` 在 3D 模式下不启用物理模拟。

## 微信真机调试

用微信开发者工具导入包含 `game.js`、`game.json` 和 `project.config.json` 的文件夹，确认 AppID 后点击「编译」和「真机调试」。微信包在导出时生成 ES2015 语法并逐个检查主包和分包脚本，可关闭开发者工具的 ES6 转换和增强编译。手机仍需支持 WebGL 2。

如果旧包提示 `invalid file: game.js` 或 `Unexpected token ?`，请更新插件并重新导出到空目录，保留原项目的 AppID 和私有配置。若日志仍显示旧的 `??` 或 `?.`，检查导入路径并清除编译缓存后重试。

部分微信开发者工具会过滤 `.webp` 和 `.otf`。微信导出会把大尺寸透明图拆为 JPEG 色彩图和无损 PNG 透明度图，加载后在内存中合成，字体转为 TrueType。关闭压缩后仍会转换这些扩展名，源 WebP 改用无损 PNG，字体保留所有字符。请给未压缩的资源留出足够的分包预算。

旧包如提示 `Texture not loaded` 并指向 `.webp`，请更新插件，重新导出完整微信包。更新已导入的目录时，保留两份项目配置，一并替换 `game.js`、`game.json` 和整个 `packs` 目录。关闭并重新打开项目后再编译。

## 标准导出预设

在「项目 → 导出」中添加 **GDMini 3D**，选择 `gdmini/host`，按需指定 `gdmini/config`。取消「导出调试版」并选择工程外的 ZIP 路径。原有 **GDMini 2D** 预设、`canvas2d` 和 `webgl2` 继续用于 2D 工程。

| 预设中的 `gdmini/compact_3d` | 生效方式 |
| --- | --- |
| `auto` | 读取项目的 `options.compact_3d`，缺省时使用目标平台默认值 |
| `on` | 强制开启，相当于 `--compact-3d` |
| `off` | 强制关闭，相当于 `--no-compact-3d` |

下面的 `gdmini.json` 可用于微信预检与构建。省略 `options.compact_3d` 可让工作台和 CLI 随平台自动切换。命令行需用 `--config` 指定此文件。

```json
{
  "version": 1,
  "target": "wechat",
  "renderer": "webgl3d",
  "output": { "dir": "../gdmini-build/knotlings-wechat", "zip": true },
  "packages": { "version": 1, "packages": [], "startup_pack_bytes": 3800000 }
}
```

在已编译且配好工具链的 GDMini 仓库，运行 `python -B -X utf8 tests/spatial_editor.py` 可验证工作台和三个标准导出预设。测试使用 `.work/spatial/editor/` 下的独立示例工程和编辑器配置。
