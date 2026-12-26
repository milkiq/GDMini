extends Node

func linked():
    return 1

func fallback():
    return OS.get_model_name()

func guarded(target,key:String,early:bool):
    if early:
        return 7
    if target.has_method(key):
        return 11
    return fallback()

func guarded_format(target):
    if target.get_script() and target.get_script().resource_path.ends_with(".unlinked"):
        return fallback()
    return 9

func matching_format(target):
    if target.get_script() and target.get_script().resource_path.ends_with(".gd"):
        return fallback()
    return 9

func literal(target):
    if target.has_method("linked"):
        return 1
    return fallback()

func shortcut(target,key:String,test:bool):
    if test and target.has_method(key):
        return 2
    return fallback()

func nested(target,key:String,test:bool):
    if test:
        if target.has_method(key):
            return 3
    return fallback()

func no_return(target,key:String):
    if target.has_method(key):
        linked()
    return fallback()

func membership(target:Node):
    if "nonexistent_field" in target:
        return 0
    return 4
