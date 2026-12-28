# 3D 屏幕可见性

`VisibleOnScreenNotifier3D` 可以判断一个局部包围盒是否进入活动相机的视锥。需要在离屏时暂停某个节点时，可以使用 `VisibleOnScreenEnabler3D`。两个节点都可以从场景导入或用 GDScript 创建。

```gdscript
extends Node3D

func _ready():
    var gate := VisibleOnScreenEnabler3D.new()
    gate.aabb = AABB(Vector3(-1, 0, -1), Vector3(2, 3, 2))
    gate.enable_mode = VisibleOnScreenEnabler3D.ENABLE_MODE_ALWAYS
    add_child(gate)
```

默认目标路径是 `..`。添加启用器后，目标立即进入 `PROCESS_MODE_DISABLED`。入屏后，`ENABLE_MODE_INHERIT`、`ENABLE_MODE_ALWAYS`、`ENABLE_MODE_WHEN_PAUSED` 分别将目标设为继承、始终处理、暂停时处理。离屏后再禁用。修改 `enable_node_path` 会将当前状态应用到新目标，旧目标保留已有模式。清空路径可以解除绑定。

## 判断时机

默认 AABB 的起点为 `(-1, -1, -1)`，大小为 `(2, 2, 2)`。每次空间游戏步进在处理节点并更新布局后，使用所属视口的活动相机，按可见性、图层遮罩、近远裁剪面和四个侧面检查世界轴对齐包围盒。支持透视、正交和偏移视锥，也会考虑旋转、缩放和相机偏移。没有有效相机时判定为离屏。

入树后 `is_on_screen()` 初始为假。在 `screen_entered` 和 `screen_exited` 回调中已能读到新状态，目标模式在回调后才更新。通知器离树会清除屏幕状态，不产生额外离屏信号。模块模式下，`game.step()` 即使没有 GPU 绘制回调也会执行视锥判定，方便验证脚本。

此功能按视锥与包围盒相交判断，不检查像素是否被其他几何体遮挡。不同视口使用各自的活动相机，未实现跨视口共享世界的联合可见性。没有通知器时不保留筛选流程，只使用通知器时可以裁剪目标处理模式逻辑。

## 验证

构建 SDK 后运行 `node --test tests/spatial-visibility.test.mjs` 和 `python -B -X utf8 tests/spatial_visibility.py`。原版 Godot 的无窗口渲染器不会产生入屏或离屏信号，默认对照初始属性和树生命周期，并在导出的模块中验证逐帧事件。使用 `python -B -X utf8 tests/spatial_visibility.py --native-window` 可与原版兼容渲染器的实际窗口逐帧比较信号、可见性和目标处理状态。
