extends SceneTree

# Loaded only in a temporary copy of the original project, after extraction.
var rows = []
var steps
var room
var actor
var area
var corridor
var garden
var events = []
var waits = 0

func pending(s):
    if s.has("awaitBake") and garden.baked < 2:
        return true
    if s.has("overlaps"):
        return area.get_overlapping_bodies().size() != int(s.overlaps) or area.get_overlapping_areas().size() != int(s.overlaps)
    if s.has("sync"):
        if corridor.iteration() == 0:
            return true
        var probe = corridor.route(Vector2.ZERO,Vector2(10,10),true,int(s.sync[0]))
        if s.sync.size() == 3 and (probe.is_empty() or probe[0].x != s.sync[2]):
            return true
        return (not probe.is_empty()) != s.sync[1]
    return false

func _initialize():
    steps = JSON.parse_string(FileAccess.get_file_as_string("res://steps.json"))
    room = load("res://world.tscn").instantiate()
    corridor = room.get_node("Corridor")
    garden = room.get_node("Garden")
    actor = room.get_node("Actor")
    area = room.get_node("Sensor")
    area.body_entered.connect(func(n):events.append("body+" + str(n.name)))
    area.body_exited.connect(func(n):events.append("body-" + str(n.name)))
    area.area_entered.connect(func(n):events.append("area+" + str(n.name)))
    area.area_exited.connect(func(n):events.append("area-" + str(n.name)))
    garden.navigation_polygon_changed.connect(func():events.append("changed"))
    garden.bake_finished.connect(func():events.append("baked"))
    root.add_child(room)
    physics_frame.connect(_step)

func v(p):
    return Vector2(p[0],p[1])

func pair(p):
    return [p.x,p.y]

func _step():
    if rows.size() == steps.size():
        return
    var s = steps[rows.size()]
    if pending(s):
        waits += 1
        if waits < 180:
            return
        push_error("Timed out at " + s.id)
        quit(1)
        return
    waits = 0
    if s.has("bake"):
        garden.rebuild(s.bake)
    if s.has("enabled"):
        corridor.enabled = s.enabled
    if s.has("shift"):
        corridor.position = v(s.shift)
    if s.has("layers"):
        corridor.navigation_layers = int(s.layers)
    if s.has("pos"):
        actor.position = v(s.pos)
    if s.has("peer"):
        room.get_node("Peer").position = v(s.peer)
    if s.has("disable"):
        room.get_node("Wall/Notch").disabled = s.disable
    if s.has("offset"):
        room.get_node("Wall/Notch").position = v(s.offset)
    var row = {"id":s.id,"active":corridor.active(),"synced":corridor.iteration() > 0,
        "baked":garden.baked,"changed":garden.changed,"baking":garden.is_baking(),
        "areas":area.get_overlapping_areas().size(),"bodies":area.get_overlapping_bodies().size()}
    if rows.is_empty():
        row.bounds = []
        for path in ["Actor/Box","Actor/Ball","Actor/Capsule","Pillar/Beam"]:
            var box = corridor.bounds(room.get_node(path).shape)
            row.bounds.append([pair(box.position),pair(box.size)])
    if s.id in ["after-sync-bake","async-finished"]:
        var polygon = garden.navigation_polygon
        row.vertices = []
        row.faces = []
        for point in polygon.get_vertices():
            row.vertices.append(pair(point))
        for i in polygon.get_polygon_count():
            row.faces.append(Array(polygon.get_polygon(i)))
    if s.has("path"):
        var data = s.path
        var result = corridor.route(v(data[0]),v(data[1]),data[2],int(data[3]))
        row.path = []
        for point in result:
            row.path.append(pair(point))
        row.count = corridor.count
        if corridor.count:
            row.first = pair(corridor.first)
        row.nearest = pair(corridor.nearest(v(data[1])))
    if s.has("motion"):
        for name in ["Box","Ball","Hull","Capsule"]:
            actor.get_node(name).set_disabled(name != s.get("shape","Box"))
        actor.set_collision_mask(int(s.get("mask",1)))
        row.mask = actor.get_collision_mask()
        var hit = actor.move_and_collide(v(s.motion),true)
        row.hit = null
        if hit:
            row.hit = {"travel":pair(hit.get_travel()),"normal":pair(hit.get_normal()),
                "depth":hit.get_depth(),"point":pair(hit.get_position()),"remainder":pair(hit.get_remainder()),
                "local":str(hit.get_local_shape().name),"other":str(hit.get_collider().name),
                "shape":str(hit.get_collider_shape().name),"index":hit.get_collider_shape_index()}
    row.events = events
    events = []
    rows.append(row)
    if rows.size() == steps.size():
        var output = FileAccess.open("res://.godot/oracle.json",FileAccess.WRITE)
        output.store_string(JSON.stringify(rows,"",true,true))
        output.close()
        quit()
