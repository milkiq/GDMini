extends Node2D

var hops := 0
@onready var boat: Sprite2D = $Skiff
@onready var light: Sprite2D = $Beacon
@onready var tip: Label = $Tip
@onready var chime: AudioStreamPlayer = $Chime

func hop():
    if hops >= 3:
        return
    hops += 1
    boat.position.x += 124
    if hops == 3:
        light.visible = false
        tip.text = "Two lights! Return to port."
        Voyage.stars += 1
        chime.play()

func sail():
    get_tree().change_scene_to_file("res://port.tscn")
