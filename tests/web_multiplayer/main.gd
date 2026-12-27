extends Node

var peer := WebSocketMultiplayerPeer.new()
var api: SceneMultiplayer
var events := []
var packets := []
var auth_result := []

func _ready():
    peer.peer_connected.connect(_connected)
    peer.peer_disconnected.connect(_disconnected)
    api = multiplayer as SceneMultiplayer
    api.connected_to_server.connect(_joined)
    api.connection_failed.connect(_failed)
    api.server_disconnected.connect(_left)
    api.peer_connected.connect(_added)
    api.peer_disconnected.connect(_removed)
    api.peer_packet.connect(_received)

func defaults():
    var offline := OfflineMultiplayerPeer.new()
    var other := MultiplayerAPI.create_default_interface()
    var base: MultiplayerPeer = peer
    var state := [base.get_connection_status(), base.get_unique_id(), base.transfer_mode,
        base.transfer_channel, base.refuse_new_connections, base.is_server_relay_supported(),
        base.get_available_packet_count(), base.get_packet_error(), base.encode_buffer_max_size,
        peer.inbound_buffer_size, peer.outbound_buffer_size, peer.max_queued_packets,
        peer.handshake_timeout, peer.supported_protocols.size(), peer.handshake_headers.size(),
        peer.put_packet(PackedByteArray()), offline.get_unique_id(), offline.get_connection_status(),
        offline.get_packet_mode(), offline.get_packet_channel(), offline.get_packet_peer(),
        offline.get_packet().size(), offline.get_packet_error(), offline.is_server_relay_supported(),
        other.has_multiplayer_peer(), other.get_unique_id(), other.is_server(), other.get_peers().size(),
        other.get_remote_sender_id(), MultiplayerAPI.get_default_interface(),
        api == get_tree().get_multiplayer(), api.multiplayer_peer is OfflineMultiplayerPeer,
        api.server_relay, api.auth_timeout, api.is_object_decoding_allowed(), String(api.root_path),
        get_tree().multiplayer_poll, is_multiplayer_authority(), get_multiplayer_authority()]
    peer.set_encode_buffer_max_size(1500)
    peer.handshake_timeout = 1.25
    peer.supported_protocols = PackedStringArray([" gdmini-v1 "])
    peer.handshake_headers = PackedStringArray(["X-Demo: 1"])
    peer.set_transfer_channel(7)
    peer.set_transfer_mode(MultiplayerPeer.TRANSFER_MODE_UNRELIABLE)
    peer.set_refuse_new_connections(true)
    state.append([peer.get_encode_buffer_max_size(), peer.get_handshake_timeout(),
        peer.get_supported_protocols()[0], peer.get_handshake_headers()[0],
        peer.get_transfer_channel(), peer.get_transfer_mode(), peer.is_refusing_new_connections()])
    peer.handshake_headers = PackedStringArray()
    return state

func subtree():
    var room: Node = $Room
    var player: Node = $Room/Player
    var local := SceneMultiplayer.new()
    var path := room.get_path()
    get_tree().set_multiplayer(local, path)
    room.set_multiplayer_authority(99)
    var state := [room.get_multiplayer() == local, player.multiplayer == local,
        get_tree().get_multiplayer(player.get_path()) == local, String(local.root_path),
        player.get_multiplayer_authority(), player.is_multiplayer_authority(),
        room.get_multiplayer_authority(), get_multiplayer() == api]
    room.set_multiplayer_authority(1, false)
    get_tree().set_multiplayer(null, path)
    state.append([player.get_multiplayer_authority(), room.is_multiplayer_authority(),
        player.get_multiplayer() == api, String(local.get_root_path())])
    return state

func open_client(url: String, attach: bool, authenticate: bool):
    peer.set_supported_protocols(PackedStringArray(["gdmini-v1"]))
    peer.handshake_timeout = 8.0
    var err := peer.create_client(url)
    if err == OK and attach:
        if authenticate:
            api.auth_callback = _challenge
            api.peer_authenticating.connect(_authenticating)
            api.peer_authentication_failed.connect(_auth_failed)
        multiplayer.multiplayer_peer = peer
    return err

func status():
    return [peer.get_connection_status(), peer.get_unique_id(), multiplayer.get_unique_id(),
        multiplayer.is_server(), multiplayer.get_remote_sender_id(), multiplayer.get_peers()]

func poll_raw():
    peer.poll()
    if peer.get_connection_status() != MultiplayerPeer.CONNECTION_CONNECTED:
        return
    while peer.get_available_packet_count() > 0:
        if packets.is_empty():
            var id := peer.get_packet_peer()
            var data := peer.get_packet()
            packets.append([id, peer.get_packet_mode(), peer.get_packet_channel(),
                data.hex_encode(), peer.get_packet_error(), typeof(data)])
        else:
            var reply: Dictionary = peer.get_var()
            packets.append([reply["echo"], reply["number"], reply["kind"]])

func start_raw():
    var socket := peer.get_peer(MultiplayerPeer.TARGET_PEER_SERVER)
    peer.set_target_peer(MultiplayerPeer.TARGET_PEER_BROADCAST)
    return [socket.get_selected_protocol(), socket.get_requested_url(), socket.get_ready_state(),
        peer.put_packet(PackedByteArray([0, 255, 128, 1])),
        peer.put_var({"msg": "回环🙂", "number": 1234}),
        peer.put_var(2.0)]

func send_to(id: int, value: String):
    return api.send_bytes(value.to_utf8_buffer(), id, MultiplayerPeer.TRANSFER_MODE_RELIABLE, 3)

func set_auto(enable: bool):
    get_tree().multiplayer_poll = enable
    return get_tree().is_multiplayer_poll_enabled()

func manual_poll():
    return multiplayer.poll()

func stop_client(force: bool):
    peer.disconnect_peer(1, force)

func _connected(id: int):
    events.append(["connected", id, peer.get_connection_status()])

func _disconnected(id: int):
    events.append(["disconnected", id])

func _joined():
    events.append(["joined"])

func _failed():
    events.append(["failed"])

func _left():
    events.append(["left"])

func _added(id: int):
    events.append(["added", id])

func _removed(id: int):
    events.append(["removed", id])

func _received(id: int, data: PackedByteArray):
    packets.append([id, multiplayer.get_remote_sender_id(), data.get_string_from_utf8(), typeof(data)])

func _authenticating(id: int):
    auth_result.append(["authenticating", id, api.get_authenticating_peers()])

func _auth_failed(id: int):
    auth_result.append(["failed", id])

func _challenge(id: int, data: PackedByteArray):
    auth_result.append([data.get_string_from_utf8(), api.send_auth(id, "answer".to_utf8_buffer()),
        api.complete_auth(id)])
