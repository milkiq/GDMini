# 动态依赖

运行 --scan-dependencies，保留报告中的 path、revision、existing、sites、candidates、draft。扫描不发布、不写入工程。编译记录覆盖场景及静态依赖，可能包括未调用函数。若 status 为 blocked，先修复导入或场景问题。staticOnly 要求静态路径。

从 existing 增量合并，draft 可能为空。无显式清单时要保留实际依赖的格式路径匹配结果，首次创建显式清单会替代自动推断。查阅调用者、插件配置和实际数据表，不能把全部候选或含密钥的文本加入清单。

```json
{"version":1,"resources":["res://levels/one.tscn"],"dataFiles":["res://data/zh.json"],"dynamicProperties":{"res://counter.gd":["total"]},"dynamicMethods":["increase"],"scriptMetadata":true,"dynamicClasses":["res://token.gd"]}
```

- resources 用于动态 load 和 ResourceLoader.load。仅列真实数据资源，不含脚本、目录和通配符。includeLinked 默认 false，保留原值。
- dataFiles 用于 FileAccess.READ 的 UTF-8 文本。直接读取的字面量路径通常不需要声明。
- dynamicProperties 优先按已链接脚本分别列字段，现有数组形式是全局列表。dynamicMethods 为实例方法名，缺省和空数组的语义不同。空数组禁用动态调用，甚至可能导致代码被裁剪。
- scriptMetadata 需要显式方法与字段列表。dynamicClasses 还需要 scriptMetadata 为 true，只接受受支持的全局脚本类路径。仅反射时可省略资源列表。
- importSuggestion 属于单独的 gdmini.import.json。核实插件源码中的真实开关后才考虑采用，只接受已启用插件命名空间下的布尔或整数值，仅用于临时导入。不要自动开启信任。

将修改后的完整报告存入工程外 UTF-8 JSON，保持 path 和 revision，替换 draft 为拟合并的完整清单。将扫描命令中的 --scan-dependencies 替换为 `--apply-scan ../scan.json`，其他参数不变。仅在预检通过时写入。核实返回的 status 为 checked，applied 指向实际清单。若有无关阻塞，可先用工程外草稿配合 --resources 和 --review 验证，保留未解决事项。新增场景或脚本后重新扫描，验证运行时实际分支。
