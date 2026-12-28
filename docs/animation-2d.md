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

## AnimationTree 与状态机

在场景中让 `AnimationTree.anim_player` 指向存放动画库的 `AnimationPlayer`。也可以直接给树添加动画库。下面的树以 `AnimationNodeStateMachine` 为根，`Start` 自动进入 `Idle`，从 `Idle` 到 `Move` 的自动转场使用条件 `run`，`Move` 是一个一维混合空间。

```gdscript
extends Node2D

func move(speed: float):
    $Tree.set("parameters/conditions/run", speed > 0.0)
    $Tree["parameters/Move/blend_position"] = speed

func rest():
    var playback: AnimationNodeStateMachinePlayback = $Tree.get("parameters/playback")
    $Tree["parameters/conditions/run"] = false
    playback.travel(&"Idle")
```

同一个图资源可供多棵树共用。每棵树、每个嵌套路径都有独立的播放对象、条件和时间。状态机位于 BlendTree 的 `Machine` 输入时，播放对象路径为 `parameters/Machine/playback`。脚本中的参数路径使用字符串常量。

场景中已经配置好根节点时，另一个 AnimationPlayer 可通过值轨道控制参数。例如用离散布尔轨道写入 `Tree:parameters/conditions/run`，用连续数值轨道写入 `Tree:parameters/Move/blend_position`。若 `Move` 是二维混合空间，关键帧改用 `Vector2`。

- `start()` 从指定状态开始，`travel()` 沿启用的转场寻路，不可达时直接跳到目标。`next()` 可提前通过等待中的转场，`stop()` 请求停止。手动模式下在 `advance(delta)` 后读取当前状态、位置、长度、剩余路径和淡出状态。普通转场可在本帧采样后改变当前状态名，目标姿态从下一次采样开始出现。可连接 `state_started`、`state_finished`。
- 支持立即、同步、末尾切换，自动条件、优先级、重置、循环末尾退出与线性交叉淡化。同步切换需要保留当前位置时，将目标转场的 `reset` 关闭。
- `AnimationNodeBlendSpace1D` 使用数值，`AnimationNodeBlendSpace2D` 使用 `Vector2`。根混合空间的参数是 `parameters/blend_position`，也可用 `tween_property()` 驱动。支持插值、离散选择、携带播放位置的离散选择，以及独立同步和周期同步。周期同步要求各点为动画叶节点。二维插值需要有效的自动或手工三角形，范围外的位置投影到最近的边。
- BlendTree 支持 Animation、Blend2/3、Add2/3、Sub2、TimeScale、TimeSeek、OneShot、Transition 以及嵌套根节点。`parameters/Choice/transition_request` 接收输入名，`current_state` 和 `current_index` 只读。`parameters/Seek/seek_request` 接收秒数，消费后恢复为 `-1.0`。Sub2 使用 `sub_amount`。

可在编辑器保存共享的场景内资源或 `.tres`，也可在脚本中通过 `add_node()`、`add_transition()`、`add_blend_point()` 和 `connect_node()` 组图。播放中可以重命名、替换、移除节点，重连输入，编辑转场、混合点和三角形。在下次读取参数或推进前完成一组修改，确保输出连接完整且没有环。重命名会迁移对应的参数。同一个资源在不同位置使用时，各位置保留自己的播放进度。二维混合空间的自动三角剖分会合并同一轮修改，读取三角形或推进采样时也会立即更新。

动画叶节点支持裁剪、拉伸、起始偏移、自定义循环和反向播放。转场可用 `xfade_curve`，单次播放节点可用 `fadein_curve`、`fadeout_curve` 和 `autorestart_random_delay`。自动重启从游戏的随机数序列抽取延迟，固定种子回放时应保留相同的采样步骤。

以上动画树功能面向 2D 导出。状态机、混合空间和单次播放分别按需链接 `animation_state_machine`、`animation_blend_space`、`animation_one_shot`。暂未覆盖分组状态机、跨组路径、转场表达式和观察者资源。

## 导出范围

仅使用简单预制值轨道的项目可以关闭 `timeline_events`。运行时创建或编辑动画和库、使用标记、事件、捕获或高级插值等功能会链接此模块。编辑已有动画时，场景中的空轨道、禁用轨道、导入状态、步长、标记、后继与过渡时长会随资源保留。只用捕获缓动不会引入完整的 Tween 调度器。

限制包括 3D 与压缩轨道、根运动、深复制、任意嵌套的 Variant 参数、音频淡入淡出和任意自定义混合图。音频轨道使用已有采样播放器，支持开始与结束偏移。属性路径和脚本回调须在小游戏已支持的范围内，动态字符串不会自动引入未使用的类和方法。原版部分非法索引只记录错误，小游戏运行时可能直接抛出异常。

在 Windows 工作区依次运行 `npm.cmd run build`、`node --test tests/animation_edit.test.mjs tests/timeline.test.mjs` 和 `python -B -X utf8 tests/animation_edit.py`。最后一项会生成临时 Godot 项目，与原版 4.8 逐步比对，再检查错误返回值、导出拒绝和精简产物。

单独检查动画树可在编译后运行 `python -B -X utf8 tests/web_animation_tree.py`。它用原版 4.8 生成场景，逐步比较原版和实际导出模块的姿态、播放状态与信号，并检查非法图、参数类型和裁剪结果。
