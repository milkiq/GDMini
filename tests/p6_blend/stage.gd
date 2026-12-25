extends Node2D

var total: int = 0

func hit(points: int):
    total += points

func shoot():
    $Tree["parameters/Shot/request"] = AnimationNodeOneShot.ONE_SHOT_REQUEST_FIRE

func set_gain(amount: float):
    $Tree.set("parameters/Layer/add_amount", amount)

func active_shot() -> bool:
    return $Tree.get("parameters/Shot/active")
