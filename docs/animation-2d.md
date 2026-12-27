# 2D 动画的创建与播放

下面的脚本挂在 `Node2D` 上。播放器默认以父节点为根，所以 `.:position:x` 指向这个节点的横坐标。动画按两个标记截取一段播放，调用 `advance(0)` 立即应用首帧。

```gdscript
extends Node2D

func _ready():
    var player := AnimationPlayer.new()
    add_child(player)
    var clip := Animation.new()
    clip.length = 0.6
    var track := clip.add_track(Animation.TYPE_VALUE)
    clip.track_set_path(track, ^".:position:x")
    clip.track_insert_key(track, 0.0, 16.0)
    clip.track_insert_key(track, 0.6, 160.0)
    clip.add_marker(&"in", 0.1)
    clip.add_marker(&"out", 0.5)
    var book := AnimationLibrary.new()
    book.add_animation(&"slide", clip)
    player.add_animation_library(&"fx", book)
    player.play_section_with_markers(&"fx/slide", &"in", &"out")
    player.advance(0.0)
```

库名为 `&""` 时，直接使用动画名。非空库使用 `库名/动画名`。同一库可以交给多个播放器。替换动画、移动轨道、更改路径或切换启用状态后，关联的播放器和已绑定的 `AnimationTree` 会刷新轨道。需要独立编辑副本时，`Animation.duplicate()` 复制轨道和关键帧，保留帧中引用的资源。`AnimationLibrary.duplicate()` 仍与原库共享动画。

## 轨道与播放

- 值轨道支持数值、布尔、`Vector2` 和 `Color`。整数键与浮点键的采样结果可能不同，需要连续的小数位移时使用 `0.0` 这样的浮点键。文字、纹理、音频资源和空值适合离散更新或最近邻插值。角度插值使用弧度和浮点键。
- 可以查询、插入、替换、移动、复制、禁用和删除轨道或关键帧。连续值可选择最近邻、线性、三次或修正 Akima 插值。标量角度可用相应的角度模式。贝塞尔轨道可编辑控制柄并独立采样。标记按时间排列，支持颜色和前后标记查询。
- 方法轨道用 `{"method": &"hit", "args": [2]}` 这样的字典作为键值。默认延迟调用。需要同步回调时，将 `callback_mode_method` 设为 `AnimationMixer.ANIMATION_CALLBACK_MODE_METHOD_IMMEDIATE`。嵌套动画轨道以另一个 `AnimationPlayer` 为目标，用 `&"[stop]"` 停止之前触发的子动画。
- `play()`、`play_backwards()`、按时间或标记分段播放都可以指定过渡时长。也可用 `set_blend_time()` 设置动画对的过渡，或用 `playback_default_blend_time` 统一设置。非循环动画播完后会取出队列的下一项。`animation_set_next()` 会在开始播放时自动排入后继动画。
- 手动控制播放时，将 `callback_mode_process` 设为 `AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL`，再按秒调用 `advance(delta)`。`seek(t, true, true)` 会更新姿态并跳过方法和音频事件。`pause()` 保持当前位置。`stop(true)` 保持目标当前姿态并重置播放位置。
- `UPDATE_CAPTURE` 轨道可以从目标当前值过渡到关键帧。`play_with_capture()` 可指定时长和缓动。`deterministic` 启用时，混合中未覆盖的权重使用 `RESET` 的首键或类型零值。离散轨道可选择优先、让位或强制连续混合。

## 导出范围

仅使用简单预制值轨道的项目可以关闭 `timeline_events`。运行时创建或编辑动画和库、使用标记、事件、捕获或高级插值等功能会链接此模块。编辑已有动画时，场景中的空轨道、禁用轨道、导入状态、步长、标记、后继与过渡时长会随资源保留。只用捕获缓动不会引入完整的 Tween 调度器。

限制包括 3D 与压缩轨道、根运动、深复制、任意嵌套的 Variant 参数、音频淡入淡出和任意自定义混合图。音频轨道使用已有采样播放器，支持开始与结束偏移。属性路径和脚本回调须在小游戏已支持的范围内，动态字符串不会自动引入未使用的类和方法。原版部分非法索引只记录错误，小游戏运行时可能直接抛出异常。

在 Windows 工作区依次运行 `npm.cmd run build`、`node --test tests/animation_edit.test.mjs tests/timeline.test.mjs` 和 `python -B -X utf8 tests/animation_edit.py`。最后一项会生成临时 Godot 项目，与原版 4.8 逐步比对，再检查错误返回值、导出拒绝和精简产物。
