# 三维导航

`webgl3d` 可用同一套已烘焙的导航网格在浏览器和小游戏里寻路。适合地面、斜坡、有上下层的桥梁和按格子改动的关卡。导航可以独立于三维物理使用。

## 准备地图

- 在 Godot 4.8 中把导航烘焙到 `NavigationRegion3D.navigation_mesh`，随场景保存或引用工程内的共享资源。区域支持变换、启停、导航层、边缘连接、进入代价和行进代价。
- 用 `GridMap` 时，给 `MeshLibrary` 的对应条目配置 `navigation_mesh`、`navigation_mesh_transform` 和 `navigation_layers`，再打开 `GridMap.bake_navigation`。每个带网格的单元拥有一个区域 RID，区域的所有者是这张 `GridMap`。单元旋转、缩放、居中、条目导航偏移和整张地图的变换都会参与计算。条目的视觉网格偏移单独处理。
- 可以用 `NavigationMesh.set_vertices()` 和 `add_polygon()` 构造凸面，也可以从有索引的三角网格调用 `create_from_mesh()`。修改顶点或多边形后，重新给区域或库条目赋值让地图更新。只改变烘焙参数不会自动生成新几何。

## 查询时机

在物理帧的节点回调结束后，同步激活的地图并发出 `NavigationServer3D.map_changed`。进树后首次同步前，地图的迭代编号为零。修改单元或区域后可等下一次同步。确实需要立即读回时使用 `map_force_update(map)`。地图和区域会保留异步迭代设置，Web 运行时在主线程完成同步。

```gdscript
extends Node3D

func route_to(destination: Vector3, layers := 1) -> PackedVector3Array:
    var map := get_world_3d().navigation_map
    if NavigationServer3D.map_get_iteration_id(map) == 0:
        return PackedVector3Array()
    return NavigationServer3D.map_get_path(map, global_position, destination, true, layers)
```

起终点使用世界坐标。查询按高度投影到可用面，保留斜坡的过边点。没有匹配导航层时返回空路径。目标在不连通的楼层时可返回局部路径，角色移动前应检查末点是否足够接近目标。相邻区域可通过共边连接，也可以在启用边缘连接时跨越容差内的窄缝。只在角点相接的边界也有可能连通。

- `NavigationServer3D` 支持创建、启停和释放地图，维护区域 RID，查询区域归属、边界、边缘通道、最近点、法线、线段最近点和随机点。手动创建的地图默认未激活。
- `query_path()` 支持 `NavigationPathQueryParameters3D` 和 `NavigationPathQueryResult3D`，可指定包含或排除的区域、搜索和返回距离限制、漏斗优化、边中点、原始入口点及路径简化。按 `metadata_flags` 返回每个点的区域类型、RID 和所有者 ID。等代价岔路的选择、随机采样序列和原版可能不同。

## 跨岛连接

用 `NavigationLink3D` 为跳台、梯子或传送门连接两片分离的网格。`start_position` 和 `end_position` 是节点局部坐标。也可以用 `set_global_start_position()` 和 `set_global_end_position()` 直接指定世界坐标。同步时每个端点都会投影到最近的已启用导航面。两端距导航面均需严格小于地图的 `link_connection_radius`，默认值为 1。连接本身不参与最近点投影。

默认可双向通行。关闭 `bidirectional` 后只能从起点走向终点。`enabled`、`navigation_layers`、`enter_cost` 和 `travel_cost` 会影响路线选择。通过 `NavigationServer3D.link_create()` 和 `link_set_map()` 建立的连接使用世界坐标，用 `free_rid()` 释放。改动端点或开关后可以调用 `map_force_update()`，节点或父级变换的改动等下一次物理同步生效。与本项目锁定的 Godot 4.8 一致，显式指定非空 `included_regions` 或 `excluded_regions` 时，查询会跳过连接。

路径包含两端在网格上的投影，只有入口标为连接类型 1。启用类型元数据时，代理到达入口先发 `waypoint_reached`，再发 `link_reached`。如果也请求了所有者元数据，且连接属于 `NavigationLink3D`，信号字典还会给出按行进方向排列的 `link_entry_position` 和 `link_exit_position`。这两个位置保留原始世界坐标，适合启动跳跃、攀爬或传送。跨越动作由游戏脚本执行。

## 让角色沿路径移动

把 `NavigationAgent3D` 挂到需要移动的 `Node3D` 下。地图完成第一次同步后设置 `target_position`，再在物理帧里查询路点并移动父节点。下面的脚本适用于不需要碰撞响应的角色。

```gdscript
extends Node3D

@onready var agent: NavigationAgent3D = $NavigationAgent3D
var destination := Vector3(6, 0, 3)
var started := false

func _physics_process(delta: float):
    if not started:
        if NavigationServer3D.map_get_iteration_id(agent.get_navigation_map()) == 0:
            return
        agent.target_position = destination
        started = true
    if agent.is_navigation_finished():
        return
    var waypoint := agent.get_next_path_position()
    global_position = global_position.move_toward(waypoint, 3.0 * delta)
```

重复设置同一目标也会清空当前路径并要求重算。改变导航层、改绑地图、地图迭代变化，或角色偏离当前路径段达到 `path_max_distance` 时也会重算。路径查询复用 `NavigationPathQueryParameters3D` 的后处理、简化和距离限制。读取 `get_next_path_position()`、`get_final_position()`、`is_target_reachable()` 或 `is_navigation_finished()` 会推进导航。只读当前路径、结果、长度或索引不会推进。

- `path_changed` 在新路径发布后发出。靠近一个或多个路点时按顺序发出 `waypoint_reached`。字典总有 `position`，并按 `path_metadata_flags` 提供 `type`、`rid`、`owner`。路点和当前路径保留原始网格坐标。返回的下一路点和终点会从 Y 分量减去 `path_height_offset`。
- 到达路点和目标分别要求距离严格小于 `path_desired_distance`、`target_desired_distance`。可达的最后一个路点可能先于目标触发。进入目标范围时依次发出 `target_reached` 和 `navigation_finished`。走到不可达目标的局部路径末端只发完成信号。路径为空时下一路点返回父节点位置。
- `set_navigation_map()` 可改绑自建地图。服务器在同步时发布代理 RID 归属。支持 `map_get_agents()`、`agent_get_map()` 和 `agent_is_map_changed()`。查询变化标志会消费这次地图版本变化。

## 地面代理避障

启用 `avoidance_enabled` 后，给有目标的代理提交 `velocity`，在 `velocity_computed` 回调里用安全速度自行移动角色。可用 `set_velocity_forced()` 处理传送等需要重置速度的情况。求解在 XZ 平面进行，按地图、Y 高度区间、避障层与遮罩、优先级、邻居数和距离过滤，并使用半径、预测时长和最大速度。默认 `keep_y_velocity` 保留提交的竖直速度，不受平面速度上限限制。可通过 `NavigationServer3D.agent_get_velocity()` 与 `agent_get_position()` 读取平面求解结果与代理位置。

Web 运行时按单线程顺序更新代理，再派发回调。原版多线程避障的更新次序可能不同。对照项目将 `navigation/avoidance/thread_model/avoidance_use_multiple_threads` 关闭以获得可复测结果。密集重叠、不可同时满足的约束和邻居等距时，具体绕行方向与原版可能有差异。

## 支持边界

导航面需要有效索引、有限坐标和非退化的凸多边形。无效的资源会给出包含资源路径和多边形序号的诊断。地图同步时也会检查相对地图上方向竖直的面、同一栅格内坍缩的边和重复占用的边。遇到栅格冲突时检查重叠单元和地图的 `cell_size`、`cell_height`。

当前不包含运行时 Recast 烘焙、`NavigationObstacle3D`、导航调试绘制和全三维体积避障。底层 `agent_*` 接口只支持上文列出的四个查询，代理通过节点创建和修改。导出器会拒绝能静态识别的不支持配置和调用。在运行时动态开启 `use_3d_avoidance` 会给出错误。单独使用导航网格资源时可以裁掉寻路服务，普通视觉场景可以同时裁掉两者。`navigation_link3d`、`navigation_agent3d` 按连接和代理分别引入，使用避障接口时另加入 `navigation_avoidance3d`。这些功能均可独立于物理系统工作。

运行 `python tests/spatial_navigation.py` 可用本机 Godot 4.8 对照小型分层地图的查询与改格结果。运行 `python -B -X utf8 tests/spatial_navigation_agent.py` 比较代理路径与回调、两名代理的速度、跨岛通行与路线代价，以及三个场景的导出模块裁剪。短单测入口为 `node --test tests/spatial_navigation_agent.test.mjs`。
