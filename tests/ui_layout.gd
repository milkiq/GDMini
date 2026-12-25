extends SceneTree
# Deterministic container cases, all sharing the same settling barriers.
var panels = []

func _initialize():
    call_deferred("run")

func rectangle(c):
    return [c.position.x,c.position.y,c.size.x,c.size.y]

func run():
    var cases = JSON.parse_string(FileAccess.get_file_as_string("res://cases.json"))
    for item in cases:
        var box = VBoxContainer.new() if item.vertical else HBoxContainer.new()
        box.alignment = int(item.align)
        box.reverse_sort = item.reverse
        box.add_theme_constant_override("separation",int(item.gap))
        box.size = Vector2(item.w,item.h)
        for spec in item.entries:
            var child = Control.new()
            child.custom_minimum_size = Vector2(spec.x,spec.y)
            child.size_flags_horizontal = int(spec.h)
            child.size_flags_vertical = int(spec.v)
            child.size_flags_stretch_ratio = spec.ratio
            box.add_child(child)
        root.add_child(box)
        panels.append(box)
    var output = []
    for action in ["mounted","hidden","stretched"]:
        if action != "mounted":
            for box in panels:
                if action == "hidden":
                    box.get_child(0).hide()
                else:
                    box.get_child(0).show()
                    box.get_child(0).size_flags_stretch_ratio = 1.5
                    box.reverse_sort = not box.reverse_sort
                    box.size = Vector2(203,125)
        await process_frame
        await process_frame
        var states = []
        for box in panels:
            var min_size = box.get_minimum_size()
            var row = [[min_size.x,min_size.y],rectangle(box)]
            for c in box.get_children():
                row.append(rectangle(c) if c.visible else null)
            states.append(row)
        output.append(states)
    var file = FileAccess.open("res://result.json",FileAccess.WRITE)
    file.store_string(JSON.stringify(output))
    file.close()
    quit()
