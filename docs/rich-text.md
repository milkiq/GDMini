# 2D 富文本

RichTextLabel 可以使用场景文本、脚本里的 BBCode 和逐步构建的样式栈。生成游戏时，编辑器为实际出现的字号与字体组合进行排版、生成字形图集。粗体和斜体使用 Godot 默认主题的 FontVariation，也可以在主题中为对应样式指定本地 FontFile。

~~~gdscript
var label: RichTextLabel = $Description
label.bbcode_enabled = true
label.text = "[center][b][color=#ffc444]Score[/color][/b][/center]"
label.newline()
label.push_paragraph(HORIZONTAL_ALIGNMENT_RIGHT)
label.push_font_size(24)
label.push_color(Color(0.5, 1, 0.6))
label.add_text("1200")
label.pop_all()
~~~

## 排版与脚本

- [b]、[i]、[code]、[font_size=24]、[font size=24] 支持嵌套与混合字号。每一行按各字体的上伸和下伸对齐基线。内置主题的 code 字体与普通字体相同，需要等宽效果时可单独配置 mono_font。
- [color=red]、[bgcolor=#1234]、[u]、[s] 支持命名色、3 或 4 位以及 6 或 8 位十六进制颜色。下划线和删除线可指定 color 参数。保留 [wave] 与自定义 RichTextEffect 的字符效果。
- [left]、[center]、[right]、[fill]、[p] 和 [p align=center] 控制段落对齐。[br] 在段落内换行，换行符开始新段落，[lb] 与 [rb] 输出方括号。段落开始标签产生的隐式换行不会插入到解析后的字符串中。
- append_text 和 parse_bbcode 会解析 BBCode。add_text 插入字面文本，适合显示用户输入。clear 清除排版内容，脚本仍可从 text 取得先前设置的属性值。读取当前显示内容应使用 get_parsed_text。
- 可以用 push_normal、push_bold、push_italics、push_bold_italics、push_mono、push_font_size、push_color、push_bgcolor、push_underline、push_strikethrough、push_paragraph 和 newline 组合内容。用 pop、pop_all、push_context 和 pop_context 管理嵌套层次。
- 支持查询行宽、行高、行偏移、段落偏移、可见行数、段落数和字符所属行、段落。字符按 Unicode 码点计数。保持原来两种基于字符的显示进度模式。

## 范围

排版按从左到右处理。字号范围为 1 到 128 px，每个样式最多 32 种附加字体和字号组合。未预见的动态字号可以缩放现有图集，未预见的粗斜体或宿主补字会使用近似效果。移动端对未烘焙字符的支持取决于设备字体。严格词表模式需要提前提供所有动态文字。

push_paragraph 目前支持水平对齐参数。暂未实现双向文字、列表和表格、嵌入图片、URL 交互、主动滚动与文本选择。未支持的场景标签会触发 UI_BBCODE 诊断。

## 验证

~~~sh
node --test tests/web-rich-text.test.mjs
python -B -X utf8 tests/web_rich_text.py --chrome
~~~

第二项对照原版 Godot 4.8 的字符、行和段落数据，再从 Chrome 的 Canvas 2D 与 WebGL 2 检查混合字号、颜色、对齐和装饰线的实际像素。
