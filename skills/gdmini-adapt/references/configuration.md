# 命令与配置

以下命令从游戏工程根目录运行，将 EDITOR 替换为官方可执行文件。若已配置 GDMINI_GODOT 可省略该参数。轻量包每次加 `--recorder "目录或可执行文件"`。CLI 不读取 Godot 的编辑器全局选项。

```sh
python -B -X utf8 addons/gdmini/sdk/build/cli.py . --godot-exe "EDITOR" --config gdmini.json --review
python -B -X utf8 addons/gdmini/sdk/build/cli.py . --godot-exe "EDITOR" --config gdmini.json --scan-dependencies
python -B -X utf8 addons/gdmini/sdk/build/cli.py . --godot-exe "EDITOR" --config gdmini.json --out ../gdmini-verify
```

没有 gdmini.json 时把 `--config gdmini.json` 换成 `--target wechat` 等实际目标。CLI 不自动读 gdmini.json。使用子进程捕获 stdout，按 UTF-8 解析 JSON，同时保留 stderr 和退出码。退出码 2 表示阻塞，检查 issues 或单个错误对象。--review 不发布产物。--out 需工程外新的或空的目录，生成 payload、report 和 export.zip。已有交付目录先确认归属再使用 --deploy-dir。

最小示例，请合并到原文件并保留未展示的字段。

```json
{"version":1,"target":"wechat","renderer":"webgl2","physics":"planck","output":{"dir":"../gdmini-build/wechat","zip":true},"options":{"trusted_plugins":false},"packages":{"version":1,"strict":true,"packages":[]}}
```

target 支持 douyin、wechat、taptap、browser、module。renderer 为 canvas2d 或 webgl2，physics 为 planck 或 rapier。platforms 下按目标填 appid、projectname、deviceOrientation，TapTap 可填 client_id。options.resources、import_settings、touch_layout 为路径，可用 res://。options.single_package 开启时会忽略分包配置。没有内联 packages 时可使用工程根目录 gdmini.packages.json。
