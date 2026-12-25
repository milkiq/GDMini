class_name FocusComponent
extends FocusGroup
@export var neighbour: FocusGroup
var seen := false
func _ready():
    seen = anchor != null and neighbour != null
func peer(other: Node) -> bool:
    return other is FocusComponent
