extends Node3D

@export var spin_rate := 0.6
@onready var rotor: Node3D = $Rotor
@onready var lens: Camera3D = $Camera3D
var direction := 1

func _ready() -> void:
    lens.look_at(Vector3(0, 0.45, 0))
    var stone := BoxMesh.new()
    stone.size = Vector3(0.42, 0.42, 0.42)
    var paint := StandardMaterial3D.new()
    paint.albedo_color = Color("ff994f")
    stone.material = paint
    for i in 8:
        var cube := MeshInstance3D.new()
        cube.mesh = stone
        var angle := TAU * i / 8
        cube.position = Vector3(2.15 * cos(angle), 0.48, 2.15 * sin(angle))
        cube.rotation = Vector3(0.25, -angle, PI / 4)
        rotor.add_child(cube)

func _process(delta: float) -> void:
    rotor.rotate_y(direction * spin_rate * delta)

func _unhandled_input(event: InputEvent) -> void:
    if event is InputEventScreenTouch and event.pressed:
        direction = -direction
