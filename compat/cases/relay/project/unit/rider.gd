extends "res://unit/base.gd"

func _ready():
    super._ready()
    Session.award(weight)

func _physics_process(_delta: float):
    translate(Vector2(pace, 0))
