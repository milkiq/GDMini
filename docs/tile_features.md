# TileMapLayer 与图集瓦片

面向 Godot 4.8 的正交方格和共享 `TileSetAtlasSource`。同一份图集可用于 Canvas2D 和 WebGL2。当前实现保留图集原图，绘制命令只切换源矩形。

仍在使用多层节点的项目可参阅[旧版 TileMap 的 2D 导出](tilemap.md)。

## 选区与图案

```gdscript
extends TileMapLayer

func paste_wall(source: Vector2i, destination: Vector2i):
    var cells: Array[Vector2i] = [source]
    cells.append(get_neighbor_cell(source, TileSet.CELL_NEIGHBOR_RIGHT_SIDE))
    var pattern := get_pattern(cells)
    set_pattern(destination, pattern)
```

- `get_used_cells_by_id` 可按图集源、图集坐标和替代编号组合筛选。替代编号包含水平、垂直翻转和转置位。邻格支持四边和四角，`get_surrounding_cells` 按右、下、左、上返回。
- `get_pattern` 从选区最小坐标起算，包含选中的空格。粘贴时这些空格会擦除目标，选区中没有选到的格子保留原值。支持 `map_pattern`、新建 `TileMapPattern`，以及 `TileSet` 内置图案的读取、添加和移除。
- `tile_map_data` 和对应方法读写 v0 格式的 `PackedByteArray`。单元坐标为有符号 16 位整数。擦除后，普通查询立即略过该格，原始字节在延迟更新前保留它的空标记。同帧需要紧凑数据时调用 `update_internals()`。
- `notify_runtime_tile_data_update()` 可清空绘制与碰撞缓存。当前导出不执行修改单格 `TileData` 的运行时虚方法。

## 图集与元数据

支持同步循环动画、多行和多列帧、帧间隔、变速、逐帧时长与替代瓦片。通过 `get_tile_animation_*`、`get_tile_at_coords` 和 `get_tile_texture_region` 可查询帧配置与像素区域。动画使用场景树共享的处理时钟，重新刷格不会重启动画。同一帧同一动画只计算一次播放位置。不同设备的初始相位和原生渲染时钟可能有差异。

`TileData` 可读自定义层、概率、Y 排序原点、地形索引、相邻地形位和原始碰撞轮廓。自定义值支持空值、布尔、数值、字符串、二维向量与矩形、颜色及由这些值构成的普通数组和字典。导出器会拒绝不可表示的类型或嵌套过深的数据。地形信息供脚本读取，尚无自动地形拼接和概率选砖。

## 碰撞

矩形继续使用原有路径。其他简单轮廓在导出时由原版 Godot 分解为凸多边形，运行时复用分解结果。支持凹轮廓、负坐标与八种翻转或转置组合。移动和点、射线、形状查询共享碰撞几何，直接查询的排除列表也能排除瓦片物理体。

`has_body_rid` 与 `get_coords_for_body_rid` 按物理层、物理象限分组。要从碰撞 RID 得到单格坐标，设置 `physics_quadrant_size = 1`。较大的值返回象限坐标，负坐标向下取整。格子与物理体的对应关系可能随地图编辑改变。形状编号依赖导出的分解结果。

瓦片支持逐多边形的单向标志和边距，以及按物理层设置的恒定线速度、角速度。翻转和转置会改变轮廓。单向轴沿地图局部正 Y 方向，随整个图层旋转。旋转表面的支点是物理象限第一个单元的中心。一个象限里有不同速度或单向设置时，会分配不同的碰撞 RID。角色可以站在传送带上随表面移动。`TileSet.get_physics_layer_collision_priority` 返回资源值，固定版本的原版 Godot 为地图生成的静态碰撞体仍使用默认优先级。

暂不覆盖瓦片物理材质、运行期改写 TileData 碰撞轮廓、随机起始动画、场景瓦片、六角和等距地图、图集代理、瓦片导航及遮挡图层。详见[单向平台和形状管理](platforms2d.md)。

## 验证

```sh
npm run build
node --test tests/tile_features.test.mjs
python -B -X utf8 tests/tile_features.py
```

原生测试复用已有图集，用 Godot 4.8 和两个导出物理后端对照图案、字节、地形、自定义数据、碰撞和 RID。动画测试根据原生图集布局与帧时长检查 12 个绘制源区域。另测损坏资源拒绝，以及纯静态地图的微信小游戏包是否移除了动画、元数据和图案模块。
