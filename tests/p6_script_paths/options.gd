class_name ReadOptions
extends RefCounted

static func fetch(key: String, fallback):
    if ProjectSettings.has_setting("scenarios/%s" % key):
        return ProjectSettings.get_setting("scenarios/%s" % key)
    else:
        return fallback
