extends Node2D
@export var template: PackedScene
var counter: int = 0
var icon: Sprite2D
var copy: Sprite2D
var valid_path: bool = false
var texture_shared: bool = false

func _ready():
    Book.opened += 1
    valid_path = ResourceLoader.exists("uid://bgk8agqbuada8")
    Book.cached = ResourceLoader.has_cached(template.resource_path)
    Book.same = template == load("uid://bgk8agqbuada8")
    icon = template.instantiate()
    copy = template.instantiate()
    icon.name = "A"
    copy.name = "B"
    icon.position = Vector2(36,48)
    copy.position = Vector2(88,80)
    texture_shared = icon.texture == copy.texture
    add_child(icon)
    add_child(copy)

func _exit_tree():
    Book.closed += 1

func _physics_process(_delta: float):
    counter += 1
    if Input.is_action_pressed("expose"):
        icon.translate(Vector2(4,0))
    if counter == 4:
        copy.queue_free()
    if counter == 6:
        if Book.opened == 1:
            get_tree().reload_current_scene()
