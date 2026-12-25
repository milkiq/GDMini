extends Node2D

func anchor() -> Node:
    return %Pin

func other() -> Node:
    return get_node("%B/%Pin")

func marked() -> int:
    var count := 0
    for child in get_tree().get_nodes_in_group("track"):
        if child.is_in_group("track"):
            count += 1
    return count

func first() -> Node:
    return get_tree().get_first_node_in_group("track")

func move() -> void:
    var node := get_node("B")
    move_child(node, 0)
    node.add_to_group("branch")

func drop() -> void:
    get_node("A").remove_from_group("track")

func shift() -> void:
    var node := get_node("B")
    node.reparent(get_node("Slot"))
