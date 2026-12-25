extends Node2D
var tick: int = 0
@onready var anchor: Node2D = $Anchor
@onready var leaf: Polygon2D = $Anchor/Leaf
func _physics_process(_delta: float):
    tick += 1
    if tick == 2:
        anchor.rotate(1.57079632679)
    if tick == 3:
        anchor.hide()
    if tick == 4:
        anchor.show()
        leaf.global_position = Vector2(68, 100)
    if tick == 5:
        leaf.visible = false
    if tick == 6:
        leaf.visible = true
        anchor.translate(Vector2(10, -10))
