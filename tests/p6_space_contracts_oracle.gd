extends SceneTree

func _initialize():
    var stage = load("res://entry.tscn").instantiate()
    var rail = stage.get_node("Rail")
    var mount = rail.get_node("Mount")
    root.add_child(stage)
    _check.call_deferred(rail, mount)

func _check(rail, mount):
    var rows = [snapshot(mount)]
    mount.authored = 9
    mount.sample()
    rows.append(snapshot(mount))
    rail.remove_child(mount)
    rail.add_child(mount)
    rows.append(snapshot(mount))
    var out = FileAccess.open("res://.godot/contracts.json", FileAccess.WRITE)
    out.store_string(JSON.stringify(rows, "", true, true))
    out.close()
    quit()

func snapshot(n):
    return [n.count, n.center.x, n.center.y, n.view_scale, n.relative.x, n.relative.y,
        n.writes, n.reads, n.authored, n.reads,
        n.unchecked("..") == n.get_parent(), n.unchecked("/root") == root,
        n.unchecked_else("/root/Arena/Rail") == null, n.unchecked_other("..", "/root/Arena") == n.get_parent().get_parent()]
