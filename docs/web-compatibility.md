# Web 与小游戏兼容范围

GDMini 把工程编译成 JavaScript，按实际使用情况选择渲染、音频、网络和物理模块。目标平台包括浏览器、微信小游戏、抖音小游戏和 TapTap 小游戏。Godot 4.8 的 [Web 导出说明](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html) 是平台能力的参考。具体签名和执行结果以锁定版本的 ClassDB、原版可执行文件和本仓库的回归用例为准。

先用编辑器的 **预检体积与兼容性** 检查工程。构建台选择 2D 或 3D 后会走不同的编译和渲染流程。绝大多数通用脚本测试会分别生成 `webgl2` 和 `webgl3d` 实包。`canvas2d` 另有绘制与控件测试。某个名字出现在 [2D API 清单](web-api.md) 只说明已登记，参数组合、资源来源、渲染器和宿主能力仍会影响结果。

## 按游戏功能查找

| 需求 | 已覆盖的使用方式 | 进一步核对 |
| --- | --- | --- |
| 角色移动和关卡 | 角色、刚体、查询、单向平台、瓦片、A*、路径曲线和导航 | [2D 物理](physics2d.md) · [刚体](rigid2d.md) · [平台](platforms2d.md) · [瓦片](tile_features.md) · [寻路](pathfinding2d.md) · [曲线](path_curves.md) · [几何](geometry2d.md) |
| 3D 场景 | 网格、灯光、雾、天空、材质、骨骼、粒子、空间查询和运动 | [3D 导出](spatial.md) · [关卡](spatial-levels.md) · [渲染](rendering3d.md) · [蒙皮](spatial-skin.md) · [粒子](spatial-particles.md) · [物理](physics3d.md) |
| 界面与图片 | 容器、主题、按钮、菜单、文本、图片读写、纹理、2D 灯光与阴影 | [控件](ui2d.md) · [富文本](rich-text.md) · [本地化](localization.md) · [图像](images2d.md) · [画布效果](canvas-effects.md) |
| 动画和声音 | 运行时编辑动画、分段播放、轨道混合、补间、音频总线 | [补间](tweens.md) · [2D 动画](animation-2d.md) · [3D 动画](spatial-animation.md) · [音频](audio2d.md) |
| 分关卡下载 | 静态依赖、显式资源集、异步加载、释放和切场景 | [分包与资源边界](packages.md) |
| 游戏脚本与宿主 | 容器、节点、信号、时钟、输入、设置、存档和网络 | [空间值](spatial-values.md) · [输入](web-input.md) · [压缩与 ZIP](compression.md) |

## 本轮变更概览

以 `ac022eb` 为基线，2D 编译器注册的名称从 1,769 项增至 6,121 项。新增的 4,352 项包括 2,710 个类方法、703 个属性、100 个信号、792 个内建类型方法和 47 个全局函数。详见 [ClassDB 对照清单](web-api.md)。清单按名称去重，不能用它推算工程兼容率。3D 使用单独的编译路径。

网络增加了 WebSocket 多人连接和浏览器 WebRTC 数据通道。空间音频、画布自定义绘制、压缩存档和 ZIP 均有独立的导出样例。WebRTC 需要浏览器提供相应接口。小游戏测试使用 SDK 模拟环境，发布前仍需按目标平台检查真机性能、权限和域名配置。

## 通用脚本

- **数值与容器**。支持向量、矩形、颜色与变换的运算，随机数流、字符串查找与解析、NodePath、排序和回调，以及类型化 Array 和 Dictionary。`hash`、`is_same`、`type_convert` 与 Variant 编码分别和原版核对。JavaScript 对整数的安全范围是 ±(2⁵³ − 1)，混合容器里丢失的整数或浮点类型信息可能影响结果。
- **数据互换**。JSON、Marshalls、`str_to_var`、`var_to_str`、`bytes_to_var`、`var_to_bytes`、Packed 数组和文件读写可以组合使用。Variant 文本与字节流仅处理数据，容器嵌套深度上限为 64。需要恢复 Object 的调用在导出阶段报 `VARIANT_OBJECTS`，动态传入能开启对象解码的参数也会被拒绝。
- **脚本与资源**。可读取已链接脚本的基类、全局名、方法和信号信息。`duplicate_deep` 支持三种子资源模式。同一次深复制中，多次引用同一脚本资源会指向同一份副本。脚本的存储字段参与复制，普通运行时计数器重新初始化。导出产物没有运行时 GDScript 编译器。
- **资源查询**。`ResourceLoader.list_directory`、`get_resource_type`、`get_dependencies` 查询的是已链接资源。依赖字符串由原版加载器提供，可含 UID。`get_cached_ref` 区分缓存对象与尚未加载的条目。项目中的其他文件不会因目录扫描自动进入包内。
- **画布与视口**。2D 画布可通过 32 位可见层和视口遮罩控制绘制，位号从 0 开始。遮罩不会更改节点的可见标志。输入换算使用视口坐标，屏幕变换包含宿主缩放和留边。
- **节点与生命周期**。支持节点路径、内部子节点、组调用、延迟与逆序通知、场景树信号、`replace_by`、暂停、时间缩放、帧计时和定时器。组调用只能访问已链接的脚本成员。`quit` 会请求宿主结束游戏循环，浏览器标签页或小游戏容器由平台控制。
- **输入与时钟**。InputMap 支持运行时动作映射、死区与模拟量。鼠标、触控、键盘及手柄事件由宿主投递。手柄识别、震动、剪贴板和后台回调取决于平台。Time 提供日期、Unix 时间和单调计时，Engine 提供帧计数、暂停相关时间控制与运行时信息。

## 项目设置

普通工程可以读取[公开设置清单](../build/project_values.py)中的值，覆盖显示、输入、物理、音频、应用信息等。导出器从编译记录收集设置名，只保留工程查询过的值。支持 `has_setting`、`get_setting`、`get_setting_with_override` 和 `get_setting_with_override_and_custom_features`。后两种读取依据宿主特性或显式特性列表选择覆盖值。自定义资源设置仍须经过静态路径验证，不能任意枚举工程配置。用 `python -B -X utf8 tests/web_settings.py --all` 可逐项复测。

## 存档和资源文件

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

如果工程已有自定义存档类，保留它的 `class_name`，把要存储的字段标记为 `@export` 或 `@export_storage`。例如 `Progress` 继承 Resource，含 `@export var level: int = 1`。导出器从保存调用确定类型和路径，读档时只允许该脚本及其存储字段。

```gdscript
const SLOT := "user://progress.tres"

func save_level(level: int) -> Error:
    var progress := Progress.new()
    progress.level = level
    return ResourceSaver.save(progress, SLOT)

func load_level() -> int:
    if not ResourceLoader.exists(SLOT):
        return 1
    var progress := ResourceLoader.load(SLOT, "", ResourceLoader.CACHE_MODE_IGNORE) as Progress
    return progress.level if progress != null else 1
```

目前支持 Godot 4 文本资源格式 3、一个路径绑定一个具体脚本类型、单个根资源和类型明确的数据字段。支持默认缓存复用及 `IGNORE`、`IGNORE_DEEP`。需要重新读取磁盘数据时选择忽略缓存。路径必须是 `user://` 下的 `.tres` 常量。二进制 `.res`、额外子资源、动态脚本路径以及嵌套对象恢复不在此范围。详见 [双向互读与坏档测试](../tests/web_resource_saver.py)。

## HTTP 和 WebSocket

- [HTTPRequest](https://docs.godotengine.org/en/stable/classes/class_httprequest.html) 提供异步请求、完成信号、进度、取消和超时。并发请求使用独立节点。HTTPClient 可轮询状态、读取响应块和构建查询。自定义宿主需提供网络适配器。
- [WebSocketPeer](https://docs.godotengine.org/en/stable/classes/class_websocketpeer.html) 支持客户端文本和二进制消息、协议协商、排队收发以及关闭状态。需要在游戏循环中调用 `poll()`。依赖浏览器或小游戏 SDK 的套接字事件，常规 Web 导出无法提供原始 TCP 服务端。
- 浏览器端受跨域策略、混合内容和平台 TLS 实现约束。小游戏发布前还要在各厂商后台配置域名，并在真机上检查网络、音频激活、存储配额及切后台恢复。自动化使用本地 HTTP 和 WebSocket 服务，没有访问游戏业务服务器。

## 从源代码复测

先按照 [构建说明](build.md) 准备锁定的 Godot 和 Recorder。测试会复制样例到独立临时目录，使用原版 Godot 产生参照结果，编译游戏，再从生成的模块中回放。部分渲染与 SDK 测试需要本机 Chrome 和 `compat` 目录的依赖。

```powershell
npm run build
npm run test:web
npm run test:web:full
python -B -X utf8 tests/web_suite.py --only web_resources --only web_storage
python -B -X utf8 scripts/web_coverage.py --baseline ac022eb --markdown docs/web-api.md
```

完整测试额外启动浏览器、回环服务器和小游戏 SDK 模拟宿主。`.work/web-suite/summary.json` 按测试记录返回状态、耗时、日志和跳过项。这里的 SDK 模拟验证实际打出的游戏包能否调用适配层，真机性能、平台审核和线上账号权限要单独验收。

出现差异时先保留调用参数、原版结果和两个实包结果，再判断是导出器拒绝、数据转换、运行时行为还是宿主限制。新增 API 应同时覆盖最小可用工程、失败路径和未使用模块的裁剪。
