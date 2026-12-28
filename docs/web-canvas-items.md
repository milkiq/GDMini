# Web 与小游戏的 CanvasItem 变换和纹理重复

这部分适用于 Godot 4.8 的二维场景。导出时分别按需启用 `canvas_notifications`、`canvas_rect`、`canvas_repeat` 和 `custom_stylebox`。普通整图精灵无需加载通知队列、重复采样着色器或样式框绘制接口。

## 变换与矩形

| 接口 | 行为 |
| --- | --- |
| `set_notify_local_transform(true)` | 在树内写入本地变换时同步收到 `NOTIFICATION_LOCAL_TRANSFORM_CHANGED`（35）。父节点移动不会触发子节点的本地通知。一次写入整个 `transform` 只通知一次。 |
| `set_notify_transform(true)` | 本地或上级变换使全局变换失效时排队。刷新时收到 `NOTIFICATION_TRANSFORM_CHANGED`（2000）。传播经过直接相连的 CanvasItem，遇到 `top_level` 中断。 |
| `force_update_transform()` | 立即发送当前节点已排队的一次全局通知。没有待发通知时无作用。离树会撤销待发通知。 |
| `item_rect_changed` | Control 的位置或尺寸实际变化、Sprite2D 更换纹理或修改帧、行列数、启用中的区域矩形、居中和偏移时触发。AnimatedSprite2D 支持居中和偏移。单独移动 Node2D 不触发该信号。 |

节点入树时有一次初始全局通知，即使 `is_transform_notification_enabled()` 为假也可能收到它。后续全局通知按变换失效状态合并，后入队的节点先处理。原版 Godot 的全局矩阵按需计算，回调中读取 `global_transform` 或 `global_position` 后，下次写入才能再次使该矩阵失效。仅调用 `force_update_transform()` 不会替脚本读取矩阵。本地通知开关可用 `is_local_transform_notification_enabled()` 查询。

## 纹理采样

| CanvasItem 的 `texture_repeat` | Viewport 的 `canvas_item_default_texture_repeat` | 采样方式 |
| --- | --- | --- |
| 0 | 3 | 继承父节点 |
| 1 | 0 | 将坐标限制到边缘 |
| 2 | 1 | 周期重复 |
| 3 | 2 | 交替镜像重复 |

项目默认值来自 `rendering/textures/canvas_textures/default_texture_repeat`。节点可通过属性或 `set_texture_repeat()`、`get_texture_repeat()` 读写本地模式。CanvasItem 继承链遇到普通 Node、CanvasLayer 或 `top_level` 会回落到当前视口的设置。CanvasTexture 的显式模式优先于单次绘制指定的平铺，单次平铺优先于节点默认值。同一张图片可在同一帧使用不同的模式。

- Sprite2D 的 `region_rect` 和 `draw_texture_rect_region()` 在启用重复能力后可用负起点及超出整张图片的正尺寸区域。未配置重复模式的静态场景仍执行原有区域边界检查。图集裁切保持在原有单元内。
- `TextureRect.STRETCH_TILE` 和 `draw_texture_rect(..., true)` 使用平铺。图集按单元分块绘制，末行末列只取剩余部分。带纹理的多边形、自定义绘制和 Line2D 使用同一套采样模式。
- Canvas2D 优先使用图案填充。镜像缓存最多接受 1,048,576 个源像素。需要逐块绘制时每次最多 65,536 块。线性过滤的颜色舍入取决于宿主。WebGL 2 使用硬件寻址，WebGL 1 的普通二维绘制对非二次幂纹理使用片元着色器补偿。WebGL 1 上自定义 ShaderMaterial 的非二次幂采样器仍受硬件限制。
- `draw_style_box(style, rect)` 支持 StyleBoxFlat 和 StyleBoxEmpty，复用 Control 的边框、圆角和扩边绘制逻辑。绘制命令保留当次调用的颜色和几何信息。修改样式后可调用 `queue_redraw()` 更新。

## 独立验证

在项目根目录使用已编译的引擎运行 `python tests/web_canvas_items.py`。测试将原版 Godot 的脚本事件、矩形信号、透明像素命中结果与导出模块逐项比较，同时检查模块禁用、静态区域边界和精简包。

`--chrome` 检查 Canvas2D、缺少 `createPattern` 的回退路径、WebGL 2 和 WebGL 1。`--native-window` 增加原版 Compatibility 窗口像素参考。`--mini` 增加微信、抖音、TapTap 三种本地 SDK 模拟宿主。模拟宿主不覆盖真机驱动差异。
