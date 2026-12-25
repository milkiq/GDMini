extends Node2D

var points: PackedVector2Array

func geometry(a: float):
    var original := Transform2D(a,Vector2(4.0,1.0))
    var local := original
    local.origin = Vector2(3.5,8.5)
    var factor := Transform2D.IDENTITY
    factor.x = Vector2(2,0)
    factor.y = Vector2(0,3)
    var transform_value := local * factor
    var input := Vector2(2,-4)
    var output := transform_value * input
    var restored := transform_value.affine_inverse() * output
    var scale_value := transform_value.get_scale()
    var between := local.interpolate_with(original,0.25)
    return [original.origin.x, original.origin.y, local.get_origin().x, local.get_rotation(), scale_value.x, scale_value.y,
        output.x, output.y, restored.x, restored.y, between.origin.y, original == local, factor != Transform2D.IDENTITY]

func limits(x: int):
    var initial := Vector4i(2,3,4,5)
    var limits_copy := initial
    limits_copy.w = x
    var vector := Vector4(limits_copy)
    vector.z = 9.5
    return [initial.w,limits_copy.w,initial == limits_copy, vector.x,vector.y,vector.z,vector.w,typeof(vector),typeof(initial)]

func sample_path():
    points = [Vector2(3,4),Vector2(11,-7)]
    var size_before := points.size()
    var pos := points[-1]
    points = []
    return [size_before,pos.x,pos.y,points.is_empty()]

func nodes():
    var children = get_children()
    var total := Vector2.ZERO
    for child in children:
        if child is Node2D:
            total += child.position
    return [total.x,total.y]

func dynamic(a, b, values):
    var total = 0
    for element in values:
        total += element
    return [a-b, a*b, a+1, a<3, a>0, a in values, b==null, total]

func binary(value: int):
    return [value << 34,value >> 2,(value & 7) | 4]

func mixed():
    var data: Array = [Vector2(3,4),Vector2(1,-2)]
    var total = Vector2.ZERO
    for v in data:
        total += v
    var diff = total - Vector2(1.5,1.2)
    var unit = diff.normalized()
    return [unit.x,unit.y]

func compare_bucket(a: int, b: int) -> bool:
    return a % 5 < b % 5

func order(n: int) -> Array:
    var items: Array[int] = []
    for i in range(n):
        items.append(i)
    items.sort_custom(Callable(self, "compare_bucket"))
    return items

func offset():
    $First.position.x += 5
    var child: Node = $First
    child.global_position += Vector2(1,2)
    return [$First.position.x,$First.position.y]

func invert(value):
    return -value

func coordinates(axis: int):
    var value := Vector2(2.5,-1.5)
    var previous = value[axis]
    value[axis] += 2.0
    var unit = value / 3
    var rounded = value.round()
    var bounds = Rect2(0,0,1,1).expand(value)
    return [previous,unit.x,unit.y,rounded.x,rounded.y,bounds.position.x,bounds.position.y,bounds.size.x,bounds.size.y]

func values(menu: StringName, path: NodePath, text: String):
    var rows: Array[Dictionary] = [{"weight":3},{"weight":4}]
    var sum = 0
    for row in rows:
        sum += row.weight
    var a: Array = [1,2]
    var b: Array = [3,4]
    var merged: Array = a + b
    return [sum,menu.is_empty(),path.is_empty(),text[1],text[-1],text.get_base_dir(),
        "%d/%s" % [3,text],merged,merged == a,merged == [1,2,3,4]]

func strings(text: String, num: String):
    var letters = text.split("", true, 2)
    var parts = text.split(":", false, 1)
    var count = parts.size()
    parts.append("end")
    var format_string := "{number} {name}"
    var rows: Array[Dictionary] = [{"number":2,"name":"$&"},{"number":4,"name":"bee"}]
    return [num.to_float(),num.pad_decimals(2),text.find("o",-2),text.find("🚀"),text.find(""),
        text.left(-1),text.right(2),text.substr(1,2),text.substr(-1),text.insert(1,"🪶"),
        text.to_upper(),text.get_extension(),"/".join(letters),count,"|".join(parts),parts[-1],
        format_string.format(rows[0]),format_string.format(rows[1])]
