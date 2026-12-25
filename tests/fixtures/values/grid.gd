extends Node2D

const SCREEN := Rect2(-1.5, 0, 5, 8)
const BLOCK := Rect2i(-3, -2, 4, 8)
const BASE := Color(0.3, 0.7, 0.1, 0.9)

var coords := Vector2i(2, 1)
var shade := BASE
var bounds := BLOCK
var visible_rect := SCREEN
var exact := false

func _ready():
    coords = 2 * coords + BLOCK.position
    coords.y = 3
    bounds = Rect2i(coords, BLOCK.size)
    shade.a = 0.125
    position = Vector2(bounds.end - coords) * 0.5
    visible_rect = Rect2(position.x, SCREEN.position.y, SCREEN.size.x, position.y)
    exact = coords == Vector2i(1, 3)

func update_values(dx: int, strength: float):
    coords = Vector2i(dx, -dx) + coords
    position = coords * strength
    shade = Color(strength, BASE.g, BASE.b)
    exact = shade != BASE
