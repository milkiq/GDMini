extends SceneTree
var wire := WebSocketMultiplayerPeer.new()
var actors := Node.new()
var source := MultiplayerSpawner.new()
var client := MultiplayerSpawner.new()
var started := Time.get_ticks_msec()
var mark := 0
var id := 0
var unit: Node2D

func _initialize():
    setup.call_deferred()

func setup():
    actors.name = "Actors"
    var room := Node.new()
    room.name = "Room"
    root.add_child(room)
    room.add_child(actors)
    source.name = "Host"
    client.name = "Client"
    for sp in [source,client]:
        sp.spawn_path = ^"../Actors"
        sp.spawn_function = make
        room.add_child(sp)
    source.add_spawnable_scene("res://actor.tscn")
    var api = root.multiplayer
    api.peer_connected.connect(join)
    assert(wire.create_server(int(OS.get_cmdline_user_args()[0]), "127.0.0.1") == OK)
    api.multiplayer_peer = wire
    FileAccess.open("res://ready",FileAccess.WRITE).close()

func make(data):
    var node := Node2D.new()
    node.name = data["name"]
    var sync := MultiplayerSynchronizer.new()
    sync.name = "Sync"
    var config := SceneReplicationConfig.new()
    config.add_property(^":position")
    sync.replication_config = config
    node.add_child(sync)
    if node.name == "ClientUnit":
        node.set_multiplayer_authority(id, true)
    return node

func join(peer):
    id = peer
    client.set_multiplayer_authority(peer)
    unit = source.spawn({"name":"HostUnit","level":9})
    unit.position = Vector2(11,22)
    var item = load("res://actor.tscn").instantiate()
    actors.add_child(item,true)
    mark = 1

func _process(_dt):
    if FileAccess.file_exists("res://stop") or Time.get_ticks_msec()-started>20000:
        root.multiplayer.multiplayer_peer = null
        wire.close()
        quit()
        return false
    if mark==0:return false
    var remote=actors.get_node_or_null("ClientUnit")
    if mark==1 and remote and remote.position == Vector2(3,7):
        unit.position = Vector2(55,66)
        mark=2
    elif mark==2 and remote and remote.position == Vector2(88,99):
        unit.queue_free()
        mark=3
    elif mark==3 and remote==null:
        actors.get_node("SceneItem").queue_free()
        mark=4
    return false
