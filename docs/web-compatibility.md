# Web 与小游戏兼容范围

GDMini 把工程编译成 JavaScript，按实际使用情况选择渲染、音频、网络和物理模块。目标平台包括浏览器、微信小游戏、抖音小游戏和 TapTap 小游戏。Godot 4.8 的 [Web 导出说明](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html) 是平台能力的参考。具体签名和执行结果以锁定版本的 ClassDB、原版可执行文件和本仓库的回归用例为准。

先用编辑器的 **预检体积与兼容性** 检查工程。构建台选择 2D 或 3D 后会走不同的编译和渲染流程。绝大多数通用脚本测试会分别生成 `webgl2` 和 `webgl3d` 实包。`canvas2d` 另有绘制与控件测试。某个名字出现在 [2D API 清单](web-api.md) 只说明已登记，参数组合、资源来源、渲染器和宿主能力仍会影响结果。

## 按游戏功能查找

| 需求 | 已覆盖的使用方式 | 进一步核对 |
| --- | --- | --- |
| 角色移动和关卡 | 角色、刚体、查询、单向平台、瓦片、A*、路径曲线和导航 | [2D 物理](physics2d.md) · [关节](joints2d.md) · [刚体](rigid2d.md) · [平台](platforms2d.md) · [TileMapLayer](tile_features.md) · [旧版 TileMap](tilemap.md) · [场景瓦片](tile-scenes.md) · [寻路](pathfinding2d.md) · [曲线](path_curves.md) · [几何](geometry2d.md) |
| 镜头、视差与显示范围 | 相机跟随、重复背景、跨节点变换、进入和离开屏幕时发信号或切换处理模式 | [相机](camera-follow.md) · [视差](parallax2d.md) · [远程变换](remote-transforms.md) · [2D 可见性](web-visibility.md) · [3D 可见性](spatial-visibility.md) |
| 3D 场景 | 网格、灯光、雾、天空、材质、骨骼、粒子、空间查询和运动 | [3D 导出](spatial.md) · [关卡与 CSG](spatial-levels.md) · [3D 导航](spatial-navigation.md) · [3D 精灵](spatial-sprites.md) · [渲染](rendering3d.md) · [蒙皮](spatial-skin.md) · [粒子](spatial-particles.md) · [物理](physics3d.md) |
| 界面与图片 | 容器、主题、按钮、菜单、文本、图片读写、纹理、2D 灯光与阴影 | [控件](ui2d.md) · [颜色选择器](web-color-picker.md) · [画布通知与平铺](web-canvas-items.md) · [富文本](rich-text.md) · [本地化](localization.md) · [图像](images2d.md) · [2D 网格与实例](mesh2d.md) · [画布效果](canvas-effects.md) |
| 动画和声音 | 运行时编辑动画、分段播放、轨道混合、补间、音频总线 | [补间](tweens.md) · [2D 动画](animation-2d.md) · [2D 骨架](skeleton2d.md) · [3D 动画](spatial-animation.md) · [音频](audio2d.md) |
| 分关卡下载 | 静态依赖、显式资源集、异步加载、释放和切场景 | [分包与资源边界](packages.md) |
| 游戏脚本与宿主 | 容器、节点、信号、时钟、输入、设置、存档和网络 | [资源与状态查询](web-introspection.md) · [空间值](spatial-values.md) · [输入](web-input.md) · [传感器](input-sensors.md) · [目录和临时文件](directories.md) · [压缩与 ZIP](compression.md) · [RPC 和同步](web-rpc.md) |

## 本轮变更概览

相对 `6f47d0f`，2D 编译器注册的名称从 **6,121 项增至 8,095 项**，增加了 1,488 个类方法、422 个属性、62 个信号和 2 个内建类型方法。清单按名称去重。3D 独立统计，可进入编译流程的有 73 类场景节点、122 个其他原生类型和 20 个单例。具体方法和限制见 [ClassDB 对照清单](web-api.md) 和各分项文档。

抽查 301 个常用类，290 个已有登记，11 个仍整类缺失。整类缺失项包括 `BackBufferCopy`、`VideoStreamPlayer`、`VideoStreamTheora`、`TextServer`、`FontVariation`、`SystemFont`、`GraphEdit`、`FileDialog`、`ResourceFormatLoader`、`JavaScriptBridge` 和 `JavaScriptObject`。已登记类仍有未覆盖的方法或参数组合。不能用类登记比例估计工程通过率。

- **界面、输入和语言**支持焦点范围、快捷键、菜单、树控件、颜色选择器、分割与折叠容器、嵌入式确认框和九宫格样式。语言包可分域，支持伪本地化和数字转换。平移、缩放手势和 MIDI 可由脚本投递。浏览器的 MIDI 设备与传感器需要宿主支持。
- **2D 关卡和动画**增加多层 TileMap、场景瓦片、导航几何数据、动态区域、跨岛连接、障碍、物理关节、骨骼蒙皮、两代视差节点、相机跟随和播放中的动画图编辑。
- **绘制与音频**覆盖单网格与多实例、动态纹理、占位纹理、离线解码的便携压缩纹理、播放列表、2D 监听器、混响、总线采集与频谱分析。
- **脚本查询**可读取已链接资源的持久 UID、打包场景原始布局和受支持类型的 ClassDB 信息。性能监视器可读帧率、节点数等指标并注册自定义回调。
- **3D 场景**新增动画精灵、网格地图导航、跨岛连接、地面代理避障、运行时 CSG 修改与静态网格碰撞。2D 和 3D 都可以远程同步节点变换、监听进出屏幕事件。
- **存档和联网**支持按名称预载资源、多存档路径、嵌套脚本资源、共享引用和虚拟临时文件。WebSocket 客户端可以与原版服务端互调 RPC，生成远端节点并同步属性。小游戏需按目标平台复核网络权限、后台行为和存储配额。

## 通用脚本

- **数值与容器**。支持向量、矩形、颜色与变换的运算，随机数流、字符串查找与解析、NodePath、排序和回调，以及类型化 Array 和 Dictionary。`hash`、`is_same`、`type_convert` 与 Variant 编码分别和原版核对。JavaScript 对整数的安全范围是 ±(2⁵³ − 1)，混合容器里丢失的整数或浮点类型信息可能影响结果。
- **数据互换**。JSON、Marshalls、`str_to_var`、`var_to_str`、`bytes_to_var`、`var_to_bytes`、Packed 数组和文件读写可以组合使用。Variant 文本与字节流仅处理数据，容器嵌套深度上限为 64。需要恢复 Object 的调用在导出阶段报 `VARIANT_OBJECTS`，动态传入能开启对象解码的参数也会被拒绝。
- **脚本与资源**。可读取已链接脚本的基类、全局名、方法和信号信息。`duplicate_deep` 支持三种子资源模式。同一次深复制中，多次引用同一脚本资源会指向同一份副本。脚本的存储字段参与复制，普通运行时计数器重新初始化。导出产物没有运行时 GDScript 编译器。
- **信号与方法**。可用 `has_signal`、`get_signal_list` 和 `get_method_argument_count` 查询声明。参数数量包含可省略的参数，未知方法返回 0。信号描述的 `args` 可以直接遍历，返回的字典可独立修改。运行时可以用 `add_user_signal` 和 `remove_user_signal` 注册、移除实例信号。移除时释放全部引用计数连接。2D 编译器把计算得到的信号名称限制在用户信号表中，原生与脚本信号的连接和发射需使用已链接的名字。参见[双链路样例](../tests/web_object_info.py)。
- **属性路径**。`get_node("Player:position:x")` 只查找 Player 节点。此处子路径写在字面量中，2D 导出时传入的动态节点路径仍需省略冒号后的部分。读写分量可用 `player.get_indexed("position:x")` 和 `player.set_indexed("modulate:r8", 128)`。可访问范围为登记的原生属性、脚本字段、字典键及支持的值类型分量。路径不会执行方法或读取宿主对象。
- **资源查询**。`ResourceLoader.list_directory`、`get_resource_type`、`get_dependencies` 查询的是已链接资源。依赖字符串由原版加载器提供，可含 UID。`get_cached_ref` 区分缓存对象与尚未加载的条目。项目中的其他文件不会因目录扫描自动进入包内。持久 UID、场景属性与类信息的打包规则见[资源、场景和运行状态](web-introspection.md)。
- **画布与视口**。2D 画布可通过 32 位可见层和视口遮罩控制绘制，位号从 0 开始。遮罩不会更改节点的可见标志。输入换算使用视口坐标，屏幕变换包含宿主缩放和留边。
- **节点与生命周期**。支持节点路径、内部子节点、组调用、延迟与逆序通知、场景树信号、`replace_by`、暂停、时间缩放、帧计时和定时器。组调用只能访问已链接的脚本成员。`quit` 会请求宿主结束游戏循环，浏览器标签页或小游戏容器由平台控制。
- **输入与时钟**。InputMap 支持运行时动作映射、死区与模拟量。鼠标、触控、键盘及手柄事件由宿主投递。手柄识别、震动、剪贴板和后台回调取决于平台。Time 提供日期、Unix 时间和单调计时，Engine 提供帧计数、暂停相关时间控制与运行时信息。

### 按名称预载场景和资源

在场景中添加 `ResourcePreloader` 节点，把场景、图片等支持的资源加入列表。导出器会把表中的资源计入依赖，即使脚本中没有 `preload()` 路径也能随关卡加载。运行时的名称只是表内键，不能借此读取包外的文件。

```gdscript
func spawn_from_shelf(key: String):
    var shelf := $Shelf as ResourcePreloader
    if not shelf.has_resource(key):
        return
    var prefab := shelf.get_resource(key) as PackedScene
    if prefab != null:
        add_child(prefab.instantiate())
```

脚本也可以使用 `add_resource`、`rename_resource` 和 `remove_resource`。同名键自动追加空格和从 2 开始的序号。`get_resource_list()` 返回按插入顺序排列的独立列表。场景保存时会按名称排序，多个键引用同一个资源时保持共享。

## 项目设置

普通工程可以读取[公开设置清单](../build/project_values.py)中的值，覆盖显示、输入、物理、音频、应用信息等。导出器从编译记录收集设置名，只保留工程查询过的值。支持 `has_setting`、`get_setting`、`get_setting_with_override` 和 `get_setting_with_override_and_custom_features`。后两种读取依据宿主特性或显式特性列表选择覆盖值。自定义资源设置仍须经过静态路径验证，不能任意枚举工程配置。用 `python -B -X utf8 tests/web_settings.py --all` 可逐项复测。

## 存档和资源文件

[虚拟目录和临时文件](directories.md) 介绍了隐藏项、导航项、路径等价判断、临时句柄的清理时机和 `keep` 选项。资源目录和用户存储都局限于游戏的虚拟文件系统。

将进度写入 `user://`，把随包发布的内容放在 `res://`。配置文件、字节流、CSV、压缩文件与 ZIP 使用同一个项目存储空间。浏览器和小游戏使用各自提供的存储服务，容量、清理时机及隐私模式持久性受平台限制。自定义宿主未提供持久存储时只有会话内数据。

```gdscript
func save_progress(level: int) -> Error:
    var config := ConfigFile.new()
    config.set_value("save", "level", level)
    return config.save("user://progress.cfg")

func load_progress() -> int:
    var config := ConfigFile.new()
    if config.load("user://progress.cfg") != OK:
        return 1
    return int(config.get_value("save", "level", 1))
```

[ConfigFile](https://docs.godotengine.org/en/stable/classes/class_configfile.html) 的值应为可序列化的数据。使用 FileAccess 写入后主动调用 `flush` 或 `close`，并检查打开与写入结果。普通资源目录保持只读。由运行时拼出的数据路径应在 `gdmini.resources.json` 的 `dataFiles` 中声明。压缩字节流支持 FastLZ、DEFLATE 和 GZIP，解码上限独立于宿主存储配额。未使用压缩功能的游戏会裁掉相应解码器。

### 使用 Resource 存档

如果工程已有自定义存档类，保留它的 `class_name`，把要存储的字段标记为 `@export` 或 `@export_storage`。例如 `Progress` 继承 Resource，含 `@export var level: int = 1`。导出器从保存调用和字段声明确定每个存档允许使用的脚本。

```gdscript
func slot_path(slot: int) -> String:
    return "user://progress_%02d.tres" % slot

func save_level(slot: int, level: int) -> Error:
    var progress := Progress.new()
    progress.level = level
    return ResourceSaver.save(progress, slot_path(slot))

func load_level(slot: int) -> int:
    var path := slot_path(slot)
    if not ResourceLoader.exists(path):
        return 1
    var progress := ResourceLoader.load(path, "", ResourceLoader.CACHE_MODE_IGNORE) as Progress
    return progress.level if progress != null else 1
```

- 支持 Godot 4.8 的 `.tres` 文本格式 3、4 和未压缩的小端 `.res` 二进制格式 6。可用常量、字符串拼接、`%`、`format`、`path_join` 或上例这样的单一返回模板。每个目录段或文件名最多替换一处，替换内容不能跨目录。目录需事先创建，路径相交的模板必须绑定同一根脚本。
- 子资源需声明具体、已编入工程且可无参构造的 Resource 脚本类型，例如 `@export var hero: HeroData`、`Array[HeroData]` 或 `Dictionary[String, HeroData]`。同一子资源读回后仍共享引用，可以为 `null`。普通数组和字典只存数据。循环引用、带自定义访问器的存储字段、外部资源引用和动态脚本路径不受支持。
- 默认复用同一路径的缓存。需要重新读盘时使用 `CACHE_MODE_IGNORE` 或 `CACHE_MODE_IGNORE_DEEP`。读档会先核对脚本、字段、引用和类型，坏档返回 `null`。单文件上限为 8 MiB，含根资源最多 1024 个资源，嵌套最多 64 层。编解码最多处理 262144 个值，整块字节数据另按字节数限制。宿主存储配额仍然适用。详见[原版双向互读与坏档测试](../tests/web_resource_saver.py)。

## HTTP、WebSocket 与场景通信

- [HTTPRequest](https://docs.godotengine.org/en/stable/classes/class_httprequest.html) 提供异步请求、完成信号、进度、取消和超时。并发请求使用独立节点。HTTPClient 可轮询状态、读取响应块和构建查询。自定义宿主需提供网络适配器。
- [WebSocketPeer](https://docs.godotengine.org/en/stable/classes/class_websocketpeer.html) 支持客户端文本和二进制消息、协议协商、排队收发以及关闭状态。需要在游戏循环中调用 `poll()`。依赖浏览器或小游戏 SDK 的套接字事件，常规 Web 导出无法提供原始 TCP 服务端。
- [RPC 和场景同步](web-rpc.md) 覆盖具名的 Node、Callable 与 MultiplayerAPI 调用、权限和通道，以及 MultiplayerSynchronizer 的全量和增量同步。两端需预先建立一致的生成器路径和同步属性顺序。`MultiplayerSpawner` 可按约定的场景表或自定义工厂生成节点，在 `_ready()` 前填充初始属性，并同步移除。
- 浏览器端受跨域策略、混合内容和平台 TLS 实现约束。小游戏发布前还要在各厂商后台配置域名，并在真机上检查网络、音频激活、存储配额及切后台恢复。自动化使用本地 HTTP 和 WebSocket 服务，没有访问游戏业务服务器。

## 从源代码复测

先按照 [构建说明](build.md) 准备锁定的 Godot 和 Recorder。测试会复制样例到独立临时目录，使用原版 Godot 产生参照结果，编译游戏，再从生成的模块中回放。部分渲染与 SDK 测试需要本机 Chrome 和 `compat` 目录的依赖。

```powershell
npm run test:web:full -- --jobs 3
python -B -X utf8 tests/web_suite.py --only web_resources --only web_storage
python -B -X utf8 scripts/web_coverage.py --baseline 6f47d0f --markdown docs/web-api.md
python -B -X utf8 scripts/web_coverage.py --class Node --class AnimationTree
```

第一条命令一次编译并集中运行 91 组 Web 专项。第二条只复查指定的测试。第三条使用本地 Git 中的基线提交生成 API 清单。浅克隆里没有该提交时，省略 `--baseline` 即可只统计当前版本。第四条能查指定类及其基类还缺什么。只需无图形窗口的基础用例时，可用 `npm run test:web`。保留现有构建并复查单项时，使用上面的 `--only` 命令，传入独立的 `--out` 目录可保留完整报告。默认串行，`--jobs` 可指定 1 到 8 个进程，并行模式会优先启动一个原版窗口用例，与其他测试同时进行，原版窗口之间互相错开。修正失败项后，用相同参数加 `--retry-failed` 只复测失败组，上一轮的报告和日志会保留。若修改影响了先前通过的用例，需使用 `--only` 指定这些用例或重新验收。完整测试额外启动浏览器、回环服务器和小游戏 SDK 模拟宿主。`.work/web-suite/summary.json` 按测试记录返回状态、耗时、日志和跳过项。这里的 SDK 模拟验证实际打出的游戏包能否调用适配层，真机性能、平台审核和线上账号权限要单独验收。

出现差异时先保留调用参数、原版结果和两个实包结果，再判断是导出器拒绝、数据转换、运行时行为还是宿主限制。新增 API 应同时覆盖最小可用工程、失败路径和未使用模块的裁剪。
