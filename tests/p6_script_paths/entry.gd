extends Node

var known: bool
var cached: bool
var spawned: Node2D
var wrapped: bool
var absent: bool

func _ready():
    known = ProjectSettings.has_setting("scenarios/start")
    var key: String = ProjectSettings.get_setting("scenarios/start", "")
    var selected: PackedScene = load(key) as PackedScene
    cached = selected == configured(key)
    var queried: String = ReadOptions.fetch("start", "")
    if not ResourceLoader.exists(queried):
        queried = "res://missing.tscn"
    wrapped = selected == configured(queried)
    absent = ReadOptions.fetch("absent", true)
    spawned = selected.instantiate() as Node2D
    add_child(spawned)

func configured(key: String) -> PackedScene:
    return ResourceLoader.load(key,"PackedScene") as PackedScene

func unknown(key: String):
    return load(key)
