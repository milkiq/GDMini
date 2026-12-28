# 在导出包里查询资源、场景和运行状态

2D 与 3D 都支持下列查询。导出器根据脚本使用的接口收集信息，每个游戏实例持有自己的资源表与监视器。在项目中使用查询接口不会把未引用的目录、脚本或场景加入发布包。

## 用 UID 找到已打包的资源

```gdscript
const MENU := preload("res://menu.tscn")

func menu_path() -> String:
    var text := ResourceUID.path_to_uid(MENU.resource_path)
    return ResourceUID.ensure_path(text)
```

有持久 UID 的场景、资源和脚本可通过表查询。脚本使用源工程已有的 `.gd.uid`，临时导入产生的标识不会写回源工程或变成稳定引用。未知路径调用 `path_to_uid` 时原样返回，`ResourceLoader.get_resource_uid` 则返回 `ResourceUID.INVALID_ID`。查询已有标识可用 `has_id`、`get_id_path` 和 `uid_to_path`。这些接口不会注册新标识，也不会触发资源下载或加载。

`text_to_id` 与 `id_to_text` 处理 63 位非负标识。数值超出 JavaScript 的安全整数范围时需要宿主提供 `BigInt`。在不确定的小游戏环境里建议始终使用 `uid://` 字符串及路径转换函数。不要把大 ID 先转成浮点数或普通 JSON 数字，也不要依赖它与普通数值混算。

## 不创建节点也能读场景

```gdscript
func describe(scene: PackedScene):
    var state := scene.get_state()
    for i in state.get_node_count():
        print(state.get_node_path(i), state.get_node_type(i))
        for j in state.get_node_property_count(i):
            print(state.get_node_property_name(i, j))
```

`PackedScene.get_state()` 保留源文件的节点顺序、父路径、所有者、分组、实例引用、持久连接和属性名。引用的子场景可经 `get_node_instance()` 查看，继承来源用 `get_base_scene_state()` 读取。场景实例在运行时新增或修改的节点不会改变这份数据。

只有使用 `get_node_property_value()` 才会附带属性值。此时，已链接场景中经专用编码转换、不能恢复为原值的属性会在构建时报 `SCENE_STATE_VALUE`。只列名称的项目可避开这部分体积和限制。尚未支持场景占位实例和带绑定参数的持久连接。

## 查询类和成员

`ClassDB` 支持类名、继承关系、方法存在性和参数个数、属性访问器、信号描述、整数常量和枚举查询。范围是当前编译链路登记的原生类型、祖先类型和支持的成员。查询结果不会包含编辑器的完整类表。2D 和 3D 使用各自的清单，`can_instantiate` 也受编译器构造能力限制。脚本自定义成员请从脚本或实例查询。

```gdscript
var has_start := ClassDB.class_has_method(&"Timer", &"start")
var argc := ClassDB.class_get_method_argument_count(&"Timer", &"start")
var signal_info := ClassDB.class_get_signal(&"Timer", &"timeout")
```

写明类和成员时可只打包相应元数据。动态名称和列表查询会扩大表的范围。查询到名称不会启用动态构造、任意属性读取或按名字调用宿主函数。调用方法时仍需通过正常的编译与参数检查。

## 帧性能与自定义指标

`Performance.get_monitor()` 支持 `TIME_FPS`、`TIME_PROCESS`、`TIME_PHYSICS_PROCESS`、`OBJECT_NODE_COUNT`、`AUDIO_OUTPUT_LATENCY`。帧与物理耗时按游戏循环的单调时钟计秒，和宿主 GPU 时间分开。音频延迟取决于音频后端，缺少测量值时返回 0。原生分配器、显存等不可用指标在静态检查或读取时报告 `PERFORMANCE_MONITOR`。

```gdscript
var score := 0

func read_score():
    return score

func _ready():
    Performance.add_custom_monitor(&"level/score", read_score)

func _exit_tree():
    Performance.remove_custom_monitor(&"level/score")
```

自定义指标可传回调参数和指标类型。只有 `get_custom_monitor` 会调用对应回调。列举名称和类型、查询是否存在、读取注册表修改时间都不会运行回调。

## 复测

完成引擎编译后可单独运行以下四组。每组都使用原版 Godot 4.8，并检查 2D 与 3D 实包。

```powershell
python -B -X utf8 tests/web_uid.py
python -B -X utf8 tests/web_scene_state.py
python -B -X utf8 tests/web_class_database.py
python -B -X utf8 tests/web_performance.py
```
