# 三维关卡与网格库

`webgl3d` 可读取 `GridMap` 与 `MeshLibrary`，也可在导出时将静态 CSG 运算交给 Godot 4.8。浏览器和小游戏使用同一套 WebGL 2 网格、材质和灯光管线。原版工程的关卡节点会保留在场景树内。

## GridMap

- 可读取场景中的格子、独立或内嵌的网格库、每项的名称、分类、网格、局部偏移、投影设置、预览与支持的碰撞形状。可在脚本中创建库和地图，修改、移除或清空单元及库条目。
- `map_to_local()` 使用格子大小和各轴的居中开关。`local_to_map()` 按格子大小向下取整，负坐标也遵循这条规则。世界坐标先经过 `to_local()` 才能用于查格。`cell_scale` 会缩放条目及其局部偏移，不改变格间距。
- 保留原版 24 种正交旋转编号。支持空格的 `INVALID_CELL_ITEM`、按条目查询格子、按八分区查询格子、八分区范围查询和 `get_meshes()`。4.8 的 `get_used_cells_in_octant()` 和按条目筛选的版本实际接收该区内的格子坐标。
- 绘制按条目合并 `MultiMesh`。修改单个格子只更新涉及的条目批次。移动整张地图会更新模型矩阵，现有实例数据可复用。读取已有的烘焙网格后，改格会切回动态实例绘制。
- 碰撞与可用形状详见 [三维物理](physics3d.md)。视觉地图不需要包含碰撞实现。场景开启 `bake_navigation` 时导出器会报告尚不支持的功能。暂无运行时烘焙、导航区域生成或编辑器调试八分区绘制。

`GridMap` 以原版场景的 16 位有符号坐标和 16 位条目编号存储单元。超大地图应拆分为多个关卡或分区。把原点移动到玩家附近不会自动卸载远处的格子。

## 曲线与跟随

`Curve3D` 能读取场景内嵌和项目共享的曲线资源。支持脚本新建和复制曲线、增删控制点、修改入射与出射手柄、编辑倾斜角，以及切换闭合与上方向缓存。支持参数采样、按距离线性或三次采样、最近点与最近偏移查询，以及按角度或长度细分。烘焙结果在修改后失效，下一次查询时重新计算。

`PathFollow3D` 应是 `Path3D` 的直接子节点。支持 `progress`、`progress_ratio`、水平与竖直偏移、循环、模型正面、倾斜及全部五种旋转模式。改变路径或编辑曲线后，树内路径发出 `curve_changed` 并刷新跟随节点。偏移在路径的局部框架内计算，保留跟随节点原有的缩放。沿线翻转或垂直弯道可启用 `up_vector_enabled`。闭合且首尾切线连续时，烘焙会沿弧长分配首尾的扭转差。

调试颜色可读写，导出包不绘制编辑器路径辅助线。显式细分的 `max_stages` 支持 0 到 20，建议从默认的 5 开始，避免小游戏中产生过多临时点。

## 静态 CSG

支持 `CSGCombiner3D`、`CSGBox3D`、`CSGSphere3D`、`CSGCylinder3D`、`CSGTorus3D`、`CSGMesh3D` 和 `CSGPolygon3D` 的深度、旋转与路径挤出模式。导出器按白名单重建原生几何节点，只复制运算需要的属性。它在导出时使用 Godot 的并集、交集和差集结果，保留表面材质、法线、UV 和已生成的切线。运行包不包含布尔运算库。

路径挤出使用同一场景中 `path_node` 指向的 `Path3D`，支持相对路径和唯一节点名。曲线需至少两个点，`path_interval` 需大于零。`path_local` 关闭时会计算引导路径及其父级的静态变换。导出后移动路径或在脚本里修改曲线会更新跟随节点，已经烘焙的几何保持不变。

可以移动、旋转、缩放、隐藏或显示整组根节点，使用 `material_override`，读取形状属性并调用 `get_meshes()`、`is_root_shape()` 和 `bake_static_mesh()`。作为操作数的子节点不会重复绘制。

同一组几何应在一个场景内完成。暂不支持在运行时新建 CSG、改变操作数、修改几何参数或自动生成碰撞体。需要交互碰撞时可另外放置 `StaticBody3D` 和支持的 `CollisionShape3D`。导出器对可静态识别的几何修改报告 `CSG_STATIC`，动态写入几何属性和修改操作数的局部姿态在运行时拒绝。请把动画挂在整组根节点上。

## 验证

```sh
node node_modules/typescript/lib/tsc.js -p tsconfig.json
node tests/spatial_grid.mjs
node tests/spatial_csg.mjs
node tests/spatial_path.mjs
python -B -X utf8 tests/spatial_grid.py --mini --native-window
python -B -X utf8 tests/spatial_csg.py --mini --native-window
python -B -X utf8 tests/spatial_path.py --mini --native-window
```

Python 脚本会新建独立关卡，与原版 Godot 4.8 的脚本结果对照。`--chrome` 测浏览器，`--mini` 另测微信、抖音、TapTap 的 SDK 模拟环境。`--native-window` 增加原版 Compatibility 窗口截图对照，需有图形环境。这些测试不包含各小游戏真机的性能数据。
