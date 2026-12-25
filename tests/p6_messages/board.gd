extends Node

func locale() -> String:
    return TranslationServer.get_tool_locale()

func has_book(path: String) -> bool:
    return FileAccess.file_exists(path)

func lookup(key: String, context: String) -> String:
    var language := TranslationServer.get_tool_locale()
    var path := "res://l10n/%s.po" % language
    if not FileAccess.file_exists(path):
        return "missing"
    var book: Translation = load(path)
    return book.get_message(key, context)
