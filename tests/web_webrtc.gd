extends Node

# Two endpoints in one browser. Empty ICE servers and direct exchange of
# locally produced descriptions/candidates keep this fixture self-contained.
var left := WebRTCPeerConnection.new()
var right := WebRTCPeerConnection.new()
var server := WebRTCMultiplayerPeer.new()
var client := WebRTCMultiplayerPeer.new()
var notes: WebRTCDataChannel
var inbox: WebRTCDataChannel
var connected := 0
var received := 0
var sent := false
var text := false
var binary := false
var reply := false
var ended := false
var done := false

func _ready():
    if left.initialize({"iceServers": []}) != OK or right.initialize({"iceServers": []}) != OK:
        fail("init")
        return
    left.session_description_created.connect(on_left_description)
    right.session_description_created.connect(on_right_description)
    left.ice_candidate_created.connect(on_left_candidate)
    right.ice_candidate_created.connect(on_right_candidate)
    right.data_channel_received.connect(on_channel)
    server.peer_connected.connect(on_connected)
    client.peer_connected.connect(on_connected)
    client.peer_disconnected.connect(on_disconnected)
    var channels := [MultiplayerPeer.TRANSFER_MODE_RELIABLE]
    if server.create_server(channels) != OK or client.create_client(27, channels) != OK:
        fail("create")
        return
    if server.add_peer(left, 27, 1000) != OK or client.add_peer(right, 1, 1000) != OK:
        fail("add_peer")
        return
    var info := server.get_peer(27)
    var links: Array = info["channels"]
    var ordered: WebRTCDataChannel = links[1]
    var unreliable: WebRTCDataChannel = links[2]
    if links.size() != 4 or not ordered.is_ordered() or unreliable.is_ordered():
        fail("modes")
        return
    if ordered.get_id() != 2 or unreliable.get_id() != 3 or not ordered.is_negotiated():
        fail("negotiated")
        return
    if unreliable.get_max_packet_life_time() != 1000 or ordered.get_label() != "ordered":
        fail("config")
        return
    notes = left.create_data_channel("notes", {"protocol": "gdmini", "ordered": true})
    if notes == null or left.create_offer() != OK:
        fail("offer")
        return
    print("RTC_BEGIN")

func fail(part: String):
    done = true
    print("RTC_ERROR/" + part)
    server.close()
    client.close()
    left.close()
    right.close()

func on_left_description(kind: String, sdp: String):
    if kind != "offer" or left.set_local_description(kind, sdp) != OK or right.set_remote_description(kind, sdp) != OK:
        fail("local_offer")

func on_right_description(kind: String, sdp: String):
    if kind != "answer" or right.set_local_description(kind, sdp) != OK or left.set_remote_description(kind, sdp) != OK:
        fail("local_answer")

# Both peers share one machine. Some adapters cannot reach their own
# address, so also try loopback on the same browser-assigned ICE port.
func forward_candidate(peer: WebRTCPeerConnection, media: String, index: int, candidate: String) -> int:
    var status := peer.add_ice_candidate(media, index, candidate)
    if status != OK:
        return status
    var fields := candidate.split(" ")
    if fields.size() >= 8 and fields[7] == "host":
        var loopback := "::1" if fields[4].contains(":") else "127.0.0.1"
        if fields[4] != loopback:
            fields[4] = loopback
            return peer.add_ice_candidate(media, index, " ".join(fields))
    return OK

func on_left_candidate(media: String, index: int, candidate: String):
    if forward_candidate(right, media, index, candidate) != OK:
        fail("ice_right")

func on_right_candidate(media: String, index: int, candidate: String):
    if forward_candidate(left, media, index, candidate) != OK:
        fail("ice_left")

func on_channel(channel: WebRTCDataChannel):
    inbox = channel

func on_connected(id: int):
    connected += id

func on_disconnected(id: int):
    if id == 1:
        ended = true

func send_packets():
    if inbox.get_label() != "notes" or inbox.get_protocol() != "gdmini" or inbox.is_negotiated():
        fail("channel")
        return
    if client.get_connection_status() != MultiplayerPeer.CONNECTION_CONNECTED or connected != 28:
        fail("status")
        return
    notes.write_mode = WebRTCDataChannel.WRITE_MODE_TEXT
    if notes.put_packet("纸飞机🙂".to_utf8_buffer()) != OK:
        fail("send_text")
        return
    notes.set_write_mode(WebRTCDataChannel.WRITE_MODE_BINARY)
    if notes.put_packet(PackedByteArray([0, 255, 128])) != OK:
        fail("send_binary")
        return
    server.set_target_peer(27)
    server.transfer_mode = MultiplayerPeer.TRANSFER_MODE_RELIABLE
    if server.put_packet(PackedByteArray([11])) != OK:
        fail("send_reliable")
        return
    server.transfer_mode = MultiplayerPeer.TRANSFER_MODE_UNRELIABLE_ORDERED
    if server.put_packet(PackedByteArray([22])) != OK:
        fail("send_ordered")
        return
    server.transfer_mode = MultiplayerPeer.TRANSFER_MODE_UNRELIABLE
    if server.put_packet(PackedByteArray([33])) != OK:
        fail("send_unreliable")
        return
    server.transfer_channel = 1
    if server.put_packet(PackedByteArray([44])) != OK:
        fail("send_other")
        return
    client.set_target_peer(1)
    if client.put_var("反向") != OK:
        fail("send_reply")
        return
    sent = true

func check_packets():
    while inbox.get_available_packet_count() > 0:
        var data := inbox.get_packet()
        if inbox.was_string_packet() and data.get_string_from_utf8() == "纸飞机🙂":
            text = true
        elif not inbox.was_string_packet() and data.hex_encode() == "00ff80":
            binary = true
        else:
            fail("inband")
            return
    while client.get_available_packet_count() > 0:
        if client.get_packet_peer() != 1:
            fail("sender")
            return
        var mode := client.get_packet_mode()
        var ch := client.get_packet_channel()
        var value := client.get_packet()[0]
        if value == 11 and mode == MultiplayerPeer.TRANSFER_MODE_RELIABLE and ch == 0:
            received += 1
        elif value == 22 and mode == MultiplayerPeer.TRANSFER_MODE_UNRELIABLE_ORDERED and ch == 0:
            received += 2
        elif value == 33 and mode == MultiplayerPeer.TRANSFER_MODE_UNRELIABLE and ch == 0:
            received += 4
        elif value == 44 and mode == MultiplayerPeer.TRANSFER_MODE_RELIABLE and ch == 1:
            received += 8
        else:
            fail("metadata")
            return
    if server.get_available_packet_count() > 0:
        reply = server.get_packet_peer() == 27 and server.get_var() == "反向"
    if text and binary and received == 15 and reply:
        print("RTC_PACKETS")
        client.disconnect_peer(1)

func _process(_delta: float):
    if done:
        return
    server.poll()
    client.poll()
    if ended:
        done = true
        server.close()
        client.close()
        if client.get_connection_status() != MultiplayerPeer.CONNECTION_DISCONNECTED or right.get_connection_state() != WebRTCPeerConnection.STATE_CLOSED:
            fail("close")
            return
        print("RTC_OK")
        return
    if left.get_connection_state() == WebRTCPeerConnection.STATE_FAILED or right.get_connection_state() == WebRTCPeerConnection.STATE_FAILED:
        fail("async")
        return
    if sent:
        check_packets()
    elif connected == 28 and inbox != null and inbox.get_ready_state() == WebRTCDataChannel.STATE_OPEN and notes.get_ready_state() == WebRTCDataChannel.STATE_OPEN:
        send_packets()
