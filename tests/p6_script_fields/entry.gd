extends Control

@export var texture: Texture
var one_shot: String = "initial"

func _ready():
    var picture = TextureRect.new()
    picture.name = "Picture"
    add_child(picture)

func set_index(index: int, value: Texture):
    var members := get_children()
    members[index].texture = value
    return members[index].texture

func typed_field(item: Node, value: Texture):
    item.texture = value
    return item.texture

func variant_field(item, value):
    item.texture = value
    return item.texture

func read_field(item):
    return item.texture

func check_viewport(host: Viewport, expected: Vector2i):
    return host.size == expected

func mixed(item: Node, value):
    item.one_shot = value
    return item.one_shot

func enable(item: Node, value: bool):
    item.one_shot = value
    return item.one_shot

func native_value(item: Node, value):
    item.wait_time = value
    return item.wait_time
