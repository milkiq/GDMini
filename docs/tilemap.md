# 旧版 TileMap 的 2D 导出

Godot 4.8 仍可打开使用 `TileMap` 的 4.x 场景。Web 和小游戏的 2D 导出可以直接使用这些场景，也可在脚本里调用 `TileMap.new()`。原有 `TileMapLayer` 项目无需改写脚本。

## 场景与图层

支持 `.tscn` 中的 `format = 2`，包括继承场景覆盖的 `layer_N/tile_data`。省略格式时沿用 4.8 的默认值 2。单格占三个 `PackedInt32Array` 元素。导入器用原版引擎解码，保留负坐标、单元顺序、替代编号、翻转和转置。地图引用一个共享的、未挂脚本的内嵌或外部 `.tres` TileSet。多层共用一份图集纹理，分包时格子数据随场景加载。

每张地图初始有一个名为 `Layer0` 的图层。内部图层参与场景树、绘制和碰撞，普通 `get_children()` 只返回用户节点。支持按层读写名称、启用状态、调色和 Z 顺序，以及新增、移动、移除和清空。常用查询和绘制方法接受负层号，`-1` 指最后一层。`add_layer(-1)` 追加一层。`move_layer(from, to)` 的目标是移动前的插入位置，移动和删除要求非负层号。

```gdscript
extends TileMap

func copy_cell(from: Vector2i, to: Vector2i) -> void:
    if get_layers_count() < 2:
        add_layer(-1)
        set_layer_name(1, "Preview")
    set_cell(1, to, get_cell_source_id(0, from),
        get_cell_atlas_coords(0, from), get_cell_alternative_tile(0, from))

func cell_at_world(point: Vector2) -> Vector2i:
    return local_to_map(to_local(point))
```

`get_used_cells` 和 `get_used_cells_by_id` 按层查询。`get_used_rect()` 合并所有非空图层的范围，包含停用层。停用层保留数据，暂停绘制和碰撞。支持 `get_cell_tile_data`、邻格查询和图案复制粘贴。坐标换算、纹理裁剪、同步动画、碰撞轮廓和单向平台沿用 [TileMapLayer 的规则](tile_features.md)。

直接物理查询返回的 `collider` 是外层 TileMap。用命中的 `rid` 调用 `get_layer_for_body_rid` 可以定位图层。`get_coords_for_body_rid` 返回默认 16×16 物理象限的坐标，负数向下取整。`rendering_quadrant_size` 只控制绘制分组。

## 限制

- 支持方格正交图集，每张场景地图最多 4096 层。序列化格子坐标为有符号 16 位。导出会检查格式、数组长度、重复格、缺失图集、无效替代编号和图层设置。Godot 3.x 数据需要先在原版编辑器里迁移。
- 不支持场景瓦片、图集代理、随机起始动画、等距或六角布局、逐格 Y 排序、动态碰撞体 `collision_animatable`、碰撞形状索引、强制显示调试图形或运行时改写 TileData。没有代理时，查询传入 `use_proxies = true` 得到相同结果。
- 可读写图层的导航开关和 Y 排序原点。导航图层、瓦片导航烘焙、遮挡图层、自动地形拼接仍不支持。请通过 TileMap 的图层接口管理内部节点。
- 只有场景、脚本基类或构造调用实际引用 TileMap 时，导出器才启用这个类。仅使用 TileMapLayer 的封闭项目仍能使用已有的 `node is TileMap or node.is_class("TileMapLayer")` 迁移分支。单独对不可达的旧类型做测试仍会被拒绝。

## 短验证

构建 TypeScript 后运行 `python -B -X utf8 tests/web_tilemap.py`。它对照原版 4.8 和导出模块的多层场景、编辑、坐标、图集和碰撞查询，检查绘制命令、错误输入和微信小游戏的未用模块裁剪。
