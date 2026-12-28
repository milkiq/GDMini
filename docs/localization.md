# 游戏语言与翻译

2D 和 3D 导出都读取项目设置中已注册的语言包。浏览器使用宿主语言，小游戏使用平台 SDK 返回的语言。设置了 `internationalization/locale/test` 时优先使用该语言。每个游戏实例独立选择语言。

## 配置

1. 在 Godot 中导入 CSV，或加入 gettext 的 PO 文件。CSV 可使用 `?context` 和 `?plural` 列。
2. 在项目的国际化设置中添加生成的 `.translation` 资源或 PO 文件，并设置回退语言。只设置 POT 生成目录不会安装翻译。
3. 把键名作为标签、按钮、选项或页签的文字。运行时可在脚本中切换语言。

```gdscript
func switch_language(language: String):
    TranslationServer.set_locale(language)
    print(TranslationServer.get_loaded_locales())
    print(tr("SAVE", "verb"))
    for count in [0, 1, 2]:
        print(count, " ", tr_n("COIN", "COINS", count))
```

引擎按语言、文字和地区匹配每个键，再尝试项目回退语言。仍无译文时返回原文。复数查询优先使用导入文本中指定的规则，否则使用 Godot 的语言规则。多个包里的同名键按 Godot 的优先级查找。单词的不同含义可以用上下文区分。压缩 CSV 的运行时结构只保留单一译文，和 Godot 一样会忽略查询的上下文及复数数量。

## 运行时语言包

可以在 2D 和 3D 游戏里创建、增删和查询 `Translation`。注册同一对象两次只保留一份。取回的资源仍指向语言包，修改条目会影响下一次查询。用 `get_translations()`、`find_translations(locale, exact)` 获得的数组可以独立修改。

```gdscript
var book := Translation.new()

func install_language():
    book.locale = "fr_FR"
    book.add_message("PLAY", "Jouer", "verb")
    book.add_plural_message("APPLE", PackedStringArray(["pomme", "pommes"]))
    TranslationServer.add_translation(book)
    TranslationServer.set_locale("fr_FR")
    print(tr("PLAY", "verb"), tr_n("APPLE", "APPLES", 2))

func remove_language():
    TranslationServer.remove_translation(book)
```

键的上下文彼此独立。`get_message_list()` 将非空上下文、字符 U+0004 和键拼成一项，`get_translated_message_list()` 会列出所有译文。使用 `plural_rules_override` 可以覆盖语言的默认复数规则，清空会恢复默认。压缩 CSV 没有原键列表，需编辑时可另建普通翻译资源。运行时新增字形仍受字体覆盖范围限制。

## 自动更新界面

- 2D 的 Label、RichTextLabel、按钮、OptionButton、TabBar 和 TabContainer 会按当前译文重新测量。LineEdit 只翻译占位文字，保留用户实际输入。读取控件的 `text` 属性仍得到原始内容。
- 设置 `auto_translate_mode` 可以让整个子树继承、禁用或强制启用自动翻译。手动调用 `tr()` 和 `tr_n()` 不依赖这个开关。若需要按节点的自动翻译规则查询，请用 `atr()`。
- 2D 导出预先收集已配置的译文及各个复数形式，交给 Godot 生成字体图集。默认可在缺字时使用宿主字体。若项目用 `gdmini/ui_text` 启用严格词表，所有语言都需要字体覆盖，缺字会触发 `FONT_GLYPH`。项目自带字体应包含目标语种所需字形。
- 3D 配置下的画布标签、按钮和三维标签使用相同的语言服务与宿主字体。

## 翻译域和本地化检查

可以让一个子树使用独立的语言包。下例把菜单固定为法语，主游戏继续使用当前语言。节点默认继承父级翻译域，调用 `set_translation_domain(&"")` 可明确选择主域，调用 `set_translation_domain_inherited()` 可重新跟随父级。

```gdscript
func install_menu_language():
    var book := Translation.new()
    book.locale = "fr"
    book.add_message("PLAY", "Jouer")
    var menu := TranslationServer.get_or_add_domain(&"menu")
    menu.add_translation(book)
    menu.set_locale_override("fr")
    $Menu.set_translation_domain(&"menu")
    print($Menu.tr("PLAY"))
```

`TranslationDomain.new()` 可以创建不注册到服务器的独立域。已注册的域可查询、移除，按域设置启用状态、区域覆盖和伪本地化。移除域后，脚本先前保存的引用仍然有效。

- `pseudolocalize` 可加前后缀、重音、双元音、填充、替换字符和模拟双向文本。可跳过 `%s`、`%d` 等占位符。单侧填充上限为 1,048,576 个字符。模拟双向文本只插入方向控制字符。
- `TranslationServer` 的语言、文字和地区列表及名称来自锁定的 Godot 4.8 数据。可用 `format_number`、`parse_number`、`get_percent_sign` 转换本地数字和百分号。名称表与数字表分别按需打包。更新上游版本时可用 [生成脚本](../scripts/generate_locale_tables.py) 和该版本的 `locales.h` 重新校验。

## 边界与排查

- 压缩 CSV 导出的资源不保留原键。请让 CSV 和对应导入设置一同进入项目。导出器从 CSV 恢复键名，再从 Godot 已导入的资源读取译文。缺少源键时报告 `TRANSLATION_CATALOG`。
- 支持常见语言、文字和区域代码。尚未实现所有地区变体和完整双向文字排版。图片、音频等按语种切换的资源映射会报告 `TRANSLATION_REMAP`。
- 复数规则支持基于 `n` 的整数运算、比较、逻辑运算和条件表达式。导入时无法解析的表达式会报告 `TRANSLATION_PLURAL`。运行时设置的重载规则解析失败会回退到语言默认值，未知语言采用英语规则。

## 验证

完成 TypeScript 构建，准备好本地 Godot 与 Recorder 后运行下列命令。

```powershell
node --test tests/web-locale.test.mjs
python -B -X utf8 tests/web_locale.py
python -B -X utf8 tests/web_translations.py
python -B -X utf8 tests/web_domains.py
python -B -X utf8 tests/web_locale_names.py
```
