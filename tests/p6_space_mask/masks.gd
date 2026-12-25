extends Node2D

@onready var silhouette: TextureRect = $Window/Silhouette
@onready var slide: TextureRect = $Window/Silhouette/Slide
@onready var both: Sprite2D = $Both
@onready var paint: ColorRect = $Both/Paint
@onready var flat: ColorRect = $Flat
var step: int

func _input(event: InputEvent) -> void:
    if event is InputEventScreenTouch:
        if event.pressed:
            advance()

func advance() -> void:
    step += 1
    if step == 1:
        slide.rotation = 1.5707963267948966
        both.set_clip_children_mode(1)
        flat.clip_children = 2
    elif step == 2:
        silhouette.clip_children = 0
        both.clip_children = 0
        flat.set_clip_children_mode(0)
    elif step == 3:
        silhouette.set_clip_children_mode(2)
        slide.hide()
        both.clip_children = 1
        paint.hide()
        flat.hide()
    elif step == 4:
        silhouette.clip_children = 1
        slide.rotation = 0.0
        slide.show()
        both.set_clip_children_mode(2)
        paint.show()
        flat.clip_children = 1
        flat.show()
