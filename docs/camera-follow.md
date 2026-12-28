# Camera2D 的跟随区域与视口

Godot 4.8 的 `Camera2D` 可以跟随父节点移动，并为横向和纵向分别设置拖动边界。下例把相机放在玩家节点下，让玩家在画面中间的小范围内移动时保持镜头稳定。

```gdscript
extends Node2D

func _ready():
    var camera: Camera2D = $Player/Camera2D
    camera.drag_horizontal_enabled = true
    camera.drag_vertical_enabled = true
    camera.drag_left_margin = 0.25
    camera.drag_right_margin = 0.25
    camera.set_drag_margin(SIDE_TOP, 0.3)
    camera.set_drag_margin(SIDE_BOTTOM, 0.1)
    camera.position_smoothing_enabled = true
    camera.position_smoothing_speed = 6.0
    camera.make_current()
```

## 边界与偏移

拖动边界用于 `ANCHOR_MODE_DRAG_CENTER`。四边默认值均为 0.2，水平和垂直拖动默认关闭。固定左上角锚点直接跟随相机节点的世界位置。

在 320×180 的视口里，水平缩放为 1、右边界为 0.25 时，目标可向右移动 40 个世界单位才开始带动镜头。水平缩放改为 2 后，对应距离是 20。启用平滑时，`get_target_position()` 返回边界处理后的跟随目标，`get_screen_center_position()` 返回实际画面中心。平滑、限制和 `offset` 会使两者不同。

| 操作 | 行为 |
| --- | --- |
| 修改 `drag_left_margin`、`drag_top_margin`、`drag_right_margin`、`drag_bottom_margin` | 等价于用相应的 `SIDE_*` 调用 `set_drag_margin()`。下次滚动更新时应用。 |
| 修改 `drag_horizontal_offset` 或 `drag_vertical_offset` | 以未缩放的半个视口为基准，按对应边界比例重新对齐该轴。负的水平偏移取右边界，正值取左边界。负的垂直偏移取下边界，正值取上边界。正常跟随不会回写这两个属性。 |
| 调用 `align()` | 用当前位置和显式偏移重新对齐，再应用跟随区域。4.8 的垂直初值计算与直接设置偏移时相反，负值取上边界，正值取下边界。 |
| 启用 `limit_smoothed` | 先限制跟随目标，再对位置做平滑。启用位置平滑、关闭限制平滑时，先平滑再限制屏幕范围。 |
| 调用 `reset_smoothing()` | 让后续滚动从当前目标开始。若要在同一段脚本立即读取新画面中心，可以再调用 `force_update_scroll()`。 |

## 切换镜头

同一视口中，首个启用的相机自动成为当前相机。停用或移出当前相机时，备用相机会立即接管，视口在它下一次更新滚动前保留上次的画面变换。

可以通过 `custom_viewport` 或 `set_custom_viewport()` 将相机指向另一个视口。下面的相机已经在场景树中，因此在切换目标后显式调用 `make_current()`。

```gdscript
func show_preview():
    var camera: Camera2D = $Player/Camera2D
    camera.custom_viewport = $Mini
    camera.make_current()
```

目标视口会使用自身的逻辑尺寸计算拖动边界。旧视口保留最后一次画面变换，直至其他相机接管。每个视口内的 [Parallax2D](parallax2d.md) 只接收本视口的相机更新。`custom_viewport` 属于运行时引用，`duplicate()` 会复制相机配置和跟随边界，副本需要重新指定目标视口。

## 范围与验证

导出时，`camera_follow` 和 `camera_viewport` 按实际用到的属性、方法或场景数据独立启用。支持同一游戏场景树中的二维窗口与 SubViewport。编辑器的屏幕和拖动边界辅助线未实现。原有的 `editor_draw_limits` 保留配置值，游戏画面不绘制编辑器辅助线。

下面的 GDScript 工程会在 Godot 4.8 与导出的模块中分别运行，核对跟随目标、画面中心、平滑、缩放、视口交接、复制和视差层。首次运行前需要完成引擎编译。

```powershell
node --test tests/camera-follow.test.mjs tests/parallax.test.mjs
python -B -X utf8 tests/web_camera_follow.py
```
