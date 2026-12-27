# 2D 导航与二维、三维图寻路

以下功能面向 Godot 4.8 的小游戏。图、网格、跳点搜索和导航代理可分别裁剪。使用 `get_world_2d().navigation_map` 的纯导航项目无需引入物理求解器。

## 根据数据选择寻路方式

| 类 | 适用情况 | 支持的操作 |
| --- | --- | --- |
| `AStar2D` | 城镇、关卡节点、路线网络 | 动态增删点，单向与双向连边，权重，禁用，最近点与最近线段位置，完整及部分路径 |
| `AStar3D` | 三维航点与空中路径 | 同一套图查询，距离和线段投影使用三维坐标，返回 `PackedVector3Array` |
| `AStarGrid2D` | 地牢、塔防和棋盘 | 负坐标网格，区域批量写入、读取，四种斜向策略，四种估价与实际代价算法，等距坐标，跳点搜索 |
| `NavigationAgent2D` | 烘焙导航多边形 | 自动请求路径，偏离后重算，途经点、目标和完成信号，返回路径、元数据与当前索引 |

`AStar2D` 的点编号非负，导出后请限制在 JS 安全整数范围。向已有编号再次 `add_point` 会更新位置和权重，保留连接及禁用标记。每条边的代价使用两点距离乘以到达点的权重。权重小于 1 时，默认启发式可能高估剩余代价。路径的 ID 和坐标分别为 `PackedInt64Array` 与 `PackedVector2Array`。移除点或连接后，枚举顺序可能改变。

```gdscript
var grid := AStarGrid2D.new()
grid.region = Rect2i(-4, -3, 11, 9)
grid.cell_size = Vector2(16, 16)
grid.diagonal_mode = AStarGrid2D.DIAGONAL_MODE_ONLY_IF_NO_OBSTACLES
grid.update()
grid.fill_solid_region(Rect2i(0, -2, 1, 4), true)
var route := grid.get_id_path(Vector2i(-2, 0), Vector2i(2, 0), true)
```

网格的区域、单元尺寸、形状或偏移改变后，需要 `update()`。有待处理更改时，更新将清除原有障碍和权重。单独修改障碍或权重后即可查询。旧式 `size` 修改保留区域原点。`get_point_data_in_region` 按行返回裁剪到网格范围内的点字典，包含 `id`、`position`、`solid` 和 `weight_scale`。

启用 `jumping_enabled` 后，路径只包含跳点与端点。与 Godot 4.8 相同，跳点搜索忽略权重。需要逐格动画或地形消耗时保留普通网格搜索。当前不支持 GDScript 子类覆盖寻路代价或邻点过滤虚方法。

三维导出也可以直接创建 `AStar2D` 与 `AStarGrid2D`，例如在平面寻路后将路径放到场景的 XZ 平面。三维中支持显式图节点，暂不具备三维导航网格烘焙或 `NavigationAgent3D`。

## 跟随导航路径

在已保存 `NavigationPolygon` 的 `NavigationRegion2D` 场景中，可将 `NavigationAgent2D` 作为移动节点的直接子节点。地图同步、路径查询和移动分开执行。

```gdscript
extends Node2D

@onready var agent: NavigationAgent2D = $NavigationAgent2D

func _ready():
    agent.path_desired_distance = 2.0
    agent.target_desired_distance = 2.0
    agent.target_position = Vector2(120, 80)

func _physics_process(delta):
    var map := agent.get_navigation_map()
    if NavigationServer2D.map_get_iteration_id(map) == 0:
        return
    var next := agent.get_next_path_position()
    if not agent.is_navigation_finished():
        global_position = global_position.move_toward(next, 80.0 * delta)
```

- 目标和返回的途经点均使用全局坐标。代理从父节点位置计算路径，游戏脚本负责移动。偏离当前路径段超过 `path_max_distance`、导航层改变或地图再次同步时会重新寻路。
- `path_changed` 在收到新结果时发出。`waypoint_reached` 提供位置和按标志选择的区域类型、RID 与所属节点。可达目标到达时依次发出 `target_reached` 和 `navigation_finished`。若走到一条部分路径的末端，可能只有完成信号。请同时检查 `is_target_reached()` 或 `is_target_reachable()`。
- 需要手动查询时可复用 `NavigationPathQueryParameters2D` 与 `NavigationPathQueryResult2D`，调用 `NavigationServer2D.query_path`。可按导航层、包含和排除的区域 RID 过滤，设置收缩漏斗、边中心或原始入口路径，限制搜索距离与多边形数量，简化并截短返回路径。查询回调同步执行。4.8 的结果 `reset()` 清空数组，保留上次长度直至下一次查询。
- 只支持各场景树默认地图和静态烘焙数据，部分场景可以使用已验证的离线重烘焙快照。无动态避障、导航链接、自定义地图或非默认区域费用。速度、半径和速度上限可作为代理配置读写，启用避障会报错。原生地图线程调度、浮点临界点、相同代价的路径和多个重合区域的归属可能有差异。

## 验证

```sh
npm run build
node --test tests/astar.test.mjs tests/pathfinding.test.mjs tests/navigation_agent.test.mjs
python -B -X utf8 tests/astar.py
python -B -X utf8 tests/astar3d.py
python -B -X utf8 tests/navigation_agent.py
```

原生回放覆盖 1,024 条二维有向图路径、512 条三维路径、1,024 条跳点路径和双区域导航。还可用 `python -B -X utf8 tests/pathfinding_export.py .work/routes-check` 在新的输出目录执行已有的 960 条普通网格路径回归。
