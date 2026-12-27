# Geometry2D

普通 2D 工程和使用 3D 兼容渲染管线的脚本都可调用 `Geometry2D`。几何运算无需创建物理世界。2D 小游戏只调用基础查询时会移除多边形布尔运算与偏移实现。

```gdscript
var region := PackedVector2Array([
    Vector2.ZERO, Vector2(60, 0), Vector2(60, 30), Vector2(0, 30)
])
var inside := Geometry2D.is_point_in_polygon(Vector2(15, 10), region)
var indices := Geometry2D.triangulate_polygon(region)
var margin := Geometry2D.offset_polygon(region, 4.0, Geometry2D.JOIN_ROUND)
```

## 支持范围

- 点和直线查询包括点在圆内、三角形或多边形内、两条直线或线段的交点、线段与圆相交的比例、线段最近点、无限延长线上的投影及两条线段间的最近点。
- 网格与轮廓包括 `bresenham_line`、`convex_hull`、`is_polygon_clockwise`、`triangulate_polygon`、`triangulate_delaunay`、`decompose_polygon_in_convex` 和 `make_atlas`。图集按整数尺寸布局，输入宽度需在 1 到 4096 之间。动态 `CollisionPolygon2D.polygon` 也会对简单凹多边形做凸分解。
- 支持 `merge_polygons`、`clip_polygons`、`intersect_polygons`、`exclude_polygons`，以及用多边形裁剪开放折线的包含和排除两种操作。
- `offset_polygon` 与 `offset_polyline` 支持方角、圆角和斜接。折线支持闭合连接、平头、方头和圆头。多边形与折线接受有限、无自交的输入轮廓。

## 数值与顺序

布尔运算将相交的边切开，分别判断边两侧是否属于结果，再沿边追踪闭环。外边界和孔洞的方向相反。结果中轮廓的先后顺序、每条轮廓的起始顶点、凸分解方式和共圆时的三角剖分可能与 Godot 有差异。比较面积、方向或包含关系时，应遍历全部轮廓。窄缝、近重合的边和尖角的偏移可能受到浮点精度和舍入影响。大量相交的输入会增加计算量，建议在关卡初始化或编辑时生成复杂轮廓。

运行 `npm run build` 后使用 `node --test tests/geometry2d.test.mjs` 和 `python -B -X utf8 tests/geometry2d.py`。原生对照覆盖全部 24 个方法，在两种运行时中检查交点、索引、栅格线以及轮廓的顶点数、孔洞、面积、周长和坐标平方和。另有 1024 组随机矩形验证四类布尔运算的面积恒等式。
