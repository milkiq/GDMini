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
