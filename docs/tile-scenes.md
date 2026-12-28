# 二维场景瓦片

用 `TileSetScenesCollectionSource` 在地图格子里生成可独立运行的场景，例如门、可收集物和带脚本的机关。它可以和普通图集共用一份 `TileSet`。导出器会从瓦片集追踪到场景集合、每个备选场景及其脚本和资源，场景实例在运行时创建。

## 创建和绘制

在 Godot 编辑器中给方形网格的 `TileSet` 添加场景集合，并为各个备选项指定项目中的场景。也可以从脚本创建。下面的脚本放在一个空的 `TileMapLayer` 上，`res://token.tscn` 使用 `Node2D` 根节点。

```gdscript
extends TileMapLayer

const TOKEN := preload("res://token.tscn")

func _ready():
    var collection := TileSetScenesCollectionSource.new()
    var token_id := collection.create_scene_tile(TOKEN)
    var grid := TileSet.new()
    grid.tile_size = Vector2i(24, 24)
    var source_id := grid.add_source(collection)
    tile_set = grid
    set_cell(Vector2i(2, 3), source_id, Vector2i.ZERO, token_id)
    update_internals()
```

每个场景集合只有一个图集坐标 `Vector2i.ZERO`。场景编号属于备选项，默认从 1 开始，也可以显式指定 0。编号范围为 0 到 4095，额外的三个位表示水平翻转、垂直翻转和转置。使用 `get_cell_alternative_tile()` 取得含变换位的编号，传给 `get_scene_tile_scene()` 可以取回原始 `PackedScene`。`get_cell_tile_data()` 对场景瓦片返回空值。

## 实例生命周期

- 初次进入场景树时，图层会排队创建实例。批量写入、替换或擦除单元格后，通常等到延迟更新。若需要在当前调用中读取新实例，可显式调用 `update_internals()`。同一格在一次更新前的多次写入按最后的值处理。
- 每个单元格拥有一个独立实例。`TileMapLayer` 直接添加子节点。旧版 `TileMap` 将场景挂到地图本身，内部图层只负责维护对应的单元格。场景脚本、渲染和碰撞由实例自身的节点处理。
- `Node2D` 根节点在原有局部变换上应用格子的翻转和转置，再平移到单元格中心。`Control` 根节点只在原有位置上叠加中心坐标。编辑器占位图标开关不阻止运行时创建实例。
- 替换或擦除场景瓦片时，旧实例会调用 `queue_free()`。立即更新后可能同时看到新旧实例，可用 `is_queued_for_deletion()` 区分。禁用图层或退出场景树会清理实例，重新启用或挂回时重建。单独隐藏图层保留实例。
- 调用 `set_scene_tile_scene()`、修改格子尺寸或调整来源编号时，关联图层会重新同步。删除备选项后，失效格子仍可由 `get_used_cells()` 读到。可用 `fix_invalid_tiles()` 清除失效记录。

## 范围与检查

使用共享、无脚本的瓦片集和场景集合，可嵌入场景或保存为项目内的 `.tres`。备选项可为空，非空场景需要受支持的 `Node2D` 或 `Control` 根节点。一个来源只能归属一份瓦片集。把来源添加到另一份瓦片集时会从原瓦片集移走它。单元格仍按现有方形正交网格处理。暂不支持瓦片代理、导航层、遮挡层以及在运行时创建图集纹理或编辑图集条目。

导出诊断会标记无效场景编号、坐标、根节点和已绘制单元格之间的递归实例化。运行时也会拒绝把祖先场景再次作为瓦片实例化。场景集合和来源编辑按需启用 `tile_scenes`，普通图层可以裁掉实例化模块。

`python -B -X utf8 tests/tile_scenes.py` 对照 Godot 4.8 中两种地图节点的实例、变换和释放时序，并检查错误组合及裁剪。`node --test tests/tile_scenes.test.mjs` 检查图集混用、控件根节点、来源迁移、旧版图层移除和重新挂接。
