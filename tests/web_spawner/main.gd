extends Node

var peer := WebSocketMultiplayerPeer.new()
var events := []
var custom: Node2D

func _ready():
    var source: MultiplayerSpawner = $Host
    var client: MultiplayerSpawner = $Client
    source.spawn_function = make
    source.spawned.connect(spawned)
    source.despawned.connect(despawned)
    client.set_spawn_function(make)
    client.set_spawn_limit(1)

func defaults():
    var source: MultiplayerSpawner = $Host
    var client: MultiplayerSpawner = $Client
    client.add_spawnable_scene("res://extra.tscn")
    var snapshot = [String(source.get_spawn_path()), source.get_spawn_limit(),
        source.get_spawnable_scene_count(), source.get_spawnable_scene(0),
        client.get_spawn_function().is_valid(), client.get_spawnable_scene(0),
        client.spawn_limit, ResourceLoader.exists("res://extra.tscn", "PackedScene")]
    client.clear_spawnable_scenes()
    snapshot.append(client.get_spawnable_scene_count())
    return snapshot

func connect_room(url: String):
    var result := peer.create_client(url)
    if result == OK:
        multiplayer.multiplayer_peer = peer
    return result

func make(data: Variant) -> Node:
    var node := Node2D.new()
    node.name = data["name"]
    var sync := MultiplayerSynchronizer.new()
    sync.name = "Sync"
    var config := SceneReplicationConfig.new()
    config.add_property(^":position")
    sync.replication_config = config
    node.add_child(sync)
    if node.name == "ClientUnit":
        node.set_multiplayer_authority(multiplayer.get_unique_id(), true)
    node.ready.connect(on_ready.bind(node))
    return node

func on_ready(node: Node2D):
    events.append([String(node.name), "ready", node.position.x])

func spawned(node: Node):
    var item := node as Node2D
    events.append([String(item.name), "spawn", item.position.x])

func despawned(node: Node):
    var item := node as Node2D
    events.append([String(item.name), "despawn", item.position.x])

func send_unit():
    var target: MultiplayerSpawner = $Client
    target.set_multiplayer_authority(multiplayer.get_unique_id())
    custom = target.spawn({"name":"ClientUnit"}) as Node2D
    custom.position = Vector2(3, 7)
    return target.spawn({"name":"Blocked"}) == null

func move_unit():
    custom.position = Vector2(88, 99)

func remove_unit():
    custom.queue_free()
