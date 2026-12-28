# 2D 颜色选择器

Godot 4.8 项目可以在场景里放置 `ColorPicker`、`ColorPickerButton`，也可以在脚本里用 `.new()` 创建。两者沿用 `VBoxContainer` 和 `Button` 的布局、主题与可见性规则。导出器读取场景属性、连接信号，并为内部标签、颜色数值和十六进制输入准备字形。

```gdscript
extends Control

func _ready():
    var button: ColorPickerButton = $ColorPickerButton
    button.color = Color(0.25, 0.5, 0.75, 0.8)
    button.color_changed.connect(apply_tint)
    var picker := button.get_picker()
    picker.deferred_mode = true
    picker.color_mode = ColorPicker.MODE_HSV
    picker.picker_shape = ColorPicker.SHAPE_VHS_CIRCLE
    picker.add_preset(Color.RED)
    picker.add_preset(Color.BLUE)

func apply_tint(value: Color):
    $Preview.modulate = value
```

## 控件与信号

| 操作 | 行为 |
| --- | --- |
| 设置颜色 | `color`、`set_pick_color()`、`get_pick_color()` 读写同一颜色。脚本赋值保持静默。按钮向已创建的选择器同步颜色、`edit_alpha` 和 `edit_intensity`，反向同步通过选择器的 `color_changed` 完成 |
| 打开按钮 | 首次点击、`get_picker()` 或 `get_popup()` 创建同一组选择器和内嵌 `PopupPanel`，发出一次 `picker_created`。面板显示原色和当前颜色，点击原色可还原。外部点击或 `hide()` 关闭，Esc 还原打开时的颜色。关闭时先发出 `popup_closed` 再释放按钮 |
| 选色与输入 | 支持 RGB、HSV、Linear、OKHSL 四种模式。可以拖动色域、色条、分量、强度和透明度滑块，输入数值、十六进制颜色、颜色名或简单的 `Color(r, g, b[, a])` 字面量。隐藏透明度编辑时输入颜色会保留原透明度 |
| 色域 | 支持 HSV 矩形、色轮、VHS 圆盘、OKHSL 圆盘、无色域、OK HS 矩形和 OK HL 矩形。可通过 `picker_shape` 切换，也可点击预览右侧图标循环切换可见形状 |
| 拖动与提交 | 默认色域在按下、拖动和释放时发出 `color_changed`，滑块在值变化时发出。开启 `deferred_mode` 后拖动中仍可读到实时颜色，释放时才通知。支持鼠标、触摸及聚焦后的方向键 |
| 色板 | `add_preset()`、`erase_preset()` 静默修改色板。重复添加将已有颜色移到末尾。展开 Swatches 后用加号添加或右键删除才发出 `preset_added`、`preset_removed`。关闭 `can_add_swatches` 后仍能选择已有颜色，也可脚本修改 |
| 最近颜色 | `add_recent_preset()`、`erase_recent_preset()` 维护最多九个颜色。重新添加当前未选中的已有颜色会选中它、移到末尾并发出 `color_changed`。两种预设的 getter 都返回独立的 `PackedColorArray`，最近颜色按从旧到新返回，界面最新在前 |

`sampler_visible`、`color_modes_visible`、`sliders_visible`、`hex_visible`、`presets_visible` 分别控制预览、模式、滑块、输入和色板区。默认主题下完整面板的最小尺寸为 298 × 607。支持 `margin`、`sv_width`、`sv_height`、`h_width`、`label_width`、`center_slider_grabbers` 等常量。普通选择器遵守祖先的 `clip_contents`，面板在当前视口上层绘制，空间不足时等比缩小并按相同比例处理输入。

## 范围

- 色域在游戏内生成渐变纹理，Canvas2D 和 WebGL2 共用绘制命令。纹理按参数复用，分辨率有上限。内部控件树、系统主题图标、色板菜单、焦点顺序和像素细节与桌面版有差异。
- 新进入场景树的空色板从当前游戏的色板缓存初始化。已挂载实例各自维护色板，最近颜色仅属于当前选择器。没有编辑器跨进程持久化、调色板文件读写或色块拖放。
- 预览区不读取屏幕或其他应用的像素。未实现系统吸管、任意表达式求值、桌面原生窗口和独立 `PopupPanel` 场景节点。实际小游戏设备的软键盘行为仍取决于宿主。

## 聚焦验证

使用项目现有的 Godot 4.8、导出器和已编译的 `dist` 运行以下任一命令。第二条还需要 Chrome 和 `compat` 下的 Playwright Core。

```powershell
python -B -X utf8 tests/web_color_picker.py
python -B -X utf8 tests/web_color_picker.py --chrome
```

同一小场景对照原版 Godot 和导出模块的构造、复制、属性、预设顺序、拖动中间值、信号顺序、布局和弹窗。额外检查非法场景属性、未使用模块的裁剪、触摸和键盘输入。浏览器模式分别采样两个渲染器的渐变、父控件裁剪边界、按钮和弹窗。
