# 命令与配置

从游戏工程根目录调用 `addons/gdmini/sdk/build/cli.py`。需要 Python 3.10+、Node.js 18+、官方 Godot 4.8-stable 和与 SDK 配套的 Recorder。

## 用同一套配置预检和构建

下面的命令假设游戏已有 `gdmini.json`。把 `EDITOR` 换成官方编辑器可执行文件路径，已设置 `GDMINI_GODOT` 时可省略 `--godot-exe "EDITOR"`。完整包自动使用 SDK 的 `bin/`，轻量包加 `--recorder "配套的 Recorder 目录"`。CLI 不读取编辑器全局选项。

```sh
python -B -X utf8 addons/gdmini/sdk/build/cli.py . --godot-exe "EDITOR" --config gdmini.json --review
python -B -X utf8 addons/gdmini/sdk/build/cli.py . --godot-exe "EDITOR" --config gdmini.json --out ../gdmini-verify
```

- CLI 只在传入 `--config` 时读统一配置。没有配置时，用真实目标和渲染器替换 `--config gdmini.json`，例如微信 3D 用 `--target wechat --renderer webgl3d`。只做一次验证时优先使用命令行覆盖，保留工程原配置。
- 分开捕获 UTF-8 的 stdout、stderr 和退出码。预检通过时 `status` 为 `checked`，不会发布产物。退出码 2 时先看 stdout 的 `issues` 或 stderr 的错误对象。需要保留诊断文件时，用 `--check --out ../gdmini-check` 替换 `--review`。
- `--out` 使用工程外的新目录或空目录。复用受 GDMini 管理的输出目录时才用 `--deploy-dir`。仅运行预检、扫描或安装 Skill 时无需设置输出目录。

## 合并现有设置

| 配置 | 使用条件 |
| --- | --- |
| `target`、`platforms` | 目标为 `wechat`、`douyin`、`taptap`、`browser` 或 `module`。沿用对应的 `appid`、`projectname`、`deviceOrientation` 和 TapTap 的 `client_id`，不编造标识。 |
| 2D | `renderer` 选 `canvas2d` 或 `webgl2`。物理后端 `physics` 默认为纯 JS 的 `planck`，也可选用 Wasm 的 `rapier`。保留已有的 `options.resources`、`options.touch_layout` 和 `options.variant` 路径。 |
| 3D | `renderer` 设为 `webgl3d`。不沿用 2D 的 Rapier、触控布局、动态清单、导出变体或 `packages.media`。检查工程根目录是否有自动读取的 `gdmini.resources.json`，冲突时在独立副本核对，保留原文件。 |
| 分包与导入 | 优先读内联 `packages`，缺省时自动查找 `gdmini.packages.json`。检查 `options.single_package`、`options.import_settings` 与默认的 `gdmini.import.json`。导入设置要求已信任插件。 |

## 安装或更新 Skill

可直接阅读 `addons/gdmini/sdk/skills/gdmini-adapt/SKILL.md`。2D 构建台在「分包与资源压缩 → 高级工程选项」提供「复制适配提示词」和「安装 Skill 到当前工程」。2D 和 3D 工程都可用下面的命令安装。

```sh
python -B -X utf8 addons/gdmini/sdk/build/cli.py . --install-skill
```

目标为 `.agents/skills/gdmini-adapt/`。安装不会覆盖已有目录。若提示 `SKILL_INSTALL`，先比对已安装内容和随包版本，保留本地定制。
