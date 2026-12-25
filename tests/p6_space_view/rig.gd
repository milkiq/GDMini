extends Node2D

@onready var actor := $Actor as Node2D
@onready var marker := $Actor/Marker as Node2D
@onready var camera := $Camera as Camera2D

func freeze(value: bool) -> void:
    get_tree().paused = value

func teleport(where: Vector2) -> void:
    actor.global_position = where
    actor.reset_physics_interpolation()
    camera.reset_physics_interpolation()

func inherit_motion(mode: int) -> void:
    actor.physics_interpolation_mode = mode

func rotate_world(angle: float) -> void:
    actor.global_rotation = angle

func clamp_right(limit: int) -> void:
    camera.set_limit(SIDE_RIGHT, limit)
    camera.set_position_smoothing_enabled(false)

func sampled() -> bool:
    return get_tree().is_physics_interpolation_enabled() and marker.is_physics_interpolated_and_enabled()
