# 2D 网格与多实例

`MeshInstance2D` 和 `MultiMeshInstance2D` 在 2D 导出中复用索引三角形绘制。Canvas2D 和 WebGL2 都可以绘制。引用同一个资源的节点会看到后续资源修改。3D 导出走独立的[空间渲染链路](spatial.md)。

## 从场景加载

- `QuadMesh` 默认朝向 Z 轴，大小为 1×1。用 `size` 设置本地尺寸。普通 `PlaneMesh` 默认朝向 Y 轴，正投影到 2D 后高度为零。用 `PlaneMesh.FACE_Z` 放到 XY 平面。可调中心、细分和翻面。
- `ArrayMesh` 可以加载一个或多个三角形表面，保留位置、UV、颜色和索引。脚本可以用 `add_surface_from_arrays()` 新建表面，以及按索引移除或全部清空。必须按 `Mesh.ARRAY_MAX` 分配数组，设置 `ARRAY_VERTEX`。可选 `ARRAY_TEX_UV`、`ARRAY_COLOR` 和 `ARRAY_INDEX`。顶点以 XY 绘制，索引数量须为 3 的倍数。无索引时每三个相邻顶点组成一个三角形。
- 两个节点都有 `texture` 和 `texture_changed`。多次赋相同的纹理只触发一次变化。网格 UV 采用归一化坐标。可给多个节点关联同一个网格并分别指定纹理。

## 多个对象共用一个网格

在场景里放一个名为 `Markers` 的 `MultiMeshInstance2D`，给它的父节点挂上脚本。先设置格式和颜色通道，再分配实例。

```gdscript
extends Node2D

func _ready():
    var shape := QuadMesh.new()
    shape.size = Vector2(16, 8)
    var batch := MultiMesh.new()
    batch.mesh = shape
    batch.transform_format = MultiMesh.TRANSFORM_2D
    batch.use_colors = true
    batch.instance_count = 2
    batch.set_instance_transform_2d(0, Transform2D(0.0, Vector2(32, 48)))
    batch.set_instance_transform_2d(1, Transform2D(0.0, Vector2(64, 48)))
    batch.set_instance_color(0, Color(0, 1, 1))
    batch.set_instance_color(1, Color(1, 1, 0))
    $Markers.multimesh = batch
```

`visible_instance_count` 为 −1 时绘制全部实例，0 时不绘制。更改 `instance_count` 会重新分配缓冲。新缓冲按 Web Compatibility 的行为填零，需要写入变换。启用颜色后也需要填写颜色和透明度。想切换 `use_colors` 或 `use_custom_data`，请先将数量设为 0。

`buffer` 是 `PackedFloat32Array`。每个实例先存变换的两行 `[xx, yx, 0, ox, xy, yy, 0, oy]`，再依次存启用的颜色和自定义数据，每组四个分量。这些附加分量按半精度保存。读取缓冲得到副本，修改后需重新赋值。自定义数据可读写，着色器暂不支持 `INSTANCE_CUSTOM`。

## 范围与复测

实例共用几何数据，运行时逐实例提交绘制命令，实际吞吐量取决于可见实例数与三角形总量。尚未提供硬件实例化、实例物理插值、专用表面材质、逐级细节切换、形态键、蒙皮和三维实例变换。脚本创建表面时只支持默认标志、空的形态与 LOD 参数。每张网格最多 256 个表面，单表面顶点与实例数量各自最多 1,048,576。超出限额或缓冲布局错误会报 `MESH2D_*`。

```powershell
node --test tests/mesh-2d.test.mjs
python -B -X utf8 tests/web_mesh2d.py --native-window --chrome
```

第二条命令检查实际 Compatibility 窗口、Canvas2D、WebGL2 的 320×180 帧，比较脚本修改后的变换、颜色、可见数量以及缓冲回读。不加 `--native-window` 时只核对无窗口渲染器能可靠提供的数据，逐实例回读必须在真实渲染后端检验。
