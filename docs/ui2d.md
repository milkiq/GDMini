# 2D 表单、进度与自动布局

面向 Godot 4.8 的 2D 游戏。场景内的节点和脚本中直接调用的构造器都会参与链接。固定导出的游戏按使用情况引入字体、焦点导航、滚轮和系统键盘适配器。

| 场景 | 可用节点与行为 |
| --- | --- |
| 玩家昵称、搜索、房间号 | `LineEdit` 支持占位文本、光标、水平滚动、选择、替换、删除、长度上限、清空按钮、只读和密码显示 |
| 聊天草稿、留言、关卡说明 | `TextEdit` 支持多行输入、跨行选择替换、撤销重做、搜索、自动折行、滚动条、当前行高亮、占位文本和只读模式 |
| 设置界面 | `CheckBox`、`CheckButton` 沿用按钮的点击、禁用、键盘确认和切换信号。普通按钮可以设置图标、图标对齐和缩放 |
| 帮助页、重置链接 | `LinkButton` 支持按钮信号、悬停光标、下划线、文字省略和由宿主打开链接 |
| 数量、重量、价格 | `SpinBox` 支持输入数字或算式、箭头步进、长按、拖动、滚轮和带单位的格式化显示 |
| 音量、灵敏度 | `HSlider`、`VSlider` 支持鼠标、单指拖动、方向键、滚轮、刻度及拖动起止信号 |
| 生命值、加载状态 | `ProgressBar` 支持四向填充、百分比、循环指示。`Range` 支持步长、页长、取整、比例、无信号赋值、共享与解除共享 |
| 菜单、道具格、标签 | `GridContainer`、`CenterContainer`、`AspectRatioContainer`、`FlowContainer`、`HFlowContainer`、`VFlowContainer`、`HSeparator`、`VSeparator` 支持重新排布、最小尺寸、可见性及伸缩标志 |
| 可调整的面板 | `SplitContainer`、`HSplitContainer`、`VSplitContainer` 支持多区分隔、伸缩比、拖动和触屏手柄 |
| 分类设置 | `FoldableContainer` 支持顶部或底部标题、标题栏控件和键盘确认。多个面板可通过 `FoldableGroup` 互斥展开 |
| 界面边界 | `ReferenceRect` 可在游戏运行期间显示带颜色和线宽的矩形边框 |
| 道具列表、关卡选择 | `ScrollContainer` 支持滚轮、Shift 换轴、触摸拖动、惯性、裁剪、跟随焦点和 `ensure_control_visible`。内置及独立的 `HScrollBar`、`VScrollBar` 都可通过 `Range` 的值和信号控制 |
| 分页菜单 | `TabContainer` 在直接子控件之间切换，`TabBar` 可独立使用。支持增删、改名、图标、隐藏、禁用、方向键和切换信号 |
| 选项列表 | `OptionButton` 支持弹出选择、键盘和点击、禁用项、分隔线、图标、ID、元数据和 `item_selected` 信号 |
| 操作菜单、右键菜单 | `MenuButton.get_popup()` 和 `OptionButton.get_popup()` 返回同一按钮持有的 `PopupMenu`。也能单独创建菜单、设置快捷键和子菜单，或用鼠标、键盘和触摸选择条目 |
| 目录、技能树 | `Tree` 与 `TreeItem` 支持多列、节点增删和移动、折叠、单元格和整行选择、多选、勾选传播、图标、按钮与滚动 |
| 背包、好友列表 | `ItemList` 支持单选、Ctrl / Shift 多选、逐项切换、键盘查找、双击激活、右键选中、滚轮和单指拖动。可按宽度分栏、自动调整尺寸、修改前景与背景色、裁剪及缩放图标 |

## 分隔与折叠面板

用 Godot 4.8 打开[工作区示例](../tests/web_ui_containers/project.godot)，拖动上方三列之间的分隔条，再点击下方的 Tools 和 Options。两个面板共用一个 `FoldableGroup`。Options 的标题在底部，Tools 的标题栏有一个独立色块。

```gdscript
func _ready():
    var columns: HSplitContainer = $Columns
    columns.split_offsets = PackedInt32Array([124, 328])
    columns.touch_dragger_enabled = true
    columns.drag_ended.connect(_save_columns)

func _save_columns():
    var columns: HSplitContainer = $Columns
    print(columns.get_split_offsets())
```

每两个相邻的可见子控件之间有一个分隔条。`split_offset` 读写第一条，`split_offsets` 按顺序保存各条相对于自动布局位置的偏移。启用 `SIZE_EXPAND` 后，自动位置由伸缩比和可用尺寸决定。窗口缩小时，容器会限制实际位置，同时保留请求的偏移。调用 `clamp_split_offset(1)` 可优先保证第二条的位置，并把受限后的偏移写回数组。

- 拖动时依次发出 `drag_started`、`dragged(offset)`、`drag_ended`。需要保存多列布局时，读取整个偏移数组。可用 `get_drag_area_controls()` 获取内部拖动区域。
- `dragging_enabled = false` 锁定当前布局。`collapsed = true` 暂时忽略偏移并隐藏分隔条。`DRAGGER_HIDDEN_COLLAPSED` 取消占位间距，仍可通过最小抓取区域拖动。
- `SplitContainer.vertical` 可在运行时切换方向。H、V 两个子类的方向固定。相邻的横纵嵌套容器都开启 `drag_nested_intersections` 后，可以在交点同时拖动两条分隔线。

`FoldableContainer` 在下一次布局时更新内容子控件的可见性。展开时会重新显示这些子控件。通过 `add_title_bar_control()` 加入的控件移到内部标题栏，折叠后仍可使用。`folded` 直接赋值不会发出 `folding_changed`。点击标题、键盘确认、调用 `fold()` 或 `expand()` 时，信号会报告操作后的实际状态，即使分组规则阻止了这次折叠。默认每组保留一个展开项，设置 `allow_folding_all = true` 后可以全部折叠。

`ReferenceRect.editor_only` 默认为真。要在游戏中显示边框，请设为假，再设置 `border_color` 和 `border_width`。用于覆盖其他控件的参考框可设置 `mouse_filter = Control.MOUSE_FILTER_IGNORE`，让下方控件接收输入。

目前采用从左到右的布局，嵌套交点按与坐标轴对齐的相邻区域命中。抓手和折叠箭头使用内置几何绘制，暂不加载自定义图标或主题音效。标题语言和文字方向可读写，字形与排版受导出字体能力限制。编辑器的拖动区域高亮不参与导出。运行 `python tests/web_ui_containers.py` 可对照原版与导出模块的尺寸、事件顺序和动态布局。

## 链接与数字输入

用 Godot 4.8 打开[包裹重量示例](../tests/web_ui_link_spin/project.godot)。在输入框键入 `2 + 3`，按 Enter 后会显示 `5.00 kg`。点击右上角的 Reset 链接会恢复为 `12.00 kg`。示例把 `LinkButton.pressed` 接到场景脚本，留空 `uri`，因此不会打开外部页面。

```gdscript
func _ready():
    var weight: SpinBox = $Weight
    weight.step = 0.25
    weight.custom_arrow_step = 5
    weight.custom_arrow_round = true
    weight.format = "%.2f kg"
    var reset: LinkButton = $Reset
    reset.underline = LinkButton.UNDERLINE_MODE_ON_HOVER
```

`LinkButton` 支持始终、悬停时和从不显示下划线。默认光标为手形，禁用后 `get_cursor_shape()` 返回箭头。普通控件也能通过 `mouse_default_cursor_shape` 或 `set_default_cursor_shape()` 指定光标。单行文字沿用 `Label` 的省略规则，`ellipsis_char` 取首个码点。文字方向、语言和结构化双向文本设置可读写，动态排版仍受导出字体和现有文本布局能力限制。

浏览器宿主只尝试打开 HTTP、HTTPS 和 mailto 链接，会跳过带用户名或密码的地址，并受用户激活状态和弹窗策略限制。小游戏或自定义宿主可提供 `openURI(uri)` 回调。没有回调时，按钮仍会发出 `pressed` 信号。

`SpinBox` 沿用 `Range` 的上下限、步长和 `value_changed` 信号。上例允许输入四分之一公斤，箭头按五公斤对齐，从 12 向上调到 15，向下调到 10。长按箭头连续调整，右键跳到上下限，编辑期间滚轮按 `step` 调整。可以从箭头处上下拖动，拖动范围受画布可接收的指针事件限制。箭头以几何图形绘制，支持主题颜色、间距和背景，暂不加载自定义箭头图标。

`get_line_edit()` 返回内部编辑框。脚本写入其 `text` 后调用 `apply()` 提交，也可启用 `update_on_text_changed` 随输入更新。未设置 `format` 时可使用 `prefix` 和 `suffix`。设置 `format` 后以单个占位符格式化，例如 `%s kg` 或 `%.2f kg`。复数格式配合 `plural_format` 和 `format_auto_translate_mode` 使用。

算式支持括号、四则运算、整数取余、幂、`PI`、`TAU` 和 `sqrt`、`pow`、`clamp` 等常用数值函数。`7/2` 得到 3，`7.0/2` 得到 3.5，随后按步长取值。解析器限制输入长度为 1024 个 UTF-16 单元，递归深度为 48，不能调用游戏脚本或访问宿主对象。解析失败时保留原数值。

可运行 `python tests/web_ui_link_spin.py` 对照原版和导出模块的尺寸、数值与鼠标操作。测试使用回调记录外链，不访问网络。

## 锚点、焦点与主题

`Control` 支持 16 个锚点预设、4 种尺寸策略、按边设置锚点和偏移、按尺寸比例确定枢轴，以及当前控件的 `custom_maximum_size`。直接写 `anchor_left` 等属性会保留偏移。调用 `set_anchor()` 时默认调整偏移以保留原有位置，可用第三个参数切换。自适应列表常用 `set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)` 铺满父节点。

键盘方向键会优先查找指定的焦点邻居，再按控件矩形的相对方向和距离寻找目标。Tab 顺序由控件树和显式焦点路径共同决定。可通过父节点的 `focus_behavior_recursive` 和 `mouse_behavior_recursive` 暂停整组控件的操作。子控件可显式重新启用。

颜色、字号和整数间距等可查询、覆盖和移除。移除某项覆盖会还原已导出的上级主题值或内置值。`begin_bulk_theme_override()` 与 `end_bulk_theme_override()` 之间的修改合并成一次主题变化通知。

可以给父控件分配共享的 `Theme`，也可以在脚本中用 `Theme.new()` 创建。支持原生主题中的颜色、整数常量、字号、平面、空白、纹理和线条样式框，以及类型变体、默认字号与缩放。查找时先看控件的本地覆盖，再查最近的主题及其类型变体，最后向上级主题和内置样式回退。

```gdscript
func _ready():
    var skin := Theme.new()
    skin.set_color("font_color", "Label", Color(0.95, 0.95, 1))
    skin.set_constant("margin_left", "MarginContainer", 12)
    skin.set_type_variation("Title", "Label")
    skin.set_font_size("font_size", "Title", 20)
    var title: Label = $Title
    title.theme_type_variation = "Title"
    theme = skin
```

赋值 `theme` 会立即刷新子控件。修改已挂载的主题资源会先发出资源的 `changed`，随后通过消息队列刷新控件并发出 `theme_changed`。默认字号和默认缩放的专用方法可立即读到新值。运行时主题不加载字体文件、声音或图标槽。严格词表模式下动态更改字号会缩放已烘焙的字形。

## 一个昵称与音量面板

在同一个 `Control` 下放置 `Name`（`LineEdit`）、`Level`（`HSlider`）和 `Meter`（`ProgressBar`）。移动滑块时会同时更新进度条，两个节点共享范围设置，包括步长和上下限。

```gdscript
extends Control

func _ready():
    var name_edit: LineEdit = $Name
    name_edit.placeholder_text = "玩家昵称"
    name_edit.max_length = 12
    name_edit.text_submitted.connect(_on_name)
    var level: HSlider = $Level
    var meter: ProgressBar = $Meter
    level.share(meter)
    level.value = 50.0

func _on_name(value: String):
    print("玩家 ", value)
```

直接设置 `text` 不会发出用户编辑信号。交互输入可以监听 `text_changed`、`text_change_rejected` 和 `text_submitted`。选区和长度按 Unicode 码点计算，浏览器适配器负责转换 DOM 的 UTF-16 偏移。Tab 和 Shift+Tab 在同一组控件之间移动焦点，也可指定焦点路径。

## 多行编辑

给 `TextEdit.text` 赋值会立即发出 `text_set`。插入、删除和撤销会同步发出 `lines_edited_from`，并在消息队列中合并 `text_changed` 与 `caret_changed`。这些信号的签名与单行控件不同。`TextEdit.text_changed` 不带参数，回调可读取当前文本。

```gdscript
func _ready():
    var draft: TextEdit = $Draft
    draft.wrap_mode = TextEdit.LINE_WRAPPING_BOUNDARY
    draft.text = "标题\n说明"
    draft.select(1, 0, 1, 2)
    draft.insert_text_at_caret("第一行\n第二行")
    draft.adjust_viewport_to_caret()
```

软换行只改变绘制的行数。`get_line_count()` 统计原文行数，`get_total_visible_line_count()` 包括折行。`begin_complex_operation()` 和 `end_complex_operation()` 可把多次修改合并为一次撤销。运行时保留最近 64 组撤销记录。当前范围为单光标，未覆盖语法着色、侧栏、缩略图和多光标操作。

## 说明文字和逐字显示

`Label.autowrap_mode` 可选择任意位置、按词或智能按词换行。容器重新分配宽度、父控件锚点移动或样式框边距变化时，文本会重新计算换行。通过 `clip_text`、`text_overrun_behavior`、`ellipsis_char`、`lines_skipped` 和 `max_lines_visible` 控制限高、裁剪与省略。普通标签和富文本标签都支持 `normal` 与 `focus` 样式框。

```gdscript
func start_dialog():
    var caption: Label = $Caption
    caption.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
    caption.visible_characters_behavior = TextServer.VC_CHARS_AFTER_SHAPING
    caption.visible_characters = 0

func reveal_next():
    var caption: Label = $Caption
    caption.visible_characters += 1
```

按字符显示时采用 Unicode 码点计数。默认模式在排版前截取可见文字，行数会跟着变化。示例在排版后隐藏字符，整段文字的位置保持稳定。也可设置 `visible_ratio` 按比例显示。字形模式使用已烘焙的字形序列。当前支持从左到右的排版，未覆盖复杂脚本的分词、双向重排和自动缩放字号。

## 共用标签样式

给多个 `Label` 指定同一份 `LabelSettings`，修改资源后，所有使用它的标签都会重新排版。将 `label_settings` 设为 `null` 可恢复控件的主题样式。若只想改变某一项，先用 `duplicate()` 复制资源。

```gdscript
func _ready():
    var title: Label = $Title
    var score: Label = $Score
    var style := LabelSettings.new()
    style.font_color = Color(1, 0.8, 0)
    style.outline_size = 2
    style.outline_color = Color(0, 0, 0)
    style.add_stacked_shadow()
    style.set_stacked_shadow_offset(0, Vector2(2, 3))
    style.set_stacked_shadow_color(0, Color(0, 0, 0, 0.5))
    title.label_settings = style
    score.label_settings = style
```

场景内或 `.tres` 中保存的资源支持项目内的 `FontFile`、1 至 128 像素的字号、行距、段距、描边和阴影。叠加描边从内向外累加宽度，导出时累计宽度上限为 32 像素。导出器会用 Godot 生成相应的字形及描边遮罩。脚本临时指定未烘焙的字号时，普通导出使用宿主字体，严格词表模式缩放既有字形。临时指定的描边宽度若没有对应遮罩，会用多次偏移绘制近似效果。

## 按钮组与透明区域命中

给多个勾选框或启用了 `toggle_mode` 的按钮指定同一个 `ButtonGroup`，即可在组内互斥。场景内的按钮组默认随场景实例独立创建。在编辑器关闭资源的 `resource_local_to_scene` 后，多个实例会共享选择状态。调用 `set_pressed_no_signal()` 可单独改写某个按钮的状态，此调用也会跳过其他组员的取消选中。

```gdscript
func _ready():
    var choices := ButtonGroup.new()
    choices.allow_unpress = true
    var first: CheckBox = $Small
    var second: CheckBox = $Large
    first.button_group = choices
    second.button_group = choices
    choices.pressed.connect(on_choice)

func on_choice(button: BaseButton):
    print(button.name, " ", button.button_pressed)
```

`button_mask` 可限制接受的鼠标键。拖出按钮后，`keep_pressed_outside` 可维持按下外观，在外部松开仍会取消点击。`TextureButton` 使用 `texture_focused` 绘制键盘焦点层。可将 `BitMap` 设置为 `texture_click_mask`，透明孔位的点击会落到后方控件。运行时调用 `set_bit()` 后，下一次命中测试立即使用新值。

## 确认和取消对话框

在场景中添加 `AcceptDialog` 或 `ConfirmationDialog`，也可以用脚本创建后加入场景树。前者自带确认按钮，后者另有取消按钮。调用 `popup_centered()` 居中显示，调用 `popup(Rect2i(...))` 指定客户区位置和尺寸。普通的 `show()` 与 `hide()` 只切换可见性。可运行的 [离开房间示例](../tests/web_dialogs/view.gd) 展示了自定义按钮、隐藏按钮和重复弹出。

```gdscript
func _ready():
    var dialog := ConfirmationDialog.new()
    add_child(dialog)
    dialog.title = "Leave room?"
    dialog.dialog_text = "There are unsaved changes."
    dialog.ok_button_text = "Leave"
    dialog.cancel_button_text = "Stay"
    dialog.confirmed.connect(on_leave)
    dialog.canceled.connect(on_stay)
    dialog.popup_centered(Vector2i(320, 150))

func on_leave():
    print("Leaving")

func on_stay():
    print("Staying")
```

- 默认 `exclusive = true`。弹窗显示时，鼠标、触屏和键盘事件由窗口内的视口接收，背景控件及背景脚本的 `_input()` 不会收到这些事件。背景控件保留原焦点，窗口内的焦点交给确认按钮。全局 `Input` 轮询仍反映实际按键状态。
- 可通过 `get_label()`、`get_ok_button()`、`get_cancel_button()` 调整内置控件。直接加入窗口的普通 `Control` 与消息标签共用内容区域。若需排列多个输入框，可将它们放进一个容器，清空 `dialog_text`，再用 `register_text_enter(line_edit)` 把提交绑定到确认按钮。禁用确认按钮时提交无效。
- 默认确认会先隐藏，再发出 `confirmed`。将 `dialog_hide_on_ok` 关闭可保留窗口。取消按钮和 `ui_close_dialog` 动作先发出 `canceled`，再延迟隐藏。关闭 `dialog_close_on_escape` 可忽略该动作。标题栏关闭按钮还会在取消后发出 `close_requested`。
- `add_button("Save", true, "save")` 在右侧添加按钮，点击后发出 `custom_action("save")`。用 `remove_button(button)` 移除后，脚本可以继续使用这个按钮。若不再需要它，可调用 `queue_free()`。
- 当前窗口嵌在父视口上，支持标题栏拖动、关闭和内容区裁剪。默认按从左到右的顺序排列取消与确认按钮。原生桌面窗口、平台专属装饰、拖动边缘缩放、独立多屏定位及窗口主题的完整继承尚未覆盖。标题栏和边框按内置尺寸绘制。

## 运行时样式框

`StyleBoxFlat` 支持背景色、边框色、四侧内外边距、独立边框宽度、每角半径、圆角细分、抗锯齿开关和空心绘制。`StyleBoxEmpty` 只提供内容边距。设置负内容边距后，平面样式框会使用对应边框宽度。外扩只改变绘制范围。

```gdscript
func highlight():
    var card: PanelContainer = $Card
    var style := StyleBoxFlat.new()
    style.bg_color = Color(0.15, 0.25, 0.45)
    style.set_content_margin_all(8)
    style.set_corner_radius_all(12)
    style.border_width_left = 3
    card.add_theme_stylebox_override("panel", style)
    style.content_margin_top = 12
```

场景中已指定的资源可通过 `get_theme_stylebox()` 取得。多个控件共用同一个样式时，修改颜色或边距会一起更新。需要单独调整一个控件时先复制样式，再调用 `add_theme_stylebox_override()`。移除本地覆盖后会恢复继承的样式。默认内置样式按查询控件缓存，修改某个内置样式不会改动全项目的默认主题。暂不支持样式框阴影、倾斜、边框渐变和自定义抗锯齿宽度。场景中可导出的边框宽度和圆角半径为 0 至 1024。

### 纹理和线条样式

给 `StyleBoxTexture` 指定一张纹理后，设置四个 `texture_margin_*` 划分九宫格。内容边距为负时使用对应的切片宽度。要让边框伸出控件，又保持原有布局，可以用 `expand_margin_*`。以下示例在保留四角的同时横向平铺、纵向调整为整数个重复单元。

```gdscript
func _ready():
    var frame := StyleBoxTexture.new()
    frame.texture = preload("res://panel.png")
    frame.region_rect = Rect2(0, 0, 32, 32)
    frame.set_texture_margin_all(6)
    frame.axis_stretch_horizontal = StyleBoxTexture.AXIS_STRETCH_MODE_TILE
    frame.axis_stretch_vertical = StyleBoxTexture.AXIS_STRETCH_MODE_TILE_FIT
    frame.draw_center = false
    $Card.add_theme_stylebox_override("panel", frame)

    var rule := StyleBoxLine.new()
    rule.color = Color(0.5, 0.6, 0.8)
    rule.thickness = 3
    rule.grow_begin = 2
    rule.grow_end = 2
    $HSeparator.add_theme_stylebox_override("separator", rule)
```

- 默认的 `AXIS_STRETCH_MODE_STRETCH` 拉伸中段。`TILE` 在末端裁掉不足一格的部分，`TILE_FIT` 将中段均分为最接近的非零整数个重复单元。`draw_center = false` 只略过中心区域。
- `region_rect` 留空时使用整张纹理。使用 `AtlasTexture` 时，区域坐标相对图集子图。越界部分会裁去，避免显示相邻图块。建议保留正尺寸的中心纹理再使用平铺模式。单次九宫格绘制最多产生 65,536 个图块。
- `StyleBoxLine` 默认水平绘制，设置 `vertical = true` 可用于竖向分隔线。线上下或左右两侧的默认内容边距各为粗细的一半。`grow_begin` 和 `grow_end` 沿线延伸两端。分隔控件沿厚度方向的最小尺寸由主题常量 `separation` 控制。
- 在 `_draw()` 中也可调用 `draw_style_box(frame, rect)`。脚本修改样式后调用 `queue_redraw()` 刷新已记录的绘制命令。控件主题会自动监听样式的 `changed` 信号。
- 仅使用静态样式时，导出器可直接保留线条参数和普通面板的九宫格数据。脚本查询或更改样式、带外扩的纹理样式，以及其他需要资源身份的场景会保留相应资源。

## 输入与兼容边界

- 浏览器在编辑期间为 `LineEdit` 创建原生输入框，为 `TextEdit` 创建 `textarea`，利用系统输入法、选择与剪贴板。游戏画面由 Canvas2D 或 WebGL2 绘制。组合输入在提交后更新画面。失去焦点会清理原生输入框。
- 小游戏使用宿主提供的 `showKeyboard`、`onKeyboardInput`、`onKeyboardConfirm` 和 `onKeyboardComplete`。宿主只返回完整文本时，光标落在末尾。没有对应系统接口时可由嵌入方提供 `display.textInput`。通用小游戏键盘无法保证密码遮挡，因此密码字段不会传给该接口。密码显示只遮挡画面，脚本仍能读取文本。
- 默认允许未烘焙字符使用宿主字体。开启严格词表后，需事先提供所有可能出现的字符。复杂文字的双向排版、按字素簇移动光标、输入法预编辑绘制和右键菜单尚未覆盖。
- 布局使用从左到右的方向和合并最小尺寸。尚未覆盖跨容器传递最大尺寸、自定义期望尺寸或完整的字体与图标继承。勾选标记、开关和滑块手柄使用内置图形，未导入逐状态主题图标。百分比使用阿拉伯数字。
- 滚动内容通常由一个 `VBoxContainer` 或 `GridContainer` 包裹。内容的合并最小尺寸超过可视区域后才能滚动。手指拖过死区时会取消原按钮的按下状态。脚本可通过 `get_v_scroll_bar()`、`get_h_scroll_bar()` 或 `get_tab_bar()` 取得内部控件。内部装饰节点的层次与数量可能与 Godot 不同。
- 菜单绘制在当前视口的最上层，可以超出父控件的裁剪区域。独立的 `PopupMenu` 加入场景树后可调用 `popup()` 或 `popup_centered()`。弹层按视口可用空间定位和滚动，尺寸、阴影与桌面原生窗口可能有差异。暂不支持系统菜单、搜索栏和提示窗口。导出器会检查场景中 `MenuButton` 的 `popup/item_N/*` 和 `PopupMenu` 的 `item_N/*` 字段。
- 菜单项的 ID 和索引是两个值。激活时先按 `hide_on_*` 设置关闭弹层，再依次发出 `id_pressed` 和 `index_pressed`。勾选状态由脚本更新，例如在 `index_pressed` 回调里调用 `toggle_item_checked(index)`。只使用普通下拉选项时，构建不会因为 `OptionButton` 自动引入完整菜单。
- 用 `Tree.create_item()` 创建根节点，再用 `root.create_child()` 添加子项。树项由控件管理，可直接保存在变量中，不能作为场景节点添加。需要隐藏根行时设置 `hide_root`。多选模式下调用 `item.select(column, false)` 能保留原光标和其他选区。用户编辑勾选框会发出 `item_edited`，可通过 `get_edited()` 和 `get_edited_column()` 取回单元格，再显式调用 `propagate_check(column)`。
- 树控件采用单行文字。数值范围支持步进调整，枚举范围点击后依次切换。暂不支持原版文本与数值编辑弹窗、自定义绘制、逐项字体与双向排版、悬浮提示窗口、粘性标题和拖放。`get_drop_section_at_position()` 可查询落点区域。
- `ItemList` 每项使用一行文字，长文本显示省略号。可用 `get_selected_items()` 读取选中项，使用 `get_item_at_position(point, true)` 精确命中。调用 `select()` 不发出交互信号，需滚动到选中项时再调用 `ensure_current_is_visible()`。提示文字可读写，暂不绘制提示窗口。未支持逐项语言、双向排版、滚动提示纹理和多行条目。

## 验证

完成 TypeScript 构建并准备好本地 Godot 与 Recorder 后，从仓库根目录运行以下命令。

```powershell
node --test tests/web-ui.test.mjs
python -B -X utf8 tests/web_ui_layout.py
python -B -X utf8 tests/web_ui.py --chrome
python -B -X utf8 tests/web_ui_menus.py --chrome
python -B -X utf8 tests/web_ui_tree_menu.py
python -B -X utf8 tests/web_control.py --chrome
python -B -X utf8 tests/web_item_list.py --chrome
python -B -X utf8 tests/web_text_edit.py --chrome
python -B -X utf8 tests/web_button_group.py --chrome
python -B -X utf8 tests/web_stylebox.py --chrome
python -B -X utf8 tests/web_stylebox_extra.py --chrome
python -B -X utf8 tests/web_dialogs.py
python -B -X utf8 tests/web_label.py --chrome
python -B -X utf8 tests/web_label_settings.py --chrome
python -B -X utf8 tests/web_theme.py --chrome
```

布局测试逐项对照原版 Godot 的最小尺寸、子控件位置与尺寸。表单和菜单测试对照编辑、信号顺序、拖动、勾选、滚动、分页、选项数据与脚本构造器。可选的 `--chrome` 需要 Chrome 和 `compat` 下的 Playwright Core，覆盖真实浏览器的输入、选择、提交、滚轮以及触摸事件。小游戏键盘使用 SDK 模拟器测试，实际机型仍需单独验证。
