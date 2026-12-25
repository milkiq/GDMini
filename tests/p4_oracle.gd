extends SceneTree
# Isolated controller, random stream and geometry probes for the stock binary.
# No project-specific scripts, fixtures, or generated runtime are loaded.
var plan: Dictionary
var gates := []
var peers := []
var starts := []
var changes := []
var shots := []
var step := 0

func _initialize():
    plan = JSON.parse_string(FileAccess.get_file_as_string("res://probe.json"))
    var binary = FileAccess.open("res://numbers.bin", FileAccess.WRITE)
    for key in plan.seeds:
        seed(int(key))
        for i in range(int(plan.draws)):
            binary.store_float(randf())
    binary.close()
    var analog := []
    for j in range(plan.thresholds.size()):
        for d in [-1,1]:
            var action := str(j, ":", d)
            InputMap.add_action(action,float(plan.thresholds[j]))
            var e := InputEventJoypadMotion.new()
            e.device = 0
            e.axis = JOY_AXIS_LEFT_Y
            e.axis_value = d
            InputMap.action_add_event(action,e)
    for amount in plan.amounts:
        var e := InputEventJoypadMotion.new()
        e.device = 0
        e.axis = JOY_AXIS_LEFT_Y
        e.axis_value = amount
        Input.parse_input_event(e)
        Input.flush_buffered_events()
        for j in range(plan.thresholds.size()):
            for d in [-1,1]:
                var action := str(j, ":", d)
                analog.append([Input.is_action_pressed(action),Input.get_action_strength(action)])
    _store("analog",analog)
    for i in range(plan.cases.size()):
        var sample = plan.cases[i]
        var owner := Node2D.new()
        owner.position = Vector2((i % 16) * 256, floori(i / 16.0) * 256)
        var gate = _area(sample[0], owner)
        var peer = _area(sample[1], owner)
        gate.collision_layer = 1
        gate.collision_mask = int(sample[2])
        peer.collision_layer = int(sample[3])
        peer.collision_mask = 0
        gates.append(gate)
        peers.append(peer)
        starts.append(peer.position)
        gate.area_entered.connect(_cross.bind(i,1))
        gate.area_exited.connect(_cross.bind(i,-1))
        root.add_child(owner)
    physics_frame.connect(_advance)

func _area(v, owner):
    var area := Area2D.new()
    area.position = Vector2(v[0],v[1])
    area.rotation = v[2]
    area.scale = Vector2(v[3], v[4])
    var node := CollisionShape2D.new()
    var box := RectangleShape2D.new()
    box.size = Vector2(v[5],v[6])
    node.shape = box
    node.position = Vector2(v[7],v[8])
    area.add_child(node)
    owner.add_child(area)
    return area

func _store(label, data):
    var file = FileAccess.open("res://" + label + ".json",FileAccess.WRITE)
    file.store_string(JSON.stringify(data,"",true,true))
    file.close()

func _cross(other, index, kind):
    changes.append([step,index,kind,other == peers[index]])

func _advance():
    var seen := []
    for i in range(gates.size()):
        if gates[i].overlaps_area(peers[i]):
            seen.append(i)
    shots.append(seen)
    if step == plan.shifts.size():
        _store("contacts",{"shots":shots,"changes":changes})
        quit()
        return
    var delta = plan.shifts[step]
    for i in range(peers.size()):
        peers[i].position = starts[i] + Vector2(delta[0],delta[1])
    step += 1
