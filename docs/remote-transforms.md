# 远程变换

`RemoteTransform2D` 可以驱动另一个 `Node2D`。在 `webgl3d` 项目里，`RemoteTransform3D` 可以驱动另一个 `Node3D`，同一场景的二维节点也可以使用 `RemoteTransform2D`。两者都支持场景属性、脚本构造和运行时修改。

例如，把远程变换放在玩家节点下，驱动世界根节点下的相机。关闭旋转和缩放后，相机会跟随位置，保留自己的朝向和倍率。

```gdscript
extends RemoteTransform2D

func _ready():
    update_rotation = false
    update_scale = false
    remote_path = ^"../../Camera2D"
```

## 坐标与通知

默认使用全局坐标，三个分量都开启。源节点或影响它的祖先变换时，目标在树刷新变换通知时更新。需要立即读取结果时，可以调用源节点的 `force_update_transform()`。只修改目标节点不会触发反向同步。

关闭 `use_global_coordinates` 后，改为直接复制局部变换，写入源节点时立即更新。二维节点首次入树后仍会收到一次全局变换通知。三维节点在局部模式下要等源节点自身发生变化。切换 `top_level` 时，二维节点保留局部坐标，三维节点保留世界坐标。

单独复制旋转或缩放时保留基向量方向和斜切。二维沿用有符号的缩放，三维使用各列的长度。所有分量关闭时，二维跳过写入，三维仍回写现有矩阵。开启物理插值后，源节点调用 `reset_physics_interpolation()` 会同步并重置目标。此处只描述重置通知，三维绘制仍使用当前变换。

## 路径和生命周期

节点入树时解析 `remote_path`，缓存目标对象。改名和重挂载不会自动换成同名的新目标。目标临时离树时跳过同步。源节点重新入树时会重新解析。修改为不同路径或改变分量开关会立即同步。

晚创建或替换了目标时，调用 `force_update_cache()` 可以刷新引用。它本身不会写入目标。二维全局模式下，如果先前因缺少目标而未读取全局变换，可以先读一次 `global_transform`，让后续变换再次触发通知。

自己、祖先、后代、跨维度节点和 `Control` 不能作为目标。运行时会阻止互相驱动的远程节点或经变换祖先形成的环路。建议使用单向链路。

## 验证

构建 SDK 后运行 `node --test tests/remote-transform.test.mjs` 和 `python -B -X utf8 tests/web_remote_transform.py`。前者验证变换通知、重挂载、插值重置和环路防护，后者用 Godot 4.8 与实际导出的游戏模块对照场景、脚本、八种分量组合和未使用模块的裁剪。
