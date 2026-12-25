extends Node2D

const DESTINATION = "res://reef/lagoon.tscn"
var loading := false
var failed := false
var hops := 0
@onready var boat: Sprite2D = $Skiff
@onready var light: Sprite2D = $Beacon
@onready var tip: Label = $Tip
@onready var sail_button: Button = $Sail

func _ready():
    if Voyage.crossings > 0:
        tip.text = "Home again! Ready for one more?"

func hop():
    if hops >= 3:
        hops = 0
        boat.position = Vector2(144, 246)
        light.visible = true
    else:
        hops += 1
        boat.position.x += 124
    if hops == 3:
        light.visible = false
        Voyage.stars += 1
        tip.text = "Beacon lit! Sail to the sunset."

func sail():
    if loading:
        return
    if hops != 3 and not failed:
        tip.text = "Tap Hop to reach the beacon."
        return
    failed = false
    loading = ResourceLoader.load_threaded_request(DESTINATION, "PackedScene") == OK
    if not loading:
        retry()
    else:
        tip.text = "Setting sail..."

func retry():
    failed = true
    tip.text = "Offline. Still here. Try again!"
    sail_button.text = "Retry"

func _process(_delta: float):
    if not loading:
        return
    var status := ResourceLoader.load_threaded_get_status(DESTINATION)
    if status == ResourceLoader.THREAD_LOAD_IN_PROGRESS:
        return
    loading = false
    if status == ResourceLoader.THREAD_LOAD_LOADED:
        var scene := ResourceLoader.load_threaded_get(DESTINATION) as PackedScene
        if get_tree().change_scene_to_packed(scene) == OK:
            Voyage.crossings += 1
            return
    retry()
