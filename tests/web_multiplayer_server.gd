# Run only in the isolated stock Godot project. No privileged driver code
# is copied to a GDMini export or reachable from an incoming message.
extends SceneTree

var raw := WebSocketMultiplayerPeer.new()
var plain := WebSocketMultiplayerPeer.new()
var guarded := WebSocketMultiplayerPeer.new()
var room := SceneMultiplayer.new()
var auth := SceneMultiplayer.new()
var progress := {}
var started := Time.get_ticks_msec()

func _initialize():
    var args := OS.get_cmdline_user_args()
    var wires := [raw, plain, guarded]
    for i in range(wires.size()):
        var peer: WebSocketMultiplayerPeer = wires[i]
        peer.supported_protocols = PackedStringArray(["gdmini-v1"])
        if peer.create_server(int(args[i]), "127.0.0.1") != OK:
            quit(2)
            return
    room.root_path = ^"/root"
    room.multiplayer_peer = plain
    room.peer_packet.connect(_echo.bind(room))
    auth.root_path = ^"/root"
    auth.auth_callback = _answer
    auth.peer_authenticating.connect(_challenge)
    auth.multiplayer_peer = guarded
    auth.peer_packet.connect(_echo.bind(auth))
    var ready := FileAccess.open("res://ready", FileAccess.WRITE)
    ready.store_string("ready")
    ready.close()

func _challenge(id: int):
    assert(auth.send_auth(id, "challenge".to_utf8_buffer()) == OK)

func _answer(id: int, data: PackedByteArray):
    assert(data.get_string_from_utf8() == "answer")
    assert(auth.complete_auth(id) == OK)

func _echo(id: int, data: PackedByteArray, api: SceneMultiplayer):
    assert(api.get_remote_sender_id() == id)
    assert(api.send_bytes(("echo/" + data.get_string_from_utf8()).to_utf8_buffer(), id) == OK)

func _process(_delta: float) -> bool:
    if FileAccess.file_exists("res://stop") or Time.get_ticks_msec() - started > 90000:
        room.multiplayer_peer = null
        auth.multiplayer_peer = null
        raw.close()
        plain.close()
        guarded.close()
        quit()
        return false
    raw.poll()
    while raw.get_available_packet_count() > 0:
        var id := raw.get_packet_peer()
        var stage: int = progress.get(id, 0)
        raw.set_target_peer(id)
        if stage == 0:
            assert(raw.get_packet() == PackedByteArray([0, 255, 128, 1]))
            assert(raw.get_packet_error() == OK)
            assert(raw.put_packet(PackedByteArray([42, 255, 0, 127])) == OK)
        elif stage == 1:
            var value: Dictionary = raw.get_var(false)
            assert(value == {"msg": "回环🙂", "number": 1234})
        elif stage == 2:
            var number = raw.get_var(false)
            assert(number == 2.0)
            assert(raw.put_var({"echo": "来自 Godot", "number": 1235, "kind": typeof(number)}) == OK)
        else:
            raw.get_packet()
            quit(3)
        progress[id] = stage + 1
    room.poll()
    auth.poll()
    return false
