extends Node

var _flat: bool = false
var _spatial: Transform3D = Transform3D.IDENTITY
var _anchor: Node2D = null
var count: int = 0
var center: Vector2
var view_scale: float
var relative: Vector2
var reads: int = 0
var writes: int = 0
@export var authored: int = 8:
    set = ingest,
    get = observe
@export var spare: int = 0:
    set = reserve

func ingest(amount: int) -> void:
    writes += 1
    authored = amount + 3

func observe() -> int:
    reads += 1
    return authored * 2

func reserve(amount: int) -> void:
    spare = amount + 1

func _get_configuration_warnings() -> PackedStringArray:
    if get_parent().is_class("Sprite3D"):
        return ["Three dimensional rail"]
    return []

func _enter_tree() -> void:
    var base: Node = get_parent()
    if base is Sprite2D or base.is_class("Sprite3D"):
        count += 1
        if base is Sprite2D:
            _flat = true
        else:
            _flat = false
        if _flat:
            count += 10
        else:
            _move_spatial()

func _ready() -> void:
    sample()
    if find_rail(NodePath("..")) != get_parent():
        count = -1
    var box := Rect2(-2, 4, 20, 8)
    center = box.grow_individual(1, -3, 4, 5.5).get_center()
    var size := Vector2i(360, 640)
    view_scale = size.aspect() + center.aspect()
    relative = center / Vector2(-4, 8) * Vector2(0.5, -2)

func sample() -> void:
    if _flat:
        count += 100
    else:
        _move_spatial()
    if not is_instance_valid(_anchor):
        count += 1000
    elif _anchor is TileMap:
        count = -100

func bind_legacy(target: Node2D) -> void:
    _anchor = target

func find_rail(path: NodePath) -> Node:
    if is_instance_valid(get_node_or_null(path)):
        return get_node(path)
    return null

func unchecked(path: NodePath) -> Node:
    return get_node(path)

func unchecked_else(path: NodePath) -> Node:
    if is_instance_valid(get_node_or_null(path)):
        return null
    else:
        return get_node(path)

func unchecked_other(path: NodePath, other: NodePath) -> Node:
    if is_instance_valid(get_node_or_null(path)):
        return get_node(other)
    return null

func _move_spatial() -> void:
    _spatial = _spatial.translated(Vector3.ONE)
