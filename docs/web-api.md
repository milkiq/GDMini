# Web 与小游戏 API 清单

脚本从 Godot 4.8.stable.official.6b1d9928d 的 ClassDB 读取签名，并加载导出器实际使用的功能清单。统计单位是注册名称。同名重载只计一次，属性及其访问方法分别统计。部分参数、资源格式和运行阶段仍有限制，行为验证见[兼容范围与复测方法](web-compatibility.md)。

## 相对 `ac022eb` 的 2D 注册变化

| 类别 | 原有 | 当前 | 新增 | 移除 |
| --- | ---: | ---: | ---: | ---: |
| 类方法、静态方法与虚方法 | 1020 | 3730 | 2710 | 0 |
| 属性 | 446 | 1149 | 703 | 0 |
| 信号 | 57 | 157 | 100 | 0 |
| 内建类型方法 | 183 | 975 | 792 | 0 |
| 全局函数 | 63 | 110 | 47 | 0 |

## 常用类抽查

每格为已注册数 / 所选类直接声明的名称数。筛选范围由 `scripts/web_coverage.py` 中的 GROUPS 给出。这份范围包含待实现的常用类，也保留了所选类中 Web 可能无法提供的方法。方法与属性名称的数量不代表项目支持率。

| 分组 | 类 | 方法 | 属性 | 信号 |
| --- | ---: | ---: | ---: | ---: |
| 资源、场景与节点 | 16 / 16 | 329 / 720 | 70 / 166 | 31 / 48 |
| 输入与交互 | 14 / 14 | 190 / 236 | 66 / 66 | 4 / 4 |
| 存档与网络 | 19 / 19 | 280 / 355 | 32 / 43 | 14 / 14 |
| 宿主与语言 | 10 / 10 | 130 / 533 | 9 / 19 | 1 / 2 |
| 二维渲染 | 22 / 22 | 422 / 536 | 190 / 219 | 10 / 10 |
| 地图与运动 | 14 / 15 | 310 / 680 | 68 / 95 | 7 / 14 |
| 二维物理 | 13 / 13 | 301 / 413 | 86 / 90 | 18 / 18 |
| 动画与音频 | 14 / 14 | 304 / 372 | 53 / 62 | 21 / 23 |
| 界面与文本 | 31 / 34 | 766 / 1520 | 229 / 402 | 50 / 83 |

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
| Callable | 18 / 21 | `hash`、`rpc`、`rpc_id` |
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

### 场景节点（61）

`AnimatableBody3D`、`AnimationPlayer`、`Area3D`、`AudioListener3D`、`AudioStreamPlayer`、`AudioStreamPlayer3D`、`BoneAttachment3D`、`Button`、`CPUParticles3D`、`CSGBox3D`、`CSGCombiner3D`、`CSGCylinder3D`、`CSGMesh3D`、`CSGPolygon3D`、`CSGSphere3D`、`CSGTorus3D`、`Camera3D`、`CanvasLayer`、`CenterContainer`、`CharacterBody3D`、`CollisionShape3D`、`ColorRect`、`Control`、`DirectionalLight3D`、`GPUParticles3D`、`GridContainer`、`GridMap`、`HBoxContainer`、`HTTPRequest`、`Label`、`Label3D`、`Marker2D`、`Marker3D`、`MeshInstance3D`、`MultiMeshInstance2D`、`MultiMeshInstance3D`、`Node`、`Node2D`、`Node3D`、`OmniLight3D`、`Panel`、`PanelContainer`、`Path3D`、`PathFollow3D`、`Polygon2D`、`ProgressBar`、`RayCast3D`、`ShapeCast3D`、`Skeleton3D`、`SpotLight3D`、`Sprite2D`、`Sprite3D`、`StaticBody3D`、`SubViewport`、`SubViewportContainer`、`TextureButton`、`TextureRect`、`Timer`、`Trail3D`、`VBoxContainer`、`WorldEnvironment`

### 其他原生类型（104）

`AStar2D`、`AStar3D`、`AStarGrid2D`、`Animation`、`AnimationLibrary`、`ArrayMesh`、`AtlasTexture`、`AudioBusLayout`、`AudioEffectAmplify`、`AudioEffectBandPassFilter`、`AudioEffectFilter`、`AudioEffectHighPassFilter`、`AudioEffectHighShelfFilter`、`AudioEffectLowPassFilter`、`AudioEffectLowShelfFilter`、`AudioEffectNotchFilter`、`AudioEffectPanner`、`AudioStreamGenerator`、`AudioStreamInteractive`、`AudioStreamMP3`、`AudioStreamOggVorbis`、`AudioStreamPolyphonic`、`AudioStreamRandomizer`、`AudioStreamSynchronized`、`AudioStreamWAV`、`BitMap`、`BoxMesh`、`BoxShape3D`、`CapsuleMesh`、`CapsuleShape3D`、`ConfigFile`、`ConvexPolygonShape3D`、`Curve`、`Curve3D`、`CurveTexture`、`CurveXYZTexture`、`CylinderMesh`、`CylinderShape3D`、`Environment`、`FontFile`、`Gradient`、`GradientTexture1D`、`GradientTexture2D`、`HTTPClient`、`ImageTexture`、`InputEventAction`、`InputEventJoypadButton`、`InputEventJoypadMotion`、`InputEventKey`、`InputEventMouseButton`、`InputEventMouseMotion`、`InputEventScreenDrag`、`InputEventScreenTouch`、`JSON`、`KinematicCollision3D`、`MeshLibrary`、`MultiMesh`、`ORMMaterial3D`、`OfflineMultiplayerPeer`、`PanoramaSkyMaterial`、`ParticleProcessMaterial`、`PhysicsCastMotionResult3D`、`PhysicsCollideShapeResult3D`、`PhysicsGetRestInfoResult3D`、`PhysicsIntersectPointResult3D`、`PhysicsIntersectRayResult3D`、`PhysicsIntersectShapeResult3D`、`PhysicsMaterial`、`PhysicsPointQueryParameters3D`、`PhysicsRayQueryParameters3D`、`PhysicsShapeQueryParameters3D`、`PhysicsTestMotionParameters3D`、`PhysicsTestMotionResult3D`、`PlaneMesh`、`PrismMesh`、`ProceduralSkyMaterial`、`QuadMesh`、`RandomNumberGenerator`、`RefCounted`、`Resource`、`SceneMultiplayer`、`Shader`、`ShaderMaterial`、`Skin`、`SkinReference`、`Sky`、`SphereMesh`、`SphereShape3D`、`StandardMaterial3D`、`StyleBoxEmpty`、`StyleBoxFlat`、`StyleBoxTexture`、`SurfaceTool`、`Texture2D`、`Theme`、`TorusMesh`、`ViewportTexture`、`WebRTCMultiplayerPeer`、`WebRTCPeerConnection`、`WebSocketMultiplayerPeer`、`WebSocketPeer`、`WorldBoundaryShape3D`、`ZIPPacker`、`ZIPReader`

### 单例（16）

`AudioServer`、`DisplayServer`、`Engine`、`Geometry2D`、`Input`、`InputMap`、`Marshalls`、`OS`、`PhysicsServer3D`、`ProjectSettings`、`RenderingServer`、`ResourceLoader`、`ResourceSaver`、`Time`、`TranslationServer`、`WorkerThreadPool`
