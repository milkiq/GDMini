# 2D 导航与二维、三维图寻路

以下功能面向 Godot 4.8 的小游戏。图、网格、跳点搜索和导航代理可分别裁剪。使用 `get_world_2d().navigation_map` 的纯导航项目无需引入物理求解器。

## 根据数据选择寻路方式

| 类 | 适用情况 | 支持的操作 |
| --- | --- | --- |
| `AStar2D` | 城镇、关卡节点、路线网络 | 动态增删点，单向与双向连边，权重，禁用，最近点与最近线段位置，完整及部分路径 |
| `AStar3D` | 三维航点与空中路径 | 同一套图查询，距离和线段投影使用三维坐标，返回 `PackedVector3Array` |
| `AStarGrid2D` | 地牢、塔防和棋盘 | 负坐标网格，区域批量写入、读取，四种斜向策略，四种估价与实际代价算法，等距坐标，跳点搜索 |
| `NavigationRegion2D`、`NavigationPolygon` | 地图分块、开关门、临时通道 | 运行时创建和编辑凸面、移动区域、启停、切换地图、调整导航层和费用 |
| `NavigationLink2D` | 跳台、梯子、传送门 | 连接分离的导航面、单向与双向通行、开关、图层、费用及代理回调 |
| `NavigationServer2D` | 脚本管理地图和区域 | 创建和释放 RID、同步地图、查询路径、最近点、归属、边界与边缘连接 |
| `NavigationAgent2D`、`NavigationObstacle2D` | 跟随路线、局部避障 | 重新寻路、途经点与到达信号、速度计算、圆形障碍与轮廓边缘 |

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

三维导出也可以直接创建 `AStar2D` 与 `AStarGrid2D`，例如在平面寻路后将路径放到场景的 XZ 平面。三维航点图可以使用 `AStar3D`。

## 在运行时创建和更新导航区域

地图可以使用场景树的 `get_world_2d().navigation_map`，也可以用 `map_create()` 创建。每个游戏实例单独保存地图和 `map_changed` 信号。下面的脚本创建一块可通行区域，向世界地图提交它，在退出场景时释放区域。

```gdscript
extends Node2D

var region: RID
var polygon := NavigationPolygon.new()

func _ready():
    var map := get_world_2d().navigation_map
    region = NavigationServer2D.region_create()
    polygon.vertices = PackedVector2Array([
        Vector2(0, 0), Vector2(96, 0), Vector2(96, 48), Vector2(0, 48)
    ])
    polygon.add_polygon(PackedInt32Array([0, 1, 2, 3]))
    NavigationServer2D.region_set_navigation_polygon(region, polygon)
    NavigationServer2D.region_set_map(region, map)
    NavigationServer2D.region_set_owner_id(region, get_instance_id())
    NavigationServer2D.map_force_update(map)
    var path := NavigationServer2D.map_get_path(map, Vector2(5, 5), Vector2(80, 30), true)
    print(path.size())

func _exit_tree():
    NavigationServer2D.free_rid(region)
```

- 新建自定义地图后调用 `map_set_active(map, true)`，再通过 `set_navigation_map(map)` 把区域、代理和障碍放到同一地图。手动创建的 RID 在使用结束后调用 `free_rid()`。节点及默认世界地图的 RID 由运行时管理。
- 地图命令在物理步同步。同步前，查询仍可读到上一次发布的数据。批量编辑完成后，如需立即查询，可调用一次 `map_force_update(map)`。普通逐帧移动可以等待物理步，或监听 `map_changed` 并按地图 RID 过滤。Web 导出使用单线程同步，原版启用后台迭代时可能需要多等几个物理步。
- `NavigationPolygon` 返回的顶点、面索引和轮廓是副本。修改后请写回。区域节点使用的多边形可调用 `polygon.emit_changed()` 通知共享它的节点，也可重新设置 `region_node.navigation_polygon`。直接通过服务器绑定的区域需再次调用 `region_set_navigation_polygon()`。
- 每个面应使用至少三个有效顶点索引并保持凸形。可以用 `clear_polygons()` 保留顶点并重建面。`clear()` 清除顶点和面，轮廓保留到 `clear_outlines()`。`make_polygons_from_outlines()` 支持互不相交的简单轮廓。带孔区域请保存烘焙结果。
- `enabled` 和 `navigation_layers` 控制寻路可用性。最近点和归属查询仍会检查已同步的停用区域。`travel_cost` 影响穿越区域的路程代价，`enter_cost` 影响跨区域搜索。两者必须非负。

## 在分离的区域之间通行

把 `NavigationLink2D` 放在和两个区域相同的导航地图中。局部端点为 `start_position` 和 `end_position`，随节点变换。下面的例子用世界坐标设置一座单向跳台。两个导航面分别在 X 坐标 20 和 60 处结束和开始。

```gdscript
extends Node2D

func _ready():
    var bridge := NavigationLink2D.new()
    add_child(bridge)
    bridge.set_global_start_position(Vector2(22, 5))
    bridge.set_global_end_position(Vector2(58, 15))
    bridge.bidirectional = false
    var map := bridge.get_navigation_map()
    NavigationServer2D.map_force_update(map)
    var route := NavigationServer2D.map_get_path(map, Vector2(5, 5), Vector2(75, 15), true)
    print(route)
```

- 两端各自吸附到最近的可用导航面，距离必须严格小于地图的 `link_connection_radius`。默认值为 4。世界地图采用工程设置 `navigation/2d/default_link_connection_radius`，自建地图可以调用 `map_set_link_connection_radius()`。连接本身不参与最近点查询。
- 默认双向通行。关闭 `bidirectional` 后只能从起点走到终点。`enabled`、`navigation_layers`、`travel_cost` 和 `enter_cost` 会影响路径选择。端点和通行配置可用 `map_force_update()` 提交，移动节点或父级后等下一次物理同步。也可用 `NavigationServer2D.link_create()` 和 `link_set_map()` 创建使用世界坐标的连接，用 `free_rid()` 释放。
- 路径包含两个投影点。入口的 `path_types` 值为 1，出口归目标区域。开启类型元数据后，代理到达入口依次发出 `waypoint_reached` 和 `link_reached`。如果还请求了所有者元数据，且连接属于 `NavigationLink2D` 节点，回调字典会提供按行进方向排列的 `link_entry_position`、`link_exit_position`。这两个世界坐标保留吸附前的位置，游戏脚本可据此执行跳跃或传送。
- 与锁定的 Godot 4.8 一致，查询的 `included_regions` 或 `excluded_regions` 非空时跳过连接。连接功能按 `navigation_link` 裁剪。仅使用服务器创建连接的工程可以裁掉节点、代理和避障模块。

## 跟随导航路径

将 `NavigationAgent2D` 放在移动节点的直接子级。地图同步、路径查询和移动分开执行。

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

## 使用局部避障

给代理设定目标并启用 `avoidance_enabled` 后，在物理步将期望速度写入 `agent.velocity`。通过 `velocity_computed` 接收安全速度，由游戏脚本移动父节点。传送后可以调用 `set_velocity_forced(Vector2.ZERO)` 清除之前的模拟速度。

```gdscript
extends Node2D

@onready var agent: NavigationAgent2D = $NavigationAgent2D

func _ready():
    agent.avoidance_enabled = true
    agent.max_speed = 80.0
    agent.time_horizon_obstacles = 1.0
    agent.velocity_computed.connect(apply_velocity)
    agent.target_position = Vector2(120, 80)

func _physics_process(_delta):
    if NavigationServer2D.map_get_iteration_id(agent.get_navigation_map()) == 0:
        return
    var next := agent.get_next_path_position()
    if not agent.is_navigation_finished():
        agent.velocity = (next - global_position).normalized() * agent.max_speed

func apply_velocity(safe: Vector2):
    global_position += safe * get_physics_process_delta_time()
```

`avoidance_mask` 选择要避让的 `avoidance_layers`，与寻路的导航层独立。代理优先级高于邻居时会忽略该邻居。圆形障碍使用 `radius`，轮廓边缘使用局部坐标 `vertices`。障碍影响安全速度，路线保持原样。需要封闭通道时，应停用区域或修改导航面。

当前实现按单线程顺序处理邻居。密集人群、相交边缘、轮廓拐角、等代价路线和重合区域的归属可能与原版不同。暂不支持动态网格雕刻或任意场景几何的实时烘焙。`bake_navigation_polygon()` 仅能使用导出时验证的静态源快照。

## 导航源几何数据

`NavigationMeshSourceGeometryData2D` 可以在脚本中创建，或从项目中的共享、无脚本 `.tres` 和内嵌资源加载。它收集可通行轮廓、阻挡轮廓及带 `carve` 标记的投影障碍。单独使用时只引入 `navigation_geometry`，无需寻路服务器。

```gdscript
var data := NavigationMeshSourceGeometryData2D.new()
data.add_traversable_outline(PackedVector2Array([
    Vector2(0, 0), Vector2(64, 0), Vector2(64, 48), Vector2(0, 48)
]))
data.add_projected_obstruction(PackedVector2Array([
    Vector2(4, 6), Vector2(12, 6), Vector2(8, 14)
]), true)
var area := data.get_bounds()
```

- `has_data()` 只检查是否存在可通行轮廓条目。`get_bounds()` 包含三类数据的所有顶点，修改数据后重新计算。只有障碍时仍可能得到非空包围盒。
- `add_traversable_outline()` 和 `add_obstruction_outline()` 至少需要两个点。属性和获取方法返回独立快照。投影障碍字典包含 `version = 1`、按 x、y 交替排列的 `PackedFloat32Array` 和 `carve` 布尔值。
- Godot 4.8 的两个 `append_*_outlines()` 方法按目标索引读取输入。例如已有 `[a]` 时，追加 `[b, c]` 得到 `[a, c, []]`。要保留全部轮廓，可逐条添加，或用 `merge(other)` 合并另一份数据的三类条目。
- 数据变更不会直接更新导航地图或路径。动态网格雕刻和任意运行时源几何烘焙仍不支持。已有的静态烘焙快照约束保持不变。

## 验证

```sh
npm run build
node --test tests/astar.test.mjs tests/pathfinding.test.mjs tests/navigation_agent.test.mjs tests/navigation_link.test.mjs
python -B -X utf8 tests/astar.py
python -B -X utf8 tests/astar3d.py
python -B -X utf8 tests/navigation_agent.py
python -B -X utf8 tests/navigation_dynamic.py
python -B -X utf8 tests/navigation_link.py
node --test tests/navigation_geometry.test.mjs
python -B -X utf8 tests/navigation_geometry.py
```

原生回放覆盖 1,024 条二维有向图路径、512 条三维路径、1,024 条跳点路径、双区域导航和两个并行游戏实例中的动态地图、路径更新及安全速度。还可用 `python -B -X utf8 tests/pathfinding_export.py .work/routes-check` 在新的输出目录执行已有的 960 条普通网格路径回归。
