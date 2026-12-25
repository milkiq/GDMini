extends SceneTree

var rig
var camera
var actor
var nodes = []
var previous = {}
var rows = []
var steps = []
var tick = -1
var draw = false
var completed = false

func _initialize():
    draw = "draw" in OS.get_cmdline_user_args()
    steps = JSON.parse_string(FileAccess.get_file_as_string("res://steps.json"))
    rig = load("res://view.tscn").instantiate()
    root.add_child(rig)
    actor = rig.get_node("Actor")
    camera = rig.get_node("Camera")
    nodes = [actor.get_node("Marker"), actor.get_node("Raw"), actor.get_node("Free")]
    _remember()
    physics_frame.connect(_move)
    process_frame.connect(func():create_timer(0.0).timeout.connect(_present))

func _remember():
    for node in [actor] + nodes:
        previous[node] = node.transform

func point(coords):
    return Vector2(coords[0],coords[1])

func _move():
    _remember()
    tick += 1
    if tick >= steps.size():
        return
    var s = steps[tick]
    if s.has("pause"):
        rig.freeze(s.pause)
    if s.has("mode"):
        rig.inherit_motion(int(s.mode))
    if s.has("actor"):
        actor.position = point(s.actor)
    if s.has("marker"):
        nodes[0].position = point(s.marker)
    if s.has("raw"):
        nodes[1].position = point(s.raw)
    if s.has("camera"):
        camera.position = point(s.camera)
    if s.has("rotation"):
        rig.rotate_world(deg_to_rad(s.rotation))
    if s.has("scale"):
        actor.scale = point(s.scale)
    if s.has("zoom"):
        camera.zoom = point(s.zoom)
    if s.has("right"):
        rig.clamp_right(int(s.right))
    if s.has("reset"):
        rig.teleport(point(s.reset))
        _remember()

func _mix(n,alpha):
    var a = previous[n]
    var b = n.transform
    if not n.is_physics_interpolated_and_enabled():
        return b
    if sign(a.determinant()) != sign(b.determinant()):
        b.origin = a.origin.lerp(b.origin,alpha)
        return b
    return a.interpolate_with(b,alpha)

func _matrix(t):
    return [t.x.x,t.x.y,t.y.x,t.y.y,t.origin.x,t.origin.y]

func _present():
    # After frame_post_draw, Godot can deliver an additional idle iteration
    # while the OS window closes. End the observation at the settled event.
    if completed:
        return
    completed = tick >= steps.size()-1
    var alpha = Engine.get_physics_interpolation_fraction()
    var label = steps[tick].id if tick >= 0 and tick < steps.size() else "before"
    var view = root.canvas_transform
    var center = camera.get_screen_center_position()
    var row = {"event":label,"tick":tick,"alpha":alpha,"sampled":rig.sampled(),"paused":paused,
        "center":[center.x,center.y],"camera":_matrix(view),"world":[],"screen":[],"render":[]}
    for n in nodes:
        var local = _mix(n,alpha)
        var shown = local if n.top_level else _mix(actor,alpha) * local
        row.world.append(_matrix(n.global_transform))
        row.screen.append(_matrix(n.get_global_transform_with_canvas()))
        row.render.append(_matrix(view * shown))
    rows.append(row)
    if draw:
        await RenderingServer.frame_post_draw
        var result = root.get_texture().get_image()
        result.save_png("res://.godot/event-%03d.png" % rows.size())
    if completed:
        var output = FileAccess.open("res://.godot/observation.json",FileAccess.WRITE)
        output.store_string(JSON.stringify(rows,"",true,true))
        output.close()
        quit()
