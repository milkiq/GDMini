# Godot 4.8 Web 与小游戏的 RPC 和场景同步

2D 与 3D 导出共用 `SceneMultiplayer`。把已连接或正在连接的 `WebSocketMultiplayerPeer` 赋给 `multiplayer.multiplayer_peer`，等到 `connected_to_server` 再发请求。浏览器使用 WebSocket，小游戏通过已有的 `SocketTask` 适配层接入。两端需要相同的节点相对路径、RPC 声明和同步属性顺序。

## 声明与调用

在双方的同一场景节点上挂载同一份脚本。下面的客户端调用 `request_label("visitor")`，服务端只回复发起请求的对端。

```gdscript
extends Node

var label := ""

func request_label(text: String):
    submit.rpc_id(1, text)

@rpc("any_peer", "call_remote", "reliable", 2)
func submit(text: String):
    if multiplayer.is_server() and text.length() <= 24:
        var sender := multiplayer.get_remote_sender_id()
        accepted.rpc_id(sender, text)

@rpc("authority", "call_remote", "reliable", 2)
func accepted(text: String):
    label = text
```

- 支持 `Node.rpc`、`rpc_id`、具名方法的 `Callable.rpc` / `rpc_id`，以及 `multiplayer.rpc(id, node, method, args)`。可省略有默认值的尾部参数。`0` 广播，正数指定对端，负数排除对应对端。`call_local` 仅在目标包含自己时本地执行。
- `@rpc` 默认权限为 `authority`，默认 authority 为服务器 `1`。修改 authority 时要在每一端设置一致的 ID。`any_peer` 只允许已经接入的对端。游戏仍需在服务端校验玩家身份、业务权限和参数范围。启用 `auth_callback` 后必须完成认证。请在回调内、首次 `await` 前取得发送方 ID。
- `reliable`、`unreliable`、`unreliable_ordered` 和 channel 传给底层 peer。WebSocket 本身是可靠有序的字节传输，独立通道和丢包语义取决于传输实现。`SceneTree.multiplayer_poll` 默认开启，关闭时由游戏调用 `multiplayer.poll()`。
- 支持在当前脚本中调用 `rpc_config("accept", {"rpc_mode": MultiplayerAPI.RPC_MODE_ANY_PEER})`，其中 `accept` 必须是脚本声明的实例方法。方法名和配置字典须为编译期常量，`null` 可撤销。每个类最多 8 个可配置方法，不能与同名 `@rpc` 重叠。尽量在双方首次通信前配置完成。`get_node_rpc_config()` 和 `get_script().get_rpc_config()` 分别返回节点配置与脚本注解的副本。

## 生成与移除节点

两端把 `MultiplayerSpawner` 放在相同的相对路径。在同一父节点下放一个名为 `Actors` 的容器，设置 `spawn_path` 指向它。常用的两种生成方式可以同时使用。

- 在编辑器中登记可生成场景，或在双方以相同顺序调用 `add_spawnable_scene("res://actor.tscn")`。权威端直接把实例加入 `Actors` 时使用 `add_child(actor, true)`，以便 Godot 生成可用的节点名。线上只传本地列表序号，最多 255 个场景。2D 导出时脚本中的注册路径应为静态资源键。
- 将双方各自的本地函数赋给 `spawn_function`。只有权威端调用 `spawn(data)`。函数必须返回一个尚未挂入场景树的节点。传入的数据仍应由游戏检查类型、范围和业务权限。示例假定 `Actors` 是生成器的兄弟节点。

```gdscript
extends MultiplayerSpawner

func _ready():
    spawn_path = ^"../Actors"
    spawn_limit = 32
    spawn_function = make_actor

func make_actor(data: Variant) -> Node:
    var actor := Node2D.new()
    actor.name = "Actor"
    if data is Vector2:
        actor.position = data
    return actor

func add_actor(at: Vector2) -> Node:
    if is_multiplayer_authority():
        return spawn(at)
    return null
```

生成后在权威端移除节点或调用 `queue_free()` 即可通知接收端。接收端在节点就绪后收到 `spawned`，移出树后收到 `despawned`。如需复制初值，在节点下放置指向该节点的 `MultiplayerSynchronizer`，并开启对应属性的 `property_set_spawn`。初值先于接收端 `_ready()` 应用，后续更新由复制模式决定。多个同步器在两端的顺序、权限和属性配置必须一致。

## 同步已存在的节点

在双方根节点下面放置同名的 `MultiplayerSynchronizer` 子节点 `Sync`。默认的 `root_path` 为 `..`。可以在编辑器里填写 `SceneReplicationConfig`，也可以使用以下脚本。

```gdscript
extends Node

var score := 0
var title := ""

func _ready():
    var config := SceneReplicationConfig.new()
    config.add_property(^".:score")
    config.add_property(^".:title")
    config.property_set_replication_mode(^".:title", SceneReplicationConfig.REPLICATION_MODE_ON_CHANGE)
    var sync: MultiplayerSynchronizer = $Sync
    sync.replication_config = config
    sync.replication_interval = 0.05
```

`ALWAYS` 的字段按 `replication_interval` 通过不可靠模式发送完整值。`ON_CHANGE` 的字段按 `delta_interval` 检查，首次可见以及值变化时可靠发送。`NEVER` 不发送。接收端仅接受同步器当前 authority 的更新，分别发出 `synchronized` 与 `delta_synchronized`。默认公开可见。私有节点可先设 `public_visibility = false`，再用 `set_visibility_for(peer_id, true)` 指定对端。同一根节点上多个同步器的 RPC 可见性取并集。

仅支持相对节点路径和单个属性，例如 `.:score`、`Avatar:position`。允许链接器核准的普通脚本数据字段，以及节点实际具有的 `position`、`global_position`、`rotation`、`rotation_degrees`、`scale`、`velocity`、`transform`、`global_transform`、`quaternion`、`visible`、`modulate` 和 `self_modulate`。每份配置最多 256 个属性，其中最多 64 个按变化复制。默认完整与增量数据上限分别为 1350 和 65535 字节，超限记录不拆包。双方应使用相同的配置，协议中没有字段名和类型协商。

## 兼容与安全边界

- 两个导出器读取已锁定 Recorder 的 `write_start.rpc_config`，预先生成处理函数表、方法列表校验值和属性读写函数。接收端验证接入状态、API 子树、路径、节点实例、方法编号、权限、参数与数据长度。报文不能指定 JS 属性、函数源码、资源加载器或平台接口。路径缓存按对端隔离，断线或切换 API 时清除。
- 遵循 Godot 4.8 的路径声明与确认、方法编号、整数和布尔压缩、二进制 Variant、单字节数组快捷格式，以及路径式同步与增量掩码。方法列表校验只检测名称差异，不能代替认证。GDMini 拒绝未经声明或校验不符的路径，抢在路径声明前到达的跨通道消息可能被丢弃。
- 支持有限数值、安全整数、字符串、向量等已启用的数据类型、数据容器和常用 Packed 数组。单条命令上限 1 MiB，嵌套上限 64 层。拒绝对象、资源、RID、Callable、Signal、循环引用、非有限数值和截断数据。用明确的参数类型保存 `float`、`StringName` 和 `NodePath` 的线上类型。无类型 Variant 中的整数值浮点数与普通字符串按 JS 数据表示编码。
- 生成和移除消息支持直接连接的对端，不经服务器转发。每个对端最多保留 4096 个远端实例和 4096 个同步器 ID，单个生成节点最多 256 个同步器。暂不支持对象解码、任意属性路径、脚本 getter/setter 及自定义可见性回调。原版对单个空 `PackedByteArray` 的快捷编码与零参数相同，跨端需要区分时请额外携带一个参数。

## 模块与验证

`scene_rpc` 负责路径、权限、分发与数据编解码，`callable_rpc` 增加具名 Callable 入口，`scene_replication` 增加同步组件和配置资源，`scene_spawn` 增加联网生成与销毁。普通离线查询不会打入 RPC 编解码模块。编译引擎后可分别运行以下小测试。

```powershell
node --test tests/web-rpc.test.mjs tests/web-spawner.test.mjs
python -B -X utf8 tests/web_rpc.py
python -B -X utf8 tests/web_spawner.py
```

单元测试覆盖目标、通道、权限、畸形包、缓存失效、转发和同步序号。集成测试在本机回环地址启动锁定版本的 Godot 4.8 服务端，用真实 GDScript 导出的 WebGL 2D 客户端和 3D 客户端验证双向通信。小游戏使用接到真实 WebSocket 的模拟 `SocketTask`，未覆盖厂商真机网络策略。
