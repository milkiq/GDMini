# Godot 4.8 Web 与小游戏输入

这里记录 2D 的 `TouchScreenButton` 和 2D、3D 共用的事件、动作及主窗口接口。所有样例都从普通 Godot 场景导出。引擎只接收事件、数值、向量和受限的宿主回调。DOM、微信、抖音和 TapTap 的 API 调用留在宿主层。

加速度、重力、陀螺仪、磁场和设备方向见[传感器接入](input-sensors.md)，其中列出许可、单位、前后台行为及无宿主数据时的处理。

## 触屏按钮

`TouchScreenButton` 是 `Node2D`，可放在 `CanvasLayer` 下。为按钮配置 `texture_normal`、`texture_pressed` 和项目中已有的 `action` 即可使用。下例允许一根手指滑入冲刺按钮，同时另一根手指继续控制移动。

```gdscript
extends Node2D

@onready var dash: TouchScreenButton = $HUD/Dash

func _ready() -> void:
    dash.action = &"dash"
    dash.passby_press = true
    dash.pressed.connect(on_dash)

func on_dash() -> void:
    if Input.is_action_pressed("dash"):
        print("dash")
```

- 每个按钮只追踪一个触点。第二根手指不能抢走按下状态或提前释放。不同按钮可以同时按下，重叠按钮按视口输入顺序处理。
- 默认模式从内部按下后可拖出，直到对应手指抬起或取消。`passby_press` 支持滑入、滑出和重新滑入。隐藏、暂停和窗口失焦会释放按下状态。离树时清理动作，不补发用户回调。
- 命中检测先逆变换到本地坐标。配置 `shape` 时使用 1×1 查询矩形，`shape_centered` 按正常纹理中心定位。配置 `bitmask` 时读取原生 `BitMap`。两者同时存在时，命中任意一项即有效。都没有时使用正常纹理矩形。
- 支持静态 `BitMap` 资源和运行时创建、读取、设置矩形、统计、从图像透明度建掩码。`shape_visible` 保留属性值，导出模板不绘制编辑器调试轮廓。
- `VISIBILITY_TOUCHSCREEN_ONLY` 查询当前宿主是否支持触摸。按住后切换此模式，原触点仍可释放动作。桌面鼠标需要启用项目的 `input_devices/pointing/emulate_touch_from_mouse` 或设置 `Input.emulate_touch_from_mouse` 才能用于触屏按钮。
- 动作更新先于合成的 `InputEventAction`，随后发出按钮的 `pressed` 或 `released`。按钮内部使用所在视口派发，避免把同一次操作再记成物理输入。

## 快捷键与未处理按键

2D、3D 共用 `Shortcut`、`InputEventShortcut`、`_shortcut_input` 和 `_unhandled_key_input`。事件先进入 `_input`，视口的界面处理有机会消费事件。随后，尚未处理的键盘、手柄按钮和快捷键事件进入 `_shortcut_input`，键盘事件还会进入 `_unhandled_key_input`。最后才到 `_unhandled_input`。在任一阶段调用 `get_viewport().set_input_as_handled()` 可以停止后续传递。

下面的 2D 场景在 `Panel` 下放置 `Button` 节点 `Save`。焦点位于该面板内时，按 Ctrl+K 即可触发按钮。

```gdscript
extends Node

func _ready() -> void:
    var key := InputEventKey.new()
    key.keycode = KEY_K
    key.ctrl_pressed = true
    var binding := Shortcut.new()
    binding.events = [key]
    var save: Button = $Panel/Save
    save.shortcut = binding
    save.shortcut_context = $Panel
```

- 可直接序列化场景内的快捷键资源，或在运行时更换 `events`。按键匹配会检查修饰键，`InputEventShortcut` 按资源引用匹配。事件列表不能递归包含 `InputEventShortcut`。
- 全局按钮可将 `shortcut_context` 设为 `null`。按钮忽略按键回声，`shortcut_feedback` 控制短暂的按下反馈。节点可用 `set_process_shortcut_input` 和 `set_process_unhandled_key_input` 分别开关回调。
- 宿主拦截的组合键无法保证抵达游戏。为触屏设备保留可点击的按钮，并让键盘与触摸共用同一项操作。

## 输入事件与动作

支持构造 `InputEventAction`、`InputEventKey`、`InputEventMouseButton`、`InputEventMouseMotion`、`InputEventScreenTouch`、`InputEventScreenDrag`、`InputEventJoypadButton` 和 `InputEventJoypadMotion`。保留设备、窗口、修饰键、动作索引、强度及具体事件类型的字段。

| 使用场景 | 行为 |
| --- | --- |
| 识别特定事件 | `is_action`、`is_action_pressed`、`is_action_released`、`get_action_strength`、`is_match`、`is_action_type` 和 `is_released`。取消、释放、回显、精确修饰键及手柄死区分别处理。 |
| 动作边沿 | `Input.is_action_just_pressed_by_event` 和 `is_action_just_released_by_event` 检查事件对象身份。物理帧内注入的边沿记录到下一物理帧。 |
| 动态绑定 | 支持 `InputMap` 的动作枚举、增删、死区、事件增删与查询、`get_action_description`、从项目重载及 `project_settings_loaded`。取出的事件保留引用，脚本可修改键位。描述使用英文按键名。 |
| 键盘 | 分开处理 `keycode`、`physical_keycode`、`key_label` 和 `location`。支持左右修饰键、`command_or_control_autoremap`、键帽状态查询和按键文本。 |
| 鼠标 | 支持多按键组合、侧键、取消、按键掩码、双击及滚轮。双击按 Godot Web 的同键、间隔小于 400 毫秒、距离小于 5 个窗口像素判定。滚轮按像素、行、页模式分别取绝对增量乘 0.03、0.3、1。浏览器自身的 Ctrl/Meta 缩放手势留给浏览器。 |
| 拖动 | `relative` 和 `velocity` 用视口单位，`screen_relative` 和 `screen_velocity` 用画布背板像素。速度按触点独立采样，最短窗口 100 毫秒，长于 3 秒的间隔重置估算。按宿主可用性读取压力、倾斜和反转笔尖。 |
| 触摸 | 支持多触点、取消、主触点模拟鼠标、鼠标模拟触摸，以及可读写的 `double_tap` 和 `long_press`。宿主没有提供的触摸手势不会自动推断。触点编号来自宿主，应按标识符追踪。 |
| 事件合并 | 引用 `use_accumulated_input`、对应 setter/getter 或 `flush_buffered_events` 的项目可控制合并。兼容的连续移动合并，跨触点、修饰键或按键状态变化分开派发。明确关闭合并后立即注入。未使用这些接口的既有脚本保留直接派发。 |
| 手柄 | Web 使用 W3C 标准映射，支持 `joy_connection_changed`、`is_joy_known` 和 `ignore_joypad_on_unfocused_application`。失焦不会伪造断开连接。测试使用合成快照，没有验证实体手柄。 |

### 平移和放大手势

2D 与 3D 都支持 `InputEventGesture` 类型判断。用 `InputEventPanGesture.new()` 创建平移事件，`delta` 默认为 `Vector2.ZERO`。用 `InputEventMagnifyGesture.new()` 创建放大事件，`factor` 默认为 `1.0`。两者都支持窗口、设备、位置与修饰键。脚本决定如何用这些数据移动或缩放内容。

```gdscript
func zoom_at(center: Vector2, factor: float) -> void:
    var gesture := InputEventMagnifyGesture.new()
    gesture.position = center
    gesture.factor = factor
    get_viewport().push_input(gesture, true)
```

- `Viewport.push_input(event, true)` 把视口局部事件投递一次。省略第二个参数时按窗口坐标换算。它直接进入视口，不更新全局按键状态。3D 使用主窗口的输入视口。
- 锁定的 Godot 4.8 在 `Input.parse_input_event()` 内对手势分别执行专用分发和通用分发，所以同一手势会送达两次。启用累积输入时，`Input.flush_buffered_events()` 可以立即送达。若脚本需要每次只处理一次，请使用上面的视口入口。
- `xformed_by()` 和 `make_input_local()` 只变换位置，保留平移量或缩放因子。控件按手势位置命中，无需按下鼠标。手势可以越过 `MOUSE_FILTER_STOP` 向父控件传播，调用 `accept_event()` 后停止传播和未处理输入回调。
- 原版 Web 没有自动生成这两种手势。普通滚轮继续产生鼠标按钮事件，Ctrl/Meta 加滚轮按本项目约定留给浏览器缩放。多指触摸保持独立的触点和拖动事件。小游戏宿主也不从触点距离猜测平移或捏合。

### MIDI 控制器输入

2D 与 3D 均可构造 `InputEventMIDI`，使用 `Input.parse_input_event()` 或视口输入入口投递。事件经过 `_input`，未消费时继续进入 `_unhandled_input`，不触发指针拾取或控件点击。通道编号为 0 到 15，弯音值由两个数据字节拼成 14 位数。

浏览器只有在游戏调用 `OS.open_midi_inputs()` 后才会请求 Web MIDI 输入权限。授权是异步的，未授权或浏览器没有提供接口时，`OS.get_connected_midi_inputs()` 返回空列表。按打开时的设备列表顺序设置 `event.device`。设备更换后请关闭并重新打开。

```gdscript
func enable_controller():
    OS.open_midi_inputs()

func _input(event: InputEvent):
    if event is InputEventMIDI and event.message == MIDI_MESSAGE_CONTROL_CHANGE:
        print(event.device, event.channel, event.controller_number, event.controller_value)

func _exit_tree():
    OS.close_midi_inputs()
```

当前接收设备输入，不请求 SysEx 权限，也不向硬件发送消息。小游戏没有内置 MIDI 设备桥接，可由脚本投递事件。Chrome 测试用模拟输入端口检查两条编译链的注册、接收和关闭流程，未连接实体设备。

### 窗口事件与视口事件

`Window.window_input` 接收窗口像素坐标。视口推送给 `_input` 的鼠标或触摸事件经过缩放和留黑偏移换算，具有独立的对象身份。按原版行为，鼠标的 `is_action_just_pressed_by_event` 应在窗口事件上查询。在 `_input` 内可用 `event.is_action_pressed("dash")` 判断动作匹配。键盘和 `InputEventAction` 保持原对象。

`Input.parse_input_event` 的指针位置按窗口像素解释。宿主的坐标转换只做一次。若窗口宽 800 像素、高 480 像素，将 160×120 视口等比放大 4 倍，左右各留 80 像素，窗口点 (120, 48) 对应视口点 (10, 12)。

## 主窗口、屏幕与平台

- `Window` 提供焦点、鼠标进入与离开、尺寸变化、DPI 变化及窗口输入信号。Web 监听标签页与窗口焦点、页面可见性、画布尺寸和屏幕方向变化。小游戏使用窗口变化及前后台回调。隐藏、取消和失去捕获时清理触点。恢复时重读尺寸。
- `DisplayServer` 支持一个主窗口和一个屏幕。屏幕选择器 −4 到 0 指向该屏幕，唯一窗口 ID 为 0。窗口大小及安全区是背板像素，逻辑可见范围用 `get_viewport().get_visible_rect()` 获取。安全区按 CSS 安全边距或 SDK 的 `safeArea` 换算、裁到画布内，无效时回退全画布。无法获知刷新率时返回 −1。
- Web DPI 使用 `max(96, round(96 * devicePixelRatio))`。小游戏优先采用有效的 SDK DPI，缺省按 `160 * pixelRatio` 估算。屏幕方向来自显示器方向或宽高，不读取运动传感器。
- Web 支持深色、减少动画及增强对比度偏好查询，光标形状使用标准 CSS 映射。`Input.mouse_mode` 和 `DisplayServer.mouse_set_mode` 支持显示和隐藏。没有指针锁定、限制移动区域、自定义系统光标、原生多窗口或主动全屏请求。
- `OS` 提供主界面语言、语言代码及只含首选语言的 `get_preferred_locales()`，与项目翻译设置分开。Web 可查询 `web`、`web_noextensions` 和浏览器报告的 `web_windows`、`web_macos`、`web_ios`、`web_android`、`web_linuxbsd`。标签可重叠。小游戏提供 `mobile` 及可判定的 `ios`、`android` 标签。仅向脚本传递标签，不暴露完整浏览器或设备信息。

## 验证

在仓库根目录使用已有的 Godot 4.8、Recorder、Node 和 Chrome 环境运行。浏览器测试只加载本地导出文件或由测试进程拦截并提供的资源。

```powershell
npm.cmd run build
node --test tests/web-input.test.mjs tests/platform-input.test.mjs tests/input-routing.test.mjs tests/p6_space_pointer.mjs `
  tests/p2.test.mjs tests/p4.test.mjs tests/web-ui.test.mjs tests/export2d_runtime.test.mjs tests/web-locale.test.mjs tests/web-tree.test.mjs
python -B -X utf8 tests/web_input.py --browser
python -B -X utf8 tests/web_touch.py --browser --mini
python -B -X utf8 tests/web_key_input.py
node --test tests/gestures.test.mjs
python -B -X utf8 tests/web_gestures.py
node --test tests/midi.test.mjs
python -B -X utf8 tests/web_midi.py --chrome
python -B -X utf8 tests/web_platform.py
python -B -X utf8 tests/web_browser.py
python -B -X utf8 tests/web_locale.py
python -B -X utf8 tests/export2d_storage.py --godot
```

`web_input.py` 以同一份脚本比较原版、WebGL2 和 WebGL3D，检查非法窗口、屏幕、鼠标模式，并在 Chrome 验证真实页面交互。若无头环境无法切换焦点，报告会标明合成焦点事件。`web_touch.py` 对照按钮状态、信号顺序、掩码和非法资源，检查 Chrome 双指输入与 WebGL2 实际像素。`--mini` 启动微信、抖音和 TapTap 的实际导出包，使用本地 SDK shim，未覆盖真机、开发者工具及上架审核。`export2d_storage.py --godot` 验证窗口变化时的安全区与 DPI，并用模拟接口记录震动请求。

浏览器特征、键名表、滚轮、拖动细节、光标、手柄、窗口和安全区按项目需要保留。精简包测试直接检查压缩后的宿主，确保无关的手柄查询、按键表、触摸监听、安全区探测和显示偏好查询已移除。
