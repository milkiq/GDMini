extends Node2D
signal changed(step: int)
@onready var plate: Polygon2D = $Plate
@onready var tab: Polygon2D = $Plate/Tab
@onready var overlay: CanvasLayer = $Panel
@onready var badge: Polygon2D = $Panel/Badge
var step: int = 0
var tab_visible: bool = true
var badge_visible: bool = true
var origin: Vector2

func _input(event: InputEvent):
    if event is InputEventScreenTouch:
        if event.pressed:
            step += 1
            if step == 1:
                tab.show_behind_parent = false
            if step == 2:
                tab.z_as_relative = false
            if step == 3:
                tab.z_index = 4
                overlay.layer = 3
            if step == 4:
                plate.hide()
                overlay.rotation = 1.5707963267948966
                overlay.scale = Vector2(2,1)
            if step == 5:
                plate.show()
                plate.rotation_degrees = 90
                overlay.visible = false
            if step == 6:
                overlay.offset = Vector2(104,80)
                overlay.visible = true
            tab_visible = tab.is_visible_in_tree()
            badge_visible = badge.is_visible_in_tree()
            origin = tab.global_position
            changed.emit(step)
