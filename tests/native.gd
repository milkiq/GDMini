extends SceneTree
var checks
var level
var step = 0
func _initialize():
    checks = JSON.parse_string(FileAccess.get_file_as_string("res://.godot/oracle.json"))
    level = load(ProjectSettings.get_setting("application/run/main_scene")).instantiate()
    root.add_child(level)
    physics_frame.connect(tick)
func tick():
    step += 1
    if step==checks.ticks:
        capture.call_deferred()
func capture():
    var values=[]
    for query in checks.checks:
        var v = level.get_node(NodePath(query.node))
        for key in query.key.split("."):
            v = v[key]
        values.append(v)
    var out = FileAccess.open("res://.godot/native.json",FileAccess.WRITE)
    out.store_string(JSON.stringify(values,"",true,true))
    out.close()
    quit()
