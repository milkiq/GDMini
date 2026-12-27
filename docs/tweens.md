# Tween 与 Tweener

Web 2D 和 3D 使用同一套补间调度。下面的脚本挂在 `Node2D` 上。它先移动，再等待信号或超时，最后淡出。

```gdscript
extends Node2D

signal proceed

func curve(t: float) -> float:
    return t * t

func _ready():
    var sequence := create_tween()
    var move := create_tween().set_parallel()
    move.tween_property(self, "position:x", 120.0, 0.4).set_custom_interpolator(curve)
    move.tween_property(self, "position:y", -16.0, 0.4).as_relative()
    sequence.tween_subtween(move).set_delay(0.1)
    sequence.tween_await(proceed).set_timeout(0.5)
    sequence.tween_property(self, "modulate:a", 0.0, 0.2)
    await sequence.finished
```

- `create_tween()` 绑定当前节点。`get_tree().create_tween()` 可配合 `bind_node()` 使用。`get_processed_tweens()` 返回调用时的列表副本。子补间交给父补间推进后就从列表中移除。正常完成的补间在下一次调度时移除。
- 支持串行、并行、循环、空闲帧和物理帧，以及 `custom_step()`。每段都有 `finished` 信号。父补间循环时子补间重新开始。`tween_await()` 只接受该步骤开始后收到的信号，忽略信号参数。收到信号会用完本次步长，超时则把余下时间传给后续步骤。负超时表示一直等待。
- `from_current()` 使用添加该段时记录的值。自定义插值函数接收缓动后的进度，最后一次传入 `1.0`，返回值可以超出 0 到 1。`Tween.interpolate_value()` 的第二个参数是增量。

可补间数值、布尔值、字符串、颜色、二维到四维向量及其整数版本、矩形、二维和三维变换、四元数、Basis、Plane 和 AABB。另支持打包的整数、浮点数、向量和颜色数组。两端点数不同时，中间帧用较短数组的最后一个元素补齐。普通混合数组和字典不在支持范围内。

用 `tween_method()` 传入打包的浮点数、向量或颜色数组时，建议给回调参数声明对应的打包类型。无类型参数在中间帧收到普通 `Array`，到终点才收到原打包类型。这与 Godot 4.8 的行为一致。

属性路径须为编译时可确定的字符串或 NodePath。可用 `"position:x"`、`"transform:origin:z"`、`"box:size:y"` 等已声明属性及其分量。目标属性、值类型和回调签名须能从场景、脚本声明或已有引擎接口确定。动态拼接路径、按名称调用任意方法以及访问 JavaScript 原型都会被拒绝。

运行 `python -X utf8 tests/web_tweens.py` 对照本机 Godot 4.8 的结果，运行 `node --test tests/web-tweens.test.mjs` 检查生命周期、属性安全和裁剪。
