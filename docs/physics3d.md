# 3D 角色、触发区域与空间查询

使用 `--renderer webgl3d` 或编辑器里的 GDMini 3D。场景、脚本构造器和空间查询会自动启用纯 JavaScript 碰撞检测。构建报告的 `features` 出现 `physics3d`，`physics` 为 `spatial`。没有使用这些功能的固定游戏会裁掉物理模块。命令行的 `--physics` 参数仍用于 2D。

## 常用写法

在 `CharacterBody3D` 和 `StaticBody3D` 地面下各放一个带形状的 `CollisionShape3D`。角色脚本可以这样移动和检测脚下地面。

```gdscript
extends CharacterBody3D

func _physics_process(delta):
    velocity += get_gravity() * delta
    velocity.x = 2.0
    move_and_slide()
    var query := PhysicsRayQueryParameters3D.create(
        global_position, global_position + Vector3.DOWN * 3.0, 1, [get_rid()])
    var hit := get_world_3d().direct_space_state.intersect_ray(query)
    if not hit.is_empty():
        print(hit.collider.name, hit.position, hit.normal)
```

区域检测使用 `Area3D.body_entered`、`body_exited`、`area_entered`、`area_exited` 及对应的 `*_shape_*` 信号。重叠列表按物理帧更新。需要立即重新投射时，可用 `force_raycast_update()` 或 `force_shapecast_update()`。查询会排除指定 RID，投射节点默认排除碰撞父节点。碰撞层编号从 1 到 32。

## 覆盖

| 领域 | 已实现的常用接口 |
| --- | --- |
| 碰撞体 | `StaticBody3D`、`AnimatableBody3D`、`CharacterBody3D`、`Area3D`、`CollisionShape3D`、`Marker3D`，多形状、禁用、形状所有者、碰撞层、掩码和例外 |
| 形状 | `BoxShape3D`、`SphereShape3D`、`CapsuleShape3D`、`CylinderShape3D`、`ConvexPolygonShape3D`、`WorldBoundaryShape3D` 和静态 `ConcavePolygonShape3D` |
| 运动 | `move_and_collide`、`test_move`、`move_and_slide`、`apply_floor_snap`、地面、墙和天花板分类，滑动碰撞结果、实际速度、平台速度、轴锁、工程重力与区域重力覆盖 |
| 检测 | `RayCast3D`、`ShapeCast3D`、`PhysicsDirectSpaceState3D` 的射线、点、形状、接触点、静止接触和运动查询，含相应的查询参数与 4.8 的 `*_into` 结果对象 |
| 服务 | `PhysicsServer3D.space_get_direct_state` 与 `body_test_motion`。RID 仅用于同一游戏实例内的比较、排除和结果关联 |

## 网格关卡

`GridMap` 的每个 `MeshLibrary` 条目可以配置多组 `Shape3D` 和局部 `Transform3D`。碰撞随单元的朝向、尺寸、居中选项、`cell_scale` 和整张地图的变换更新，支持运行时修改库、放置和删除单元。角色、射线、形状查询和触发区会将地图当作静态碰撞体，使用地图配置的碰撞层和掩码。仅有显示网格的关卡不会因此引入整个物理模块。

查询返回的 `collider` 是地图节点。每个八叉区块有独立的 RID，形状索引在区块内编号。用命中 RID 作为排除项会跳过整个区块，其他区块仍可命中。修改区块尺寸、缩放和单元布局后，RID 或形状编号可能变化，请重新查询。可以用 `local_to_map(to_local(hit.position - hit.normal * 0.001))` 估计规则方块命中的单元。伸出单元边界的形状须另行判断。未支持通过区块 RID 驱动地图自身的 `PhysicsServer3D.body_test_motion`。

## 静态三角网格

可在 `StaticBody3D` 上使用 `ConcavePolygonShape3D`，也可以直接开启 [CSG 根节点](spatial-levels.md)的 `use_collision`。形状的 `get_faces()` 和 `set_faces()` 使用每三个顶点一面的 `PackedVector3Array`。射线可取得网格内的面编号。默认单面碰撞，从封闭物体内部向外发射的射线不会命中背面。双面检测需要同时允许形状的 `backface_collision` 和射线的 `hit_back_faces`。

三角网格用于静态表面，不提供实心体积检测。运动与扫掠使用凸形状作为查询方。凹网格之间的接触和移动凹网格的扫掠会报错。重新烘焙会改变面编号，切勿跨重建缓存命中面。CSG 的 `collision_priority` 可读写，当前求解器未实现按优先级分摊穿透修正。

## 精度和范围

- 复用 `intersect_ray_into` 或 `get_rest_info_into` 结果时，先检查布尔返回值。未命中时这两个缓冲区仍保留上一次的接触数据。相交列表的计数会重置，运动查询的两个比例返回 1。
- 盒、球、胶囊等使用解析几何和分离轴。凸点集和部分圆柱配对使用凸体距离与穿透计算。角色按运动方向作连续扫掠，返回首次接触附近的安全比例。与原生离散搜索相比，位置、穿透深度、接触点、滑动次数、边界相切判定和安全比例会有差异。
- 以常规正比例缩放、移动平台和少量碰撞体为主。球按最大缩放轴处理，胶囊和圆柱用横向最大半径。剪切、非均匀缩放、复杂斜面接缝和旋转平台上的运动需要单独验证。每次查询会遍历相关碰撞体，不适合大型刚体世界。
- 工程的默认重力、方向和阻尼被读取。显式选择 Jolt Physics 时，初始重力和运动学目标送入区域检测的时机随该设置调整。游戏包使用同一套 JS 求解器。物理材质作为数据保留，不模拟动态刚体的摩擦与反弹。
- 当前未覆盖 `RigidBody3D`、关节、地形碰撞、每个子视口独立的世界、通用 `PhysicsServer3D` 低级接口和完整的原生回调顺序。鼠标和触控选取可从相机投射射线并显式查询。工程内共享形状可复用，修改单个实例前可先 `duplicate()`。

## 验证

按[源码构建](build.md)准备工具，运行 `npm run build`、`node --test tests/physics3d.test.mjs` 和 `python -B -X utf8 tests/physics3d.py`。后者用[独立场景](../tests/physics3d)在官方 Godot 4.8 默认和显式 Jolt 配置下分别运行，再逐项比较导出模块的运动、重叠、信号和直接空间查询，另检查空场景微信包的模块裁剪。以上检查不代表小游戏真机性能。

`python -B -X utf8 tests/physics_grid.py` 对照网格关卡的盒和球、遮罩、单元旋转、形状偏移、缩放、角色试移动、按区块排除及运行时单元增删。
