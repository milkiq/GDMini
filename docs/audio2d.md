# 2D 音频、动态采样与总线

`AudioStreamPlayer` 与 `AudioStreamPlayer2D` 共用每个游戏实例自己的 `AudioServer`。导出器从 Godot 读取 `audio/buses/default_bus_layout` 对应的总线布局。只使用默认 Master 并且未引用总线 API 的工程可以省去总线服务。脚本只使用总线设置时，无需加载音频设备或声音资源。

## 推送立体声样本

把下面的脚本挂到一个包含 `AudioStreamPlayer` 子节点的场景。它会送出一次左右声道幅度不同的测试脉冲，随后持续补充静音帧。需要生成实时声音时，把循环内的零值换成当前采样点。一个 `Vector2` 对应一帧的左、右声道，建议将幅度限制在 -1 到 1 之间。

```gdscript
extends Node

@onready var speaker: AudioStreamPlayer = $AudioStreamPlayer
var output: AudioStreamGeneratorPlayback

func _ready():
    var generator := AudioStreamGenerator.new()
    generator.mix_rate_mode = AudioStreamGenerator.MIX_RATE_OUTPUT
    generator.buffer_length = 0.05
    speaker.stream = generator
    speaker.play()
    output = speaker.get_stream_playback() as AudioStreamGeneratorPlayback
    output.push_frame(Vector2(0.25, -0.125))
    fill_buffer()

func _process(_delta: float):
    fill_buffer()

func fill_buffer():
    var count := output.get_frames_available()
    if count > 0:
        var frames := PackedVector2Array()
        frames.resize(count)
        frames.fill(Vector2.ZERO)
        output.push_buffer(frames)
```

- `mix_rate_mode` 默认为 `MIX_RATE_CUSTOM`，使用 `mix_rate`，默认每秒 44100 帧。`MIX_RATE_OUTPUT` 跟随宿主输出设备。`MIX_RATE_INPUT` 使用宿主提供的输入采样率，缺省时沿用输出采样率，不启用录音。设置好采样率和缓冲长度后再创建播放实例。
- 每个实例有独立的立体声环形缓冲。找到严格大于 `int(采样率 × 秒数)` 的最小的 2 的整数次幂，减一即为可用容量。例如目标为 256 帧时可用 511 帧，默认 0.5 秒、44100 Hz 可用 32767 帧。自定义频率应大于 0 且不超过 384000 Hz，时长为 0 到 60 秒，目标帧数须小于 4194304。
- `can_push_buffer(n)` 检查剩余空间。`push_frame` 与 `push_buffer` 在空间不足时返回 `false`，整批拒绝，不覆盖旧数据。频繁调用 `push_frame` 时，宿主会在同一轮任务结束时合并写入。`clear_buffer()` 用于停止的实例。播放中的生成器不支持跳转。
- 设备时间每前进 128 个源采样帧会释放相应空间。取样不足时其余部分是静音，`get_skips()` 按缺帧的块计数。正常启动包含一个静音块和两个插值历史帧的延迟。暂停播放器、场景树或宿主会冻结进度，静音仍消耗缓冲。
- `AudioServer.get_mix_rate()`、`get_input_mix_rate()`、`get_speaker_mode()` 和 `get_output_latency()` 可查询设备。缺少设备时以 44100 Hz、立体声、延迟 0 作为默认值。Web 延迟来自上下文报告的设备和基础延迟，另需考虑应用自身排队的采样帧。

## 并发音效、随机选择与同步

为节点配置 `AudioStreamPolyphonic` 并调用一次 `play()`。可反复用同一个播放实例启动音效。池在没有活跃声音时仍然保持播放。

```gdscript
const HIT = preload("res://hit.wav")
var pool: AudioStreamPlaybackPolyphonic

func _ready():
    var effects := AudioStreamPolyphonic.new()
    effects.polyphony = 8
    var player: AudioStreamPlayer = $AudioStreamPlayer
    player.stream = effects
    player.play()
    pool = player.get_stream_playback() as AudioStreamPlaybackPolyphonic

func hit() -> int:
    var slot := pool.play_stream(HIT, 0.0, -6.0, 1.0)
    if slot != AudioStreamPlaybackPolyphonic.INVALID_ID:
        pool.set_stream_pitch_scale(slot, 1.1)
    return slot
```

- 默认 32 个槽位，最多 128 个。池满返回 `INVALID_ID`。用 `is_stream_playing`、`set_stream_volume`、`set_stream_pitch_scale`、`stop_stream` 管理返回的整数 ID，音量单位是 dB。停止请求在下一次混音或游戏更新时释放槽位。旧 ID 不会影响复用后的声音。普通流继承播放器总线，通过 `PLAYBACK_TYPE_SAMPLE` 启动可采样的素材时可指定独立总线。
- `AudioStreamRandomizer` 支持按概率权重选择、排除上一次资源和顺序轮换，随机模式忽略空资源和非正权重。选择历史属于资源。同一个资源的多个播放器共享历史。支持脚本增删、移动、权重、随机音高或半音范围，以及 dB 偏移。暂停后恢复会沿用已选资源和参数。
- `AudioStreamSynchronized` 最多包含 32 层。Web Audio 在同一批次启动解码音源，可单独修改 `set_sync_stream_volume`。各层保留自己的暂停位置，全部播放完毕后发一次 `finished`。替换层资源会结束当前组。
- 可用 `stream.instantiate_playback()` 创建脱离播放器的实例，调用 `start()` 和 `mix_audio(rate_scale, frames)` 获取 `PackedVector2Array`。该路径使用 128 帧的分块三次插值，跟随当前游戏的 `AudioServer.playback_speed_scale`，不会另开输出设备。手动混音不可与同一实例的设备播放并用。交互流的独立实例会在混音时处理片段切换，切换和淡变按块推进。
- WAV 播放实例的 `get_loop_count()` 与原版一样始终返回 0。解码器可能已经按设备频率重采样素材。普通外部 WAV 默认保留源文件的 PCM，原生导入器可能启用有损 QOA，逐样本对照时可使用内嵌的无损 `AudioStreamWAV`。

## 播放列表和 2D 监听器

`AudioStreamPlaylist` 支持独立资源、场景内嵌资源以及脚本构造。2D 与 3D 项目共用播放列表和 `AudioStreamPlaybackPlaylist`。例如，在 `AudioStreamPlayer2D` 上连接两个已加载的音源。

```gdscript
extends AudioStreamPlayer2D

func play_pair(first: AudioStream, second: AudioStream):
    var queue := AudioStreamPlaylist.new()
    queue.stream_count = 2
    queue.set_list_stream(0, first)
    queue.set_list_stream(1, second)
    queue.fade_time = 0.2
    queue.loop = false
    stream = queue
    play()
```

- 最多 64 个槽位。调整 `stream_count` 会保留暂时隐藏的条目。替换条目会停止使用该列表的播放实例。`shuffle` 在开始、跳转和每轮循环时重新排列。列表跳过空槽与没有有限正时长的子流，适合已解码素材。
- 有有效 BPM 和拍数的片段按拍数计时，其余按素材长度计时。下一条按正常音量进入，`fade_time` 只淡出前一条尚未结束的尾音。列表遵循设备混音时钟，局部 `pitch_scale` 不改变切换时刻。设备播放在游戏更新时补偿切换偏移，低帧率下可能跳过很短的片段。独立实例的 `mix_audio` 使用已解码 PCM，可逐样本检查过渡。
- `AudioListener2D.make_current()` 为所在视口选择监听器，`clear_current()` 恢复视口中心。监听器的全局位置决定距离，全局旋转与画布缩放影响声像。主窗口默认参与监听，子视口需启用 `audio_listener_enable_2d`。共享二维世界的多个监听视口按左右声道分别取最大值。

## 设置面板

把音乐播放器的 `bus` 设为 `Music`，在 Godot 的总线面板中创建同名总线。以下方法可以直接连接到范围为 0 至 1 的滑块与静音复选框。

```gdscript
extends Node

func set_music_level(level: float):
    var bus := AudioServer.get_bus_index(&"Music")
    if bus >= 0:
        AudioServer.set_bus_volume_linear(bus, level)

func mute_music(muted: bool):
    var bus := AudioServer.get_bus_index(&"Music")
    if bus >= 0:
        AudioServer.set_bus_mute(bus, muted)
```

- `set_bus_volume_db` 与 `set_bus_volume_linear` 都会改变已在播放的声音。线性音量 0 表示静音，对应负无穷分贝。脚本可用 `linear_to_db` 和 `db_to_linear` 转换单位。
- `set_bus_send` 改变路由。只有排在当前总线之前的目标可以接收信号。无效路由回到 Master。导出场景引用的总线必须存在于默认布局中。
- `set_bus_mute` 保留播放进度。独奏模式只保留独奏总线和通往 Master 的路径。总线音量、播放器音量与空间衰减共同决定最终增益。切换音量、路由或独奏无需重启音源。
- `AudioServer.playback_speed_scale` 调整全局播放速率。普通音源会同时应用播放器的 `pitch_scale`。交互音乐遵循现有的片段行为，忽略局部播放器的速率。
- `stream_paused` 保留播放位置。场景树暂停和节点处理模式也会影响播放。希望暂停菜单音效继续播放时，可为对应节点设置 `PROCESS_MODE_ALWAYS`。宿主退到后台时，现有的宿主音频暂停逻辑仍然生效。

## 更换布局

可以通过 `AudioServer.add_bus`、`move_bus`、`remove_bus`、`set_bus_name` 或 `bus_count` 编辑布局。重名时会添加编号。监听 `bus_layout_changed` 与 `bus_renamed` 可以更新界面。总线索引随排列变化，长生命周期设置项宜按名字重新查询。

```gdscript
const MENU_MIX = preload("res://menu_mix.tres")
var saved: AudioBusLayout

func show_menu():
    saved = AudioServer.generate_bus_layout()
    AudioServer.set_bus_layout(MENU_MIX)

func hide_menu():
    AudioServer.set_bus_layout(saved)
```

共享的 `AudioBusLayout` 资源和运行时快照均按值安装。编辑正在使用的布局不会改写之前保存的总线排列、开关、音量或槽位。效果器资源保留引用，因此修改共享效果器的参数也会影响以后重新安装的布局。项目默认布局和脚本预加载的替换布局分别读取。

## 总线效果

默认布局和预加载的布局可使用 `AudioEffectAmplify`、`AudioEffectPanner`，以及低通、高通、带通、陷波、低架和高架滤波器。`AudioServer` 支持查询、插入、删除、交换效果槽位，启用单个效果或旁通整个总线的效果。脚本也可以即时改变运行中的效果。

```gdscript
func dim_effects():
    var index := AudioServer.get_bus_index(&"Effects")
    if index >= 0:
        var lowpass := AudioEffectLowPassFilter.new()
        lowpass.cutoff_hz = 1500.0
        lowpass.db = AudioEffectFilter.FILTER_12DB
        AudioServer.add_bus_effect(index, lowpass)
```

解码音源和生成器均按照发送路径通过效果链。振幅增益与总线音量相乘，声像按左右声道交叉发送。滤波优先使用 Web Audio 的 `IIRFilterNode`，仅有 `BiquadFilterNode` 的宿主使用近似滤波。共享同一路由的声音使用同一组效果节点。单纯调整音量保留滤波历史。替换滤波参数、切换路由或结束最后一个声音时会重建或释放节点，过渡和滤波尾音与原生音频线程有差异。

## 混响、频谱与总线捕获

`AudioEffectReverb` 将预延迟反馈、高通、房间大小、阻尼和左右扩散转换成立体声脉冲响应。宿主需要 `createConvolver`、`createBuffer` 和可写的声道数据。响应保留前四秒，因此长尾可能提早结束。改变 `dry`、`wet` 和总线音量会保留现有卷积节点。其余房间参数变化会重新计算响应。

```gdscript
func bass_level(bus: int, slot: int) -> Vector2:
    var meter := AudioServer.get_bus_effect_instance(bus, slot) as AudioEffectSpectrumAnalyzerInstance
    if meter:
        return meter.get_magnitude_for_frequency_range(40.0, 160.0)
    return Vector2.ZERO
```

- `AudioEffectSpectrumAnalyzer` 对左右声道分别使用周期 Hann 窗，收齐两倍 FFT 档位的样本后刷新。频段包含两端，默认取每声道最大值，也可传入 `MAGNITUDE_AVERAGE` 取均值。只能查询最近完整窗口，`buffer_length` 保留资源设置。增删或交换总线槽位后需要重新查询实例，单独禁用效果时实例仍可用。
- `AudioEffectCapture` 捕获所在槽位的立体声总线信号，不访问麦克风。首次安装前设置 `buffer_length`，之后用 `get_buffer_length_frames()` 查看实际分配量。环形缓冲区保留一个空位。用 `can_get_buffer(n)` 检查后调用 `get_buffer(n)` 取出 `PackedVector2Array`。空间不足时整块丢弃，`clear_buffer()` 保留累计计数。
- 启用这些效果时，多个发送到同一父总线的信号先汇合，再按槽位顺序处理，因此 `AudioEffectAmplify` 所在位置会影响频谱和捕获。总线音量在本总线效果之后生效。浏览器与小游戏宿主使用 `createScriptProcessor` 旁路读取 512 帧 PCM。主线程繁忙时回调可能延迟。只有频谱时也可使用 `createAnalyser`、`getFloatTimeDomainData` 与声道拆分读取当前窗口。缺少所需音频节点的 SDK 会报告能力错误。游戏隐藏期间跳过新的采样。

## 边界与验证

当前输出是一对立体声声道。`mix_target` 的三种选择在立体声设备上都使用这一对声道。播放器保留 `playback_type`，宿主用 Web Audio 的缓冲音源播放已解码素材。尚不提供峰值测量、输入捕获或区域总线。延时、压缩器等未支持效果在布局导出时会产生 `AUDIO_BUS_EFFECT` 诊断。内置播放器的解码格式、自动播放权限和平台能力限制仍然有效。

生成器使用 `createBuffer`、`createBufferSource`、`createGain`、可写的声道数据以及单调的 `currentTime`。变速和自定义采样率依赖 `playbackRate`，空间声像和总线声像还要求通道拆分与合并。只用生成器时不需要文件系统、素材解码器、独立 Worklet 文件或共享内存。实际设备采用宿主的重采样算法，帧调度有别于原生音频线程。小游戏测试使用 SDK 模拟接口，真机的可用节点与延迟取决于平台版本。

导出器按功能裁剪。只使用实时生成器的项目无需手动混音器、组合流、交互音乐、总线服务或总线效果。脚本中调用 `mix_audio` 或 `begin_resample` 才会引入软件重采样器。

完成 TypeScript 构建并配置本地 Godot、Recorder 后，可以运行以下命令。Chrome 测试还需要 `compat` 中的 Playwright Core。

```powershell
npm.cmd run build
node --test tests/web-audio.test.mjs tests/web-audio-streams.test.mjs tests/web-audio-effects.test.mjs tests/playlist.test.mjs tests/bus-effects.test.mjs
python -B -X utf8 tests/web_playlist.py
python -B -X utf8 tests/web_bus_effects.py --chrome
python -B -X utf8 tests/web_audio.py --chrome
python -B -X utf8 tests/web_audio_streams.py --chrome
python -B -X utf8 tests/web_audio_effects.py --chrome
```

测试读取真实的总线、流资源和 WAV，对照 Godot 4.8 的布局、信号、缓冲、选择历史、槽位和数值。Chrome 使用 `OfflineAudioContext` 渲染非音乐测试脉冲，检查左右声道、时间、音量、静音、变速、并发和滤波输出，无需扬声器。`web_audio_streams.py --chrome` 同时执行微信、抖音和 TapTap 的真实导出包 SDK 接口测试，仅需小游戏检查时可改用 `--mini`。
