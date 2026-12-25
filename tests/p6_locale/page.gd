extends Node2D

var code := TranslationServer.get_locale()
var locales := TranslationServer.get_loaded_locales()
var welcome := tr("你好", "greeting")
var secondary := TranslationServer.translate("Next")
var files: PackedStringArray = ProjectSettings.get_setting(&"internationalization/locale/translations")
var untyped: Array = ProjectSettings.get_setting(&"internationalization/locale/translations")
var configured := ProjectSettings.has_setting(&"internationalization/locale/translations")

func current() -> String:
    return TranslationServer.get_locale()
