extends Node

func snapshot(key: String):
    var selected = load(key)
    var typed = ResourceLoader.load(key,"PackedScene")
    return [ResourceLoader.exists(key),selected == typed,typed.resource_path]

func linked(key: String):
    return ResourceLoader.exists(key)
