extends RefCounted

func accepts(v):
    return v is Translation

func encode(reader, v, loc):
    var path = v.resource_path
    if not path.begins_with("res://") or not path.ends_with(".po") or v.get_script() != null or v.resource_local_to_scene:
        reader.problem(loc, "expected a shared, project-local .po translation")
        return null
    if not reader.catalog.has(path):
        reader.identity(path)
        var pairs = []
        for entry in v.get_message_list():
            var split = entry.find(String.chr(4))
            var context = "" if split == -1 else entry.substr(0, split)
            var key = entry.substr(split + 1)
            pairs.append([context, key, str(v.get_message(key, context))])
        if pairs.size() != v.get_message_count():
            reader.problem(loc, "translation keys are not enumerable")
            return null
        reader.catalog[path] = {"kind":"Translation", "dependencies":[], "locale":v.get_locale(), "messages":pairs}
    return {"k":"Translation", "path":path}

# OptimizedTranslation discards the keys. Recover only those from the CSV
# and ask the imported resource for the actual values. This preserves the
# editor's escaping, compression, missing-column and duplicate-key behavior.
func _compressed_rows(path, translation):
    var source = path.get_basename().get_basename() + ".csv"
    var settings = ConfigFile.new()
    if not FileAccess.file_exists(source) or settings.load(source + ".import") != OK:
        return null
    var separator = int(settings.get_value("params", "delimiter", 0))
    if separator < 0 or separator > 2:
        return null
    var delimiter = [",", ";", "\t"][separator]
    var unescape = settings.get_value("params", "unescape_keys", false)
    var file = FileAccess.open(source, FileAccess.READ)
    if not file:
        return null
    file.get_csv_line(delimiter)
    var seen = {}
    var rows = []
    while not file.eof_reached():
        var line = file.get_csv_line(delimiter)
        if line.is_empty() or line[0].is_empty() or line[0].to_lower() == "?pluralrule":
            continue
        var key = line[0].c_unescape() if unescape else line[0]
        if seen.has(key):
            continue
        seen[key] = true
        var value = str(translation.get_message(key))
        if not value.is_empty():
            rows.append(["", key, [value]])
    if rows.size() != translation.get_translated_message_list().size():
        return null
    return rows

func read_catalog(paths):
    var catalogs = []
    for original in paths:
        var path = original
        if path.begins_with("uid://"):
            var id = ResourceUID.text_to_id(path)
            if not ResourceUID.has_id(id):
                return {"error":original}
            path = ResourceUID.get_id_path(id)
        if not path.begins_with("res://") or path.simplify_path() != path or not path.get_extension().to_lower() in ["po", "mo", "translation"]:
            return {"error":original}
        var value = ResourceLoader.load(path, "Translation")
        if not value is Translation or value.get_script() != null or value.resource_local_to_scene:
            return {"error":original}
        var rows = []
        var compressed = value is OptimizedTranslation
        var rules = ""
        if compressed:
            rows = _compressed_rows(path, value)
            if rows == null:
                return {"error":original}
        else:
            # Godot 4.8 stores every form under [context, source]. Asking
            # get_message() alone would silently discard all but form zero.
            var messages = value.get("messages")
            for key in messages:
                if not key is Array or key.size() != 2 or not messages[key] is Array:
                    return {"error":original}
                rows.append([str(key[0]),str(key[1]),PackedStringArray(messages[key])])
            if rows.size() != value.get_message_count():
                return {"error":original}
            rules = value.get_plural_rules_override()
            if rules.is_empty():
                rules = TranslationServer.get_plural_rules(value.get_locale())
        catalogs.append({"path":original,"locale":value.get_locale(),"rows":rows,
            "compressed":compressed,"rules":rules})
    return catalogs
