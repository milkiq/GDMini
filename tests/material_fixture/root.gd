extends Node2D

@onready var shared: CanvasItemMaterial = material as CanvasItemMaterial
@onready var downcast: ColorRect = get_node("Inherit") as ColorRect
@onready var wrong_class: ColorRect = get_node("Bridge") as ColorRect
@onready var absent: ColorRect = get_node_or_null("Missing") as ColorRect
@onready var changing: ColorRect = $Changing
@onready var bridge: Node2D = $Bridge
var runtime := CanvasItemMaterial.new()
var taps := 0

func _input(event: InputEvent):
    if event is InputEventScreenTouch:
        if event.pressed:
            advance()

func advance():
    taps += 1
    if taps == 1:
        changing.material = runtime
        runtime.blend_mode = CanvasItemMaterial.BLEND_MODE_ADD
    if taps == 2:
        shared.set_blend_mode(CanvasItemMaterial.BLEND_MODE_MIX)
    if taps == 3:
        material = null
        changing.set_use_parent_material(true)
        bridge.use_parent_material = false
        bridge.set_material(runtime)
    if taps == 4:
        runtime.set_blend_mode(CanvasItemMaterial.BLEND_MODE_MIX)
        material = shared
        shared.blend_mode = CanvasItemMaterial.BLEND_MODE_ADD
        changing.use_parent_material = false
    if taps == 5:
        changing.material = null
        bridge.material = null
        bridge.use_parent_material = true
    if taps == 6:
        shared.blend_mode = CanvasItemMaterial.BLEND_MODE_MIX
