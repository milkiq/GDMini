# Curve2D 与路径跟随

场景中的 `Curve2D` 保留原版 Godot 烘焙的点列、长度和各个控制点的入射与出射手柄。可直接使用导入的 `Path2D`，也可以在脚本中创建和修改路径。

```gdscript
extends Node2D

var follower := PathFollow2D.new()

func _ready():
    var road := Path2D.new()
    var curve := Curve2D.new()
    curve.add_point(Vector2(0, 0), Vector2.ZERO, Vector2(60, -40))
    curve.add_point(Vector2(160, 40), Vector2(-30, -30))
    road.curve = curve
    add_child(road)
    road.add_child(follower)
    follower.loop = true
    follower.v_offset = 6

func _process(delta):
    follower.progress += 80 * delta
```

将角色或精灵加为跟随节点的子节点，即可沿曲线移动。需要固定角色角度时，关闭 `rotates` 后可直接指定旋转角度。

- `sample` 和 `samplef` 按贝塞尔曲线的分段参数采样。`sample_baked` 和 `sample_baked_with_rotation` 按沿路径的距离采样，支持线性或三次插值。改变手柄、位置、控制点数量或 `bake_interval` 会使缓存失效，并通知在树内的跟随节点。
- `get_closest_point` 和 `get_closest_offset` 的参数使用路径自身的局部坐标。世界坐标可先通过 `Path2D.to_local` 转换。
- `PathFollow2D` 需要作为 `Path2D` 的直接子节点。距离和比例可读写，循环时非零整圈保留终点。支持水平和垂直偏移、跟随切线旋转、保留节点缩放。设置 `progress_ratio` 时需先把路径和跟随节点加入场景树。
- `tessellate` 按角度细分，`tessellate_even_length` 按长度细分。显式细分接受 0 至 20 个阶段，阶段越多计算量越大。自动烘焙使用 10 个阶段。烘焙间隔需要为正数。极短或重合的分段可能没有可用切线。

运行 `npm run build`、`node --test tests/path_curves.test.mjs` 和 `python -B -X utf8 tests/path_curves.py`。测试覆盖原生曲线、动态编辑、重采样、切线旋转、离树和重新挂载，也检查小游戏未引用模块的裁剪。
