extends Node2D
func _ready():
    # Unscaled wall time is available. A nested tween is outside this profile.
    create_tween().tween_subtween(create_tween())
