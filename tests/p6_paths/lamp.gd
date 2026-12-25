extends Node2D
@onready var bulb: Node2D = $Beacon
var starts := 0
var ends := 0
var ran := false

func _ready():
    ran = true

func present(part: String) -> bool:
    return get_node_or_null(NodePath(part)) != null

func light():
    starts += 1
    $Beacon.position = Vector2(9, 17)
    ends += 1
