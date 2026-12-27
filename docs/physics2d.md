# 2D 空间查询和运动学

2D 项目沿用现有的 Planck 广相检测和运动控制器。选用 Rapier 时复用该项目的 Rapier 空间。此扩展没有增加运行时依赖。导出器按脚本调用和场景节点选择模块，只有角色运动的小游戏可以移除直接空间查询和凸体扫掠代码。

## 从脚本查询

```gdscript
extends CharacterBody2D

func _physics_process(_delta):
    var space := get_world_2d().direct_space_state
    var query := PhysicsRayQueryParameters2D.create(
        global_position, global_position + Vector2(120, 0), 1, [get_rid()])
    query.collide_with_areas = true
    var hit := space.intersect_ray(query)
    if not hit.is_empty():
        print(hit.position, hit.normal)
```

- `CanvasItem.get_world_2d()`、`Viewport.find_world_2d()` 和 `Viewport.world_2d` 返回当前场景树的世界。支持 `space`、`canvas` 和 `direct_space_state`。
- `PhysicsRayQueryParameters2D`、`PhysicsPointQueryParameters2D` 和 `PhysicsShapeQueryParameters2D` 支持碰撞掩码、体与区域开关、排除 RID。点查询按 `canvas_instance_id` 选择画布。
- `intersect_ray` 返回最近的命中。起点在形状内部时默认跳过该形状，打开 `hit_from_inside` 后返回起点和零法线。`intersect_point`、`intersect_shape` 逐形状返回结果，支持数量上限。
- `cast_motion` 忽略起始时已重叠的形状，返回安全和不安全比例组成的 `PackedFloat32Array`。先计算连续命中时间，再按 GodotPhysics2D 的八轮自适应二分区间输出。`collide_shape` 返回成对的接触点，`get_rest_info` 返回最深接触的位置、法线、碰撞体 ID、RID、形状编号和速度。
- 上述六个查询也支持 4.8 的 `*_into` 与相应结果对象。复用单次射线和静止接触缓冲区时应先检查布尔返回值。原生引擎在未命中时保留上一次的值。
- `RayCast2D` 和 `ShapeCast2D` 支持场景导入、脚本构造、自动更新、强制更新、父对象排除、例外集合和逐位掩码。目标点使用节点局部坐标，结果使用全局坐标。

## 形状与运动

支持矩形、圆、胶囊、线段、凸多边形、独立线段对 `ConcavePolygonShape2D`，以及 `CollisionPolygon2D` 的实体与闭合线段模式。支持 `Shape2D.collide` 及带运动或接触点的变体。`ConvexPolygonShape2D.points` 需要有序凸轮廓，散点可使用 `set_point_cloud`。圆和胶囊要求等比正交变换。线段无内部面积，点查询不会命中线段。

`WorldBoundaryShape2D` 表示无限半平面，适合用作关卡边界或无限地面。默认法线为 `Vector2.UP`，`distance` 是沿法线方向的有符号距离。例如把它放在 `y = 400` 的静态体上，距离设为 20，地面就位于 `y = 380`。位置低于地面的点处在内部，刚好在线上的点处在边界。支持射线、形状碰撞、角色移动和区域重叠。建议使用单位法线和静态碰撞体。两条无限边界之间不产生接触，不为边界计算刚体质量或转动惯量。

`SeparationRayShape2D` 从子节点原点沿局部 Y 轴检测，适合作为角色脚底探针。默认长度为 20。它会参与初始穿透恢复和贴地检测。默认情况下，普通试移动不依靠这条射线截停角色。开启 `slide_on_slope` 后会沿斜面法线恢复，并参与移动扫掠。需要显式检测时可将 `PhysicsTestMotionParameters2D.collide_separation_ray` 设为真。分离射线没有可供点选的内部，直接射线查询也不会命中另一条分离射线。大跨度横向跨坡、锐角接缝和旋转中的探针需要按关卡验证。

`CollisionObject2D` 可用 `shape_find_owner`、`shape_owner_get_owner` 把查询结果映射到碰撞子节点，也可以动态创建、编辑和移除形状所有者。禁用的形状仍占用索引。替换子节点资源和改变形状尺寸会使查询缓存失效。RID 仅用于本次运行中的比较、排除和资源查询，不应持久化。

`test_move` 可以从任意可逆的全局 `Transform2D` 试探，不会改变角色或子节点位置。可复用 `KinematicCollision2D.new()` 读取结果。`move_and_collide` 与 `move_and_slide` 仍应在物理阶段调用。支持双向的运动碰撞例外和接触体 ID、RID。角色重力从项目设置和重叠的 `Area2D` 计算，包含优先级、组合或替换、点重力及单位距离衰减。GodotPhysics2D 的运动学重力来自上一次活动的物理步，角色进入场景后的首帧可能为零。

## 范围和验证

- 同一场景树的嵌套视口共享物理世界，没有独立自定义空间。另见[刚体与移动平台](rigid2d.md)和[单向平台、形状所有者与区域信号](platforms2d.md)。
- 接触顺序、等深接触的法线、浮点临界点和多边形共享边可能因后端而异。运动控制器的安全距离仍由选定的物理后端计算。密集多边形和大面积移动查询会增加计算量。
- 在静止区域旁运行时替换静态形状，原版物理服务器可能等到区域再次移动才报告重叠。导出的区域会在下一次物理查询时重新计算。需要在同一步确认结果时可使用直接空间查询。
- 瓦片 RID 按物理层和象限分组。可通过 `TileMapLayer.get_coords_for_body_rid()` 查询象限坐标。瓦片形状的编号来自导出的碰撞数据，不能当作 Godot 物理象限中的原始形状编号。
- `npm run build` 后运行 `node --test tests/physics.test.mjs tests/physics_queries.test.mjs`。测试包含 400 组旋转凸体和曲面形状的重叠与连续命中交叉验证。
- `python -B -X utf8 tests/physics_queries.py` 使用固定版本的 Godot 4.8 运行独立小场景，逐项比较同一项目导出后的 Planck 与 Rapier 结果，并检查微信小游戏的未用模块裁剪。
- `python -B -X utf8 tests/platforms2d.py` 额外对照无限边界的远距离命中、内部和切线判定、接触点与角色运动，以及分离射线的斜坡、贴地和穿透恢复。
