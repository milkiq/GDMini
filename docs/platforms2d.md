# 单向平台、形状所有者与区域信号

## 单向碰撞

在 `StaticBody2D` 或 `AnimatableBody2D` 下面的 `CollisionShape2D` 和 `CollisionPolygon2D` 上启用 `one_way_collision`，可制作向上跳穿、向下落脚的平台。方向是形状局部空间里的运动方向，默认 `Vector2.DOWN`，写入时归一化。改变平台或子形状的旋转会一同改变方向。方向必须非零，`one_way_collision_margin` 默认 1，不能为负。

```gdscript
@onready var surface: CollisionShape2D = $Platform/Surface

func _ready():
    surface.one_way_collision = true
    surface.one_way_collision_direction = Vector2.DOWN
    surface.one_way_collision_margin = 1.5
```

- 角色的 `test_move`、`move_and_collide` 与 `move_and_slide` 会在重叠恢复和连续运动时检查法线与方向。沿背面离开时可以穿透。刚体的接触解算也会过滤单向表面。区域监测和空间射线仍然能检测到两侧。
- `collision_priority` 必须大于零，默认 1。角色挤入不同优先级的多个障碍物时，较大的权重对应更大的脱离量。同一障碍单独出现时，改变权重不会改变预期脱离量。支持 `PhysicsServer2D.body_get_collision_priority` 和 `body_set_collision_priority`。
- 高速接近很薄的边界、接触角点或平台突然旋转时，接触点与安全距离可能随物理后端变化。连续方向探测采用 GodotPhysics2D 默认的 `contact_max_allowed_penetration` 值 0.3。没有复刻自定义解算器参数或刚体离散接触的每一步。

## 暂停与禁用

节点自身或继承得到的 `process_mode` 为 `Node.PROCESS_MODE_DISABLED` 时，`CollisionObject2D.disable_mode` 决定碰撞体是否继续参与物理世界。默认的 `DISABLE_MODE_REMOVE` 让对象退出空间，区域同时清空已有重叠。`DISABLE_MODE_MAKE_STATIC` 保留碰撞并将角色或刚体作为静态物体，区域继续监测。`DISABLE_MODE_KEEP_ACTIVE` 让物理模拟继续运行。场景树暂停有独立的调度逻辑。原版从静态模式恢复刚体时会清除先前的速度。

## 空心轮廓和独立线段

`CollisionPolygon2D.BUILD_SOLIDS` 生成填充区域。导出时保留原版分解结果，运行期支持替换简单的凹多边形。`BUILD_SEGMENTS` 将最后一个顶点连回第一个顶点，整个轮廓只占一个形状编号。需要开口围栏或互相独立的边时使用 `ConcavePolygonShape2D.segments`，每两个不同点形成一条线段。

```gdscript
var edges := ConcavePolygonShape2D.new()
edges.segments = PackedVector2Array([
    Vector2(-20, 0), Vector2(-4, 0),
    Vector2(4, 0), Vector2(20, 0)
])
var owner := wall.create_shape_owner(wall)
wall.shape_owner_add_shape(owner, edges)
```

建议将线段链用于关卡边界、静态地形和动画平台。它们没有填充面积，点查询不会命中内部。零面积线段不能提供稳定的动态刚体惯量。空间查询和区域事件会合并同一条链上多个边的形状编号。

## 动态形状所有者

`CollisionObject2D` 可以创建、查询、清空和移除形状所有者。所有者可关联节点、其他对象或 `null`。多个所有者交错加入形状时，全局索引按加入顺序排列。移除形状会压缩索引。碰撞记录返回的索引可以交给 `shape_find_owner`，再用 `shape_owner_get_owner` 找到对象。

```gdscript
var owner := platform.create_shape_owner(platform)
var box := RectangleShape2D.new()
box.size = Vector2(48, 8)
platform.shape_owner_set_transform(owner, Transform2D(0, Vector2(0, 6)))
platform.shape_owner_add_shape(owner, box)
platform.shape_owner_set_one_way_collision(owner, true)
platform.shape_owner_set_one_way_collision_margin(owner, 2.0)
```

新加入的形状继承所有者的变换和禁用标志。原版的单向设置作用于调用时已有的形状，因此要在加入形状后设置。通过所有者接口修改变换或禁用标志不会回写原碰撞子节点的检查器属性。物理回调中移除形状会立即影响查询。重新启用和新增的形状在运动测试刷新几何数据或回调队列排空后进入宽相检测。建议集中通过同一套接口管理同一个所有者，避免混合编辑子节点与手工重建的形状列表。

## Area2D 逐形状信号

支持 `body_shape_entered`、`body_shape_exited`、`area_shape_entered`、`area_shape_exited`。回调参数依次是对方 RID、对象、对方形状编号和本地形状编号。某个形状退出时，只要同一对象还有其他形状持续重叠，对象级的退出信号就不会触发。监测按物理步采样，极快的对象可能在两次采样间穿过区域。瓦片索引仍取导出的物理数据。多个独立对象同时进入时，游戏逻辑不应依赖物理后端的遍历顺序。

## 验证

构建后运行 `node --test tests/platforms2d.test.mjs` 与 `python -B -X utf8 tests/platforms2d.py`。回放覆盖向上跳穿和落脚、旋转方向、线段链与开口、动态所有者、墙角恢复、两个局部形状分别进入和退出、关闭监测、节点离树、继承禁用及恢复物理处理。额外检查普通角色的微信包中已移除未使用的方法。
