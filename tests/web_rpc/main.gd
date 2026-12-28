extends Node

var peer := WebSocketMultiplayerPeer.new()
var events := []
var score := 0
var title := ""
var points := 0
var note := ""
var full_count := 0
var delta_count := 0

func _ready():
    rpc_config("configured", {"rpc_mode": MultiplayerAPI.RPC_MODE_ANY_PEER, "call_local": true})
    var cfg := SceneReplicationConfig.new()
    cfg.add_property(^".:points")
    cfg.add_property(^".:note")
    cfg.property_set_replication_mode(^".:note", SceneReplicationConfig.REPLICATION_MODE_ON_CHANGE)
    var client: MultiplayerSynchronizer = $ClientSync
    client.replication_config = cfg
    var source: MultiplayerSynchronizer = $ServerSync
    source.synchronized.connect(_full)
    source.delta_synchronized.connect(_delta)

func _full():
    full_count += 1

func _delta():
    delta_count += 1

func defaults():
    var source: MultiplayerSynchronizer = $ServerSync
    var cfg := source.get_replication_config()
    var api := multiplayer as SceneMultiplayer
    var script_config: Dictionary = get_script().get_rpc_config()
    var native_config: Dictionary = get_node_rpc_config()
    var first := rpc_id(1, "configured", "native")
    salute.rpc("local")
    var local_events := events.duplicate()
    events.clear()
    return [first, local_events, multiplayer.get_remote_sender_id(), script_config.size(),
        script_config["report"]["channel"], script_config["pong"]["rpc_mode"],
        native_config.size(), native_config["configured"]["call_local"],
        cfg.get_properties().size(), cfg.property_get_spawn(^".:score"),
        cfg.property_get_replication_mode(^".:title"), String(source.root_path),
        source.public_visibility, source.get_visibility_for(2), source.replication_interval,
        source.delta_interval, api.max_sync_packet_size, api.max_delta_packet_size]

func connect_room(url: String):
    var result := peer.create_client(url)
    if result == OK:
        multiplayer.multiplayer_peer = peer
    return result

func set_writer(id: int):
    $ClientSync.set_multiplayer_authority(id)

func request():
    report.rpc_id(1, "消息", -4294967301, true, {"value": 27}, Vector2(4.5, -6))
    return [rpc_id(1, "binary", PackedByteArray([0, 255, 128])),
        multiplayer.rpc(1, self, "ping"), rpc_id(1, "configured", "request")]

func route(id: int):
    salute.rpc_id(id, "direct", 12)
    return [rpc("salute", "all"), multiplayer.rpc(-1, self, "salute", ["except", 42])]

func position_x():
    var avatar: Node2D = $Avatar
    return avatar.position.x

func configured(text: String):
    if multiplayer.is_server() and multiplayer.get_remote_sender_id() != 1:
        rpc_id(multiplayer.get_remote_sender_id(), "configured", "reply")
    else:
        events.append(["config", multiplayer.get_remote_sender_id(), text])

@rpc("any_peer", "call_remote", "reliable", 2)
func report(text: String, count: int, ok: bool, info: Dictionary, point: Vector2):
    if multiplayer.is_server():
        reply.rpc_id(multiplayer.get_remote_sender_id(), text, count, ok, info, point)

@rpc("authority", "call_remote", "reliable", 2)
func reply(text: String, count: int, ok: bool, info: Dictionary, point: Vector2):
    events.append(["reply", multiplayer.get_remote_sender_id(), text, count, ok, info["value"], point.x, point.y])

@rpc("any_peer")
func binary(data: PackedByteArray):
    if multiplayer.is_server():
        binary.rpc_id(multiplayer.get_remote_sender_id(), data)
    else:
        events.append(["binary", multiplayer.get_remote_sender_id(), data.hex_encode()])

@rpc("any_peer")
func ping():
    if multiplayer.is_server():
        pong.rpc_id(multiplayer.get_remote_sender_id())

@rpc
func pong():
    events.append(["pong", multiplayer.get_remote_sender_id()])

@rpc("any_peer", "call_local", "unreliable_ordered", 3)
func salute(text: String, amount: int = 8):
    events.append(["salute", multiplayer.get_remote_sender_id(), text, amount])
