# Web 与小游戏 API 清单

脚本从 Godot 4.8.stable.official.6b1d9928d 的 ClassDB 读取签名，并加载导出器实际使用的功能清单。统计单位是注册名称。同名重载只计一次，属性及其访问方法分别统计。部分参数、资源格式和运行阶段仍有限制，行为验证见[兼容范围与复测方法](web-compatibility.md)。

## 相对 `6f47d0f` 的 2D 注册变化

| 类别 | 原有 | 当前 | 新增 | 移除 |
| --- | ---: | ---: | ---: | ---: |
| 类方法、静态方法与虚方法 | 3730 | 4709 | 979 | 0 |
| 属性 | 1149 | 1350 | 201 | 0 |
| 信号 | 157 | 207 | 50 | 0 |
| 内建类型方法 | 975 | 977 | 2 | 0 |
| 全局函数 | 110 | 110 | 0 | 0 |

## 常用类抽查

每格为已注册数 / 所选类直接声明的名称数。筛选范围由 `scripts/web_coverage.py` 中的 GROUPS 给出。这份范围包含待实现的常用类，也保留了所选类中 Web 可能无法提供的方法。方法与属性名称的数量不代表项目支持率。

| 分组 | 类 | 方法 | 属性 | 信号 |
| --- | ---: | ---: | ---: | ---: |
| 资源、场景与节点 | 19 / 23 | 382 / 823 | 74 / 168 | 34 / 48 |
| 输入与交互 | 20 / 21 | 215 / 267 | 72 / 80 | 4 / 4 |
| 存档与网络 | 22 / 22 | 332 / 396 | 45 / 52 | 19 / 19 |
| 宿主与语言 | 10 / 14 | 146 / 584 | 10 / 29 | 1 / 3 |
| 二维渲染 | 35 / 47 | 630 / 960 | 351 / 468 | 12 / 18 |
| 地图与运动 | 21 / 23 | 602 / 834 | 118 / 145 | 11 / 14 |
| 二维物理 | 23 / 27 | 368 / 491 | 105 / 125 | 18 / 18 |
| 动画图 | 19 / 19 | 193 / 210 | 55 / 57 | 9 / 9 |
| 动画与音频 | 23 / 30 | 357 / 548 | 78 / 183 | 22 / 24 |
| 界面与文本 | 61 / 75 | 1205 / 2451 | 343 / 635 | 77 / 119 |

### 抽查范围内尚未登记的类

下面只列出整类缺失的条目。部分能力依赖浏览器或桌面平台，不能直接移植到小游戏。查看已登记类还缺哪些接口，可运行 `python scripts/web_coverage.py --class Node --class AnimationTree`，输出会依次列出指定类及其基类中缺少的方法、属性和信号。

- **资源、场景与节点**　`ClassDB`、`ResourceFormatLoader`、`ResourceUID`、`SceneState`
- **输入与交互**　`InputEventMIDI`
- **宿主与语言**　`JavaScriptBridge`、`JavaScriptObject`、`Performance`、`TranslationDomain`
- **二维渲染**　`AnimatedTexture`、`BackBufferCopy`、`Bone2D`、`MeshInstance2D`、`MultiMeshInstance2D`、`MultiMesh`、`NoiseTexture2D`、`ParallaxBackground`、`ParallaxLayer`、`PlaceholderTexture2D`、`PortableCompressedTexture2D`、`Skeleton2D`
- **地图与运动**　`NavigationMeshSourceGeometryData2D`、`TileSetScenesCollectionSource`
- **二维物理**　`DampedSpringJoint2D`、`GrooveJoint2D`、`Joint2D`、`PinJoint2D`
- **动画与音频**　`AudioEffectCapture`、`AudioEffectReverb`、`AudioEffectSpectrumAnalyzer`、`AudioListener2D`、`AudioStreamPlaylist`、`VideoStreamPlayer`、`VideoStreamTheora`
- **界面与文本**　`AcceptDialog`、`ConfirmationDialog`、`FileDialog`、`FoldableContainer`、`FontVariation`、`GraphEdit`、`HSplitContainer`、`ReferenceRect`、`SplitContainer`、`StyleBoxLine`、`StyleBoxTexture`、`SystemFont`、`TextServer`、`VSplitContainer`

## 内建类型

| 类型 | 已注册 / 全部 | 仍缺少的方法示例 |
| --- | ---: | --- |
| String | 108 / 116 | `md5_buffer`、`md5_text`、`sha1_buffer`、`sha1_text` |
| Vector2 | 49 / 49 | — |
| Vector2i | 17 / 17 | — |
| Rect2 | 16 / 16 | — |
| Rect2i | 13 / 13 | — |
| Vector3 | 48 / 48 | — |
| Vector3i | 16 / 16 | — |
| Transform2D | 21 / 21 | — |
| Vector4 | 32 / 32 | — |
| Vector4i | 16 / 16 | — |
| Plane | 11 / 11 | — |
| Quaternion | 19 / 19 | — |
| AABB | 25 / 25 | — |
| Basis | 21 / 21 | — |
| Transform3D | 13 / 13 | — |
| Projection | 26 / 26 | — |
| Color | 22 / 26 | `hex64`、`to_abgr64`、`to_argb64`、`to_rgba64` |
| StringName | 102 / 110 | `md5_buffer`、`md5_text`、`sha1_buffer`、`sha1_text` |
| NodePath | 11 / 11 | — |
| Callable | 20 / 21 | `hash` |
| Signal | 10 / 10 | — |
| Dictionary | 34 / 34 | — |
| Array | 51 / 51 | — |
| PackedByteArray | 67 / 69 | `get_string_from_multibyte_char`、`get_string_from_wchar` |
| PackedInt32Array | 23 / 23 | — |
| PackedInt64Array | 23 / 23 | — |
| PackedFloat32Array | 23 / 23 | — |
| PackedFloat64Array | 23 / 23 | — |
| PackedStringArray | 23 / 23 | — |
| PackedVector2Array | 23 / 23 | — |
| PackedVector3Array | 23 / 23 | — |
| PackedColorArray | 23 / 23 | — |
| PackedVector4Array | 23 / 23 | — |

## 3D 导出器

3D 编译器独立处理动态调用。这里只统计可进入导出流程的类型，具体方法以对应的回放测试和分项文档为准。

### 场景节点（73）

`AnimatableBody3D`、`AnimatedSprite2D`、`AnimatedSprite3D`、`AnimationPlayer`、`Area3D`、`AudioListener3D`、`AudioStreamPlayer`、`AudioStreamPlayer3D`、`BoneAttachment3D`、`Button`、`CPUParticles3D`、`CSGBox3D`、`CSGCombiner3D`、`CSGCylinder3D`、`CSGMesh3D`、`CSGPolygon3D`、`CSGSphere3D`、`CSGTorus3D`、`Camera3D`、`CanvasLayer`、`CenterContainer`、`CharacterBody3D`、`CollisionShape3D`、`ColorRect`、`Control`、`DirectionalLight3D`、`GPUParticles3D`、`GridContainer`、`GridMap`、`HBoxContainer`、`HTTPRequest`、`Label`、`Label3D`、`Marker2D`、`Marker3D`、`MeshInstance3D`、`MultiMeshInstance2D`、`MultiMeshInstance3D`、`MultiplayerSpawner`、`MultiplayerSynchronizer`、`NavigationAgent3D`、`NavigationLink3D`、`NavigationRegion3D`、`Node`、`Node2D`、`Node3D`、`OmniLight3D`、`Panel`、`PanelContainer`、`Path3D`、`PathFollow3D`、`Polygon2D`、`ProgressBar`、`RayCast3D`、`RemoteTransform2D`、`RemoteTransform3D`、`ResourcePreloader`、`ShapeCast3D`、`Skeleton3D`、`SpotLight3D`、`Sprite2D`、`Sprite3D`、`StaticBody3D`、`SubViewport`、`SubViewportContainer`、`TextureButton`、`TextureRect`、`Timer`、`Trail3D`、`VBoxContainer`、`VisibleOnScreenEnabler3D`、`VisibleOnScreenNotifier3D`、`WorldEnvironment`

### 其他原生类型（116）

`AStar2D`、`AStar3D`、`AStarGrid2D`、`Animation`、`AnimationLibrary`、`ArrayMesh`、`AtlasTexture`、`AudioBusLayout`、`AudioEffectAmplify`、`AudioEffectBandPassFilter`、`AudioEffectFilter`、`AudioEffectHighPassFilter`、`AudioEffectHighShelfFilter`、`AudioEffectLowPassFilter`、`AudioEffectLowShelfFilter`、`AudioEffectNotchFilter`、`AudioEffectPanner`、`AudioStreamGenerator`、`AudioStreamInteractive`、`AudioStreamMP3`、`AudioStreamOggVorbis`、`AudioStreamPolyphonic`、`AudioStreamRandomizer`、`AudioStreamSynchronized`、`AudioStreamWAV`、`BitMap`、`BoxMesh`、`BoxShape3D`、`CapsuleMesh`、`CapsuleShape3D`、`ConcavePolygonShape3D`、`ConfigFile`、`ConvexPolygonShape3D`、`Curve`、`Curve3D`、`CurveTexture`、`CurveXYZTexture`、`CylinderMesh`、`CylinderShape3D`、`Environment`、`FontFile`、`Gradient`、`GradientTexture1D`、`GradientTexture2D`、`HTTPClient`、`ImageTexture`、`InputEventAction`、`InputEventGesture`、`InputEventJoypadButton`、`InputEventJoypadMotion`、`InputEventKey`、`InputEventMagnifyGesture`、`InputEventMouseButton`、`InputEventMouseMotion`、`InputEventPanGesture`、`InputEventScreenDrag`、`InputEventScreenTouch`、`InputEventShortcut`、`JSON`、`KinematicCollision3D`、`MeshLibrary`、`MultiMesh`、`NavigationMesh`、`NavigationPathQueryParameters3D`、`NavigationPathQueryResult3D`、`ORMMaterial3D`、`OfflineMultiplayerPeer`、`PanoramaSkyMaterial`、`ParticleProcessMaterial`、`PhysicsCastMotionResult3D`、`PhysicsCollideShapeResult3D`、`PhysicsGetRestInfoResult3D`、`PhysicsIntersectPointResult3D`、`PhysicsIntersectRayResult3D`、`PhysicsIntersectShapeResult3D`、`PhysicsMaterial`、`PhysicsPointQueryParameters3D`、`PhysicsRayQueryParameters3D`、`PhysicsShapeQueryParameters3D`、`PhysicsTestMotionParameters3D`、`PhysicsTestMotionResult3D`、`PlaneMesh`、`PrismMesh`、`ProceduralSkyMaterial`、`QuadMesh`、`RandomNumberGenerator`、`RefCounted`、`Resource`、`SceneMultiplayer`、`SceneReplicationConfig`、`Shader`、`ShaderMaterial`、`Shortcut`、`Skin`、`SkinReference`、`Sky`、`SphereMesh`、`SphereShape3D`、`SpriteFrames`、`StandardMaterial3D`、`StyleBoxEmpty`、`StyleBoxFlat`、`StyleBoxTexture`、`SurfaceTool`、`Texture2D`、`Theme`、`TorusMesh`、`Translation`、`ViewportTexture`、`WebRTCMultiplayerPeer`、`WebRTCPeerConnection`、`WebSocketMultiplayerPeer`、`WebSocketPeer`、`WorldBoundaryShape3D`、`ZIPPacker`、`ZIPReader`

### 单例（17）

`AudioServer`、`DisplayServer`、`Engine`、`Geometry2D`、`Input`、`InputMap`、`Marshalls`、`NavigationServer3D`、`OS`、`PhysicsServer3D`、`ProjectSettings`、`RenderingServer`、`ResourceLoader`、`ResourceSaver`、`Time`、`TranslationServer`、`WorkerThreadPool`
