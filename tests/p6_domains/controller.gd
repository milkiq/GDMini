extends CharacterBody2D
@export var track: TravelRoute
var ticks := 0

func _physics_process(_delta: float):
    if ticks < 5:
        ticks += 1
        track.update_route()
