# A stock-only driver. It is never compiled into either game.
extends SceneTree
var peer := WebSocketMultiplayerPeer.new()
var node
var writer := 0
var start := Time.get_ticks_msec()

func _initialize():
    call_deferred("_start")

func _start():
    node = load("res://space.tscn").instantiate()
    root.add_child(node)
    var data := FileAccess.open("res://defaults.json", FileAccess.WRITE)
    data.store_string(JSON.stringify(node.defaults()))
    data.close()
    node.score = 812
    node.title = "server"
    node.get_node("Avatar").position = Vector2(7.25, 10)
    node.get_node("Drone").position = Vector3(5.25, -2, 48)
    if peer.create_server(int(OS.get_cmdline_user_args()[0]), "127.0.0.1") != OK:
        quit(2)
        return
    node.multiplayer.peer_connected.connect(_joined)
    node.multiplayer.multiplayer_peer = peer
    FileAccess.open("res://ready", FileAccess.WRITE).close()

func _joined(id: int):
    if not writer:
        writer = id
        node.set_writer(id)
    else:
        node.get_node("Drone/PoseSync").set_visibility_for(id, true)

func _process(_dt: float) -> bool:
    if node and node.points == 47 and node.note == "client":
        node.title = "accepted"
    if FileAccess.file_exists("res://stop") or Time.get_ticks_msec() - start > 30000:
        node.multiplayer.multiplayer_peer = null
        peer.close()
        quit()
    return false
