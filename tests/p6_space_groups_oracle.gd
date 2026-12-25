extends SceneTree

var world
var a
var b
var slot
var pin
var rows = []

func _initialize():
    world = load("res://main.tscn").instantiate()
    root.add_child(world)
    current_scene = world
    a = world.get_node("A")
    b = world.get_node("B")
    slot = world.get_node("Slot")
    pin = world.get_node("Pin")
    run.call_deferred()

func path(node):
    return str(node.get_path()) if node else ""

func record(id):
    var group = []
    for node in get_nodes_in_group("track"):
        group.append(path(node))
    var point = b.global_position
    rows.append({"id":id,"order":group,"count":world.marked(),"first":path(world.first()),
        "groupSize":get_node_count_in_group("track"),"present":has_group("track"),
        "world":path(world.anchor()),"a":path(a.anchor()),"b":path(b.anchor()),"inside":path(world.other()),
        "parent":path(b.find_parent("Wor?d")),"firstPin":path(world.find_child("Pi*")),
        "direct":path(world.find_child("Pi?",false)),"up":str(a.get_path_to(pin,true)),
        "relative":str(a.anchor().get_path_to(b.anchor())),"owner":path(b.owner),
        "index":b.get_index(),"position":[point.x,point.y],"local":[b.position.x,b.position.y],
        "both":get_node_count_in_group("branch"),"scope":a.anchor().get_node("%Pin") == a.anchor()})

func run():
    record("start")
    world.move()
    record("move")
    world.drop()
    record("drop")
    world.shift()
    record("reparent")
    b.reparent(world,false)
    record("local")
    a.name = "Renamed"
    record("rename")
    var loose = Node.new()
    loose.name = "Loose"
    world.add_child(loose)
    loose.add_to_group("track")
    rows.append({"id":"unowned","search":path(world.find_child("Loose")),
        "present":path(world.find_child("Loose",true,false)),"count":world.marked()})
    loose.owner = world
    loose.unique_name_in_owner = true
    rows.append({"id":"claim","search":path(world.find_child("Loose")),
        "unique":path(world.get_node_or_null("%Loose")),"valid":world.has_node("%Loose")})
    loose.name = "Changed"
    rows.append({"id":"rename-unique","old":world.has_node("%Loose"),"new":world.has_node("%Changed")})
    world.remove_child(loose)
    rows.append({"id":"detach","owner":loose.owner == null,"member":loose.is_in_group("track"),
        "count":world.marked(),"valid":world.has_node("%Changed")})
    loose.free()
    var f = FileAccess.open("res://.godot/groups.json",FileAccess.WRITE)
    f.store_string(JSON.stringify(rows,"",true,true))
    f.close()
    quit()
