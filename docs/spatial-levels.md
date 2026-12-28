# 三维关卡与网格库

`webgl3d` 可读取 `GridMap` 与 `MeshLibrary`，也可在导出时将静态 CSG 运算交给 Godot 4.8。浏览器和小游戏使用同一套 WebGL 2 网格、材质和灯光管线。原版工程的关卡节点会保留在场景树内。

## GridMap

- 可读取场景中的格子、独立或内嵌的网格库、每项的名称、分类、网格、局部偏移、投影设置、预览与支持的碰撞形状。可在脚本中创建库和地图，修改、移除或清空单元及库条目。
- `map_to_local()` 使用格子大小和各轴的居中开关。`local_to_map()` 按格子大小向下取整，负坐标也遵循这条规则。世界坐标先经过 `to_local()` 才能用于查格。`cell_scale` 会缩放条目及其局部偏移，不改变格间距。
- 保留原版 24 种正交旋转编号。支持空格的 `INVALID_CELL_ITEM`、按条目查询格子、按八分区查询格子、八分区范围查询和 `get_meshes()`。4.8 的 `get_used_cells_in_octant()` 和按条目筛选的版本实际接收该区内的格子坐标。
- 绘制按条目合并 `MultiMesh`。修改单个格子只更新涉及的条目批次。移动整张地图会更新模型矩阵，现有实例数据可复用。读取已有的烘焙网格后，改格会切回动态实例绘制。
- 碰撞与可用形状详见 [三维物理](physics3d.md)。开启 `bake_navigation` 后，有预烘焙 `NavigationMesh` 的条目会逐格生成[三维导航区域](spatial-navigation.md)。视觉地图可单独使用，无需碰撞或寻路代码。暂不绘制编辑器调试八分区。

`GridMap` 以原版场景的 16 位有符号坐标和 16 位条目编号存储单元。超大地图应拆分为多个关卡或分区。把原点移动到玩家附近不会自动卸载远处的格子。

## 曲线与跟随

`Curve3D` 能读取场景内嵌和项目共享的曲线资源。支持脚本新建和复制曲线、增删控制点、修改入射与出射手柄、编辑倾斜角，以及切换闭合与上方向缓存。支持参数采样、按距离线性或三次采样、最近点与最近偏移查询，以及按角度或长度细分。烘焙结果在修改后失效，下一次查询时重新计算。

`PathFollow3D` 应是 `Path3D` 的直接子节点。支持 `progress`、`progress_ratio`、水平与竖直偏移、循环、模型正面、倾斜及全部五种旋转模式。改变路径或编辑曲线后，树内路径发出 `curve_changed` 并刷新跟随节点。偏移在路径的局部框架内计算，保留跟随节点原有的缩放。沿线翻转或垂直弯道可启用 `up_vector_enabled`。闭合且首尾切线连续时，烘焙会沿弧长分配首尾的扭转差。

调试颜色可读写，导出包不绘制编辑器路径辅助线。显式细分的 `max_stages` 支持 0 到 20，建议从默认的 5 开始，避免小游戏中产生过多临时点。

## CSG 建模与碰撞

支持脚本新建和编辑 `CSGCombiner3D`、`CSGBox3D`、`CSGSphere3D`、`CSGCylinder3D`（含圆锥）、`CSGTorus3D`、`CSGMesh3D` 和 `CSGPolygon3D`。形状的直接 CSG 子节点按树中顺序参与并集、交集或差集。子组先在自己的局部坐标系内计算，再按其变换参与父组运算。隐藏操作数会将它从计算中移除。移动、旋转、缩放整组根节点可复用原有网格。

场景里的形状由导出器按白名单重建原生节点，在 Godot 4.8 中预烘焙。新建后未修改任何参数的形状也会生成几何。运行时第一次修改前会沿用该结果，保留原有材质、法线、UV 和切线。构建报告中 `csg3d` 表示包含 CSG 节点，`csg_runtime` 表示包含几何重建，`csg_collision` 表示包含碰撞。后两项独立选择。只读静态关卡和只启用静态碰撞的关卡均可省去运行时布尔运算代码。无法静态确定目标的写入可能保留额外模块。

下面的墙体带有可移动的方形通孔。修改几何后应等待场景树处理延迟更新，再查询渲染网格或做物理检测。

```gdscript
extends Node3D

func _ready():
    var wall := CSGBox3D.new()
    wall.size = Vector3(4, 2, 0.5)
    wall.use_collision = true
    add_child(wall)
    var opening := CSGBox3D.new()
    opening.size = Vector3(1, 1, 1)
    opening.operation = CSGShape3D.OPERATION_SUBTRACTION
    wall.add_child(opening)
    opening.position.x = 0.75
    await get_tree().process_frame
    var surface := wall.bake_static_mesh()
    var snapshot := wall.bake_collision_shape()
```

- 只有根形状绘制和注册碰撞。`get_meshes()` 返回单位变换与当前 `ArrayMesh`，`bake_static_mesh()` 返回同一个网格。子操作数的两种烘焙方法都返回 `null`。空集更新后返回零表面的网格。
- `use_collision` 让根节点成为静态三角网格碰撞体。支持碰撞层、掩码及其逐位读写。查询的 `collider` 是 CSG 根节点。即使关闭自动碰撞，也可用 `bake_collision_shape()` 得到独立的 `ConcavePolygonShape3D`，交给 `StaticBody3D` 下的 `CollisionShape3D` 使用。详见[三维物理](physics3d.md)。
- `CSGPolygon3D` 支持深度、旋转和路径挤出。路径模式需要至少两个控制点和大于零的 `path_interval`，`path_node` 可使用相对路径或唯一节点名。关闭 `path_local` 时包含路径的全局变换。在带几何重建的包中，修改曲线和移动路径也会更新挤出结果。
- 对 Godot 生成的 CSG 网格，编辑器与 Recorder 的法线和切线在打包后可能出现微小量化差异。仅允许单位向量间的小幅偏差，切线手性必须一致，输出使用官方编辑器的数据。手工 `ArrayMesh` 的校验保持不变。
- 静态预烘焙的操作数与引导路径须一起放在同一场景，暂不支持跨场景覆盖已烘焙的几何属性。纯静态包若遇到未识别的几何写入会报告缺少运行时 CSG。
- 运行时采用平面切分并修复相邻面的边，保留材质分组、UV、平滑或翻转法线和可选切线。与 Godot 的 Manifold 实现相比，三角剖分、面编号、切线、曲面法线及接近共面的结果可能不同。适用于常规尺寸的小型封闭几何。`CSGMesh3D` 需要边成对且绕序一致的三角网格，轮廓须简单且不自交。开放网格、无效路径和超出计算上限的操作会报错。单个轮廓最多 2048 个点，单次生成和输出限制为 10 万个三角形，布尔运算另有切分和相交测试上限。大型关卡宜保留预烘焙结果。

## 验证

```sh
node node_modules/typescript/lib/tsc.js -p tsconfig.json
node tests/spatial_grid.mjs
node tests/spatial_csg.mjs
node tests/spatial_csg_runtime.mjs
node tests/spatial_path.mjs
python -B -X utf8 tests/spatial_grid.py --mini --native-window
python -B -X utf8 tests/spatial_csg.py --mini --native-window
python -B -X utf8 tests/spatial_csg_runtime.py --mini
python -B -X utf8 tests/spatial_path.py --mini --native-window
```

Python 脚本会新建独立关卡，与原版 Godot 4.8 的脚本结果对照。`--chrome` 测浏览器，`--mini` 另测微信、抖音、TapTap 的 SDK 模拟环境。`--native-window` 增加原版 Compatibility 窗口截图对照，需有图形环境。这些测试不包含各小游戏真机的性能数据。
