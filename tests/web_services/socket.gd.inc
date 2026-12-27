var peer := WebSocketPeer.new()

func open_peer(url: String):
    peer.supported_protocols = PackedStringArray(["test-v1"])
    return peer.connect_to_url(url)

func drain_peer():
    peer.poll()
    if peer.get_ready_state() != WebSocketPeer.STATE_OPEN:
        return []
    var packets := []
    while peer.get_available_packet_count() > 0:
        var data := peer.get_packet()
        if peer.was_string_packet():
            packets.append(data.get_string_from_utf8())
        else:
            packets.append(data.hex_encode())
    peer.send_text("reply")
    peer.put_packet(PackedByteArray([0, 100, 255]))
    peer.close(1000, "bye")
    return packets
