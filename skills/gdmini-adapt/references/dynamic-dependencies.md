# 依赖扫描

从游戏根目录执行下面的命令。沿用[预检所用参数](configuration.md#用同一套配置预检和构建)，尤其是 `--config`、`--renderer`、Recorder 和 2D 变体。将 stdout 原样保存为工程外的 UTF-8 JSON，另存 stderr。

```sh
python -B -X utf8 addons/gdmini/sdk/build/cli.py . --godot-exe "EDITOR" --config gdmini.json --scan-dependencies
```

扫描不会写入清单。若 `status` 为 `blocked`，先查 `issues`。成功时查看 `graph`、`dependencies` 和 `sites`。记录可能包含未调用函数，候选项仍需结合调用者和真实数据核实。

## 3D 只读报告

`profile: spatial`、`readOnly: true` 表示只读分析。查看 `startup`、`threaded` 和 `dynamic`，沿引用链查找同步访问。无法确定目标的同步读取可能保留整组资源。不要生成动态清单或调用 `--apply-scan`。实际归属以[导出报告](adaptation.md)为准。

## 2D 动态清单

1. 核对 `path`、`revision`、`existing`、`sites`、`candidates` 和 `draft`。若 `partial` 为真，扫描只覆盖部分依赖，不能据此断定没有延后加载的资源。检查 `graphIssue` 和未确认的动态调用。
2. 以 `existing` 为基础补全 `draft`。草稿可能为 `null`。首次显式声明会替代部分自动推断，保留已使用的格式化路径匹配结果。不要把所有候选或敏感文本加入清单。
3. 只修改报告里的 `draft`，保留原始 `path` 和 `revision`。有写入授权时，将完整报告存为工程外的 `../scan.json`，用下方命令预检并增量写入。仅需验证草稿时，把 `draft` 对象单独保存为工程外的 JSON，配合 `--resources ../draft.json --review` 使用。

```sh
python -B -X utf8 addons/gdmini/sdk/build/cli.py . --godot-exe "EDITOR" --config gdmini.json --apply-scan ../scan.json
```

核对 `status` 为 `checked` 且 `applied` 指向实际清单，默认是 `gdmini.resources.json`。清单有并发修改或新增场景、脚本时，重新扫描。编辑器对应操作为「扫描并预览动态清单」和「预检通过后合并写入」。

### 选择声明字段

按实际调用选取字段。例如，关卡由路径加载、计数器由脚本动态访问时，可使用以下结构。

```json
{"version":1,"resources":["res://levels/one.tscn"],"dynamicProperties":{"res://counter.gd":["total"]},"dynamicMethods":["increase"]}
```

- `resources` 列出动态 `load` 和 `ResourceLoader.load` 的确切资源路径，排除脚本、目录和通配符。保持 `includeLinked` 原值。标为 `staticOnly` 的调用要求静态路径。
- `dynamicProperties` 优先按已链接脚本列出字段，数组形式表示全局列表。`dynamicMethods` 列出实例方法，空数组会禁用动态调用并可能导致代码裁剪。
- `scriptMetadata` 要求显式声明方法和字段。`dynamicClasses` 还要求 `scriptMetadata` 为真，只接受支持的全局脚本类路径。
- `importSuggestion` 属于独立的 `gdmini.import.json`。仅在已信任插件且核对过源码后，使用已启用插件命名空间内的布尔或整数设置。

### 用 FileAccess 读取工程文本

`FileAccess.get_file_as_string()` 和 `FileAccess.open(..., FileAccess.READ)` 直接读取的 `res://` 字面量路径会自动打包。路径来自变量或拼接时，将所有实际读取的文件逐个加入 `dataFiles`。下面是清单片段，合并时保留其他字段。

```json
{"version":1,"dataFiles":["res://data/zh.txt","res://data/en.txt"]}
```

- 支持 UTF-8 文本，可带 BOM，扩展名限 `txt/json/csv/cfg/ini/xml/dat/md/yaml/yml`。保留原始换行和字节长度。隐藏文件、含 `.gdignore` 的目录及其他被排除的文件不能靠清单恢复。
- 字面量路径缺失会产生警告，`open` 返回 `null`，`get_file_as_string` 返回空串。显式声明的文件缺失、读到被排除的文件、动态读取缺少声明或无法确认只读模式时，预检会阻塞。
- 动态读取未声明的路径会抛出 `TypeError`。可先用 `FileAccess.file_exists(path)` 检查可选文件。到 `report/linked.json` 的 `data_files` 核对入包路径、正文和字节数。
