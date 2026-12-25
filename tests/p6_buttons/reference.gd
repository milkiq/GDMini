extends SceneTree

var rows=[]
func _initialize():
    run.call_deferred()

func snapshot(b):
    var minimum=b.get_minimum_size()
    rows.append([str(b.name),b.text,b.focus_mode,b.disabled,b.toggle_mode,b.button_pressed,minimum.x,minimum.y])

func run():
    for scene in ["res://menu.tscn","res://bonus.tscn"]:
        var menu=load(scene).instantiate()
        root.add_child(menu)
        var b=menu.make_choice()
        snapshot(b)
        menu.toggle(b)
        snapshot(b)
        menu.free()
    var file=FileAccess.open("res://.godot/rows.json",FileAccess.WRITE)
    file.store_string(JSON.stringify(rows))
    file.close()
    quit()
