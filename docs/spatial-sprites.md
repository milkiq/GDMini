# 三维精灵和图集

在 Godot 4.8 里给 `AnimatedSprite3D` 和 HUD 上的 `AnimatedSprite2D` 指定同一个 `SpriteFrames`，再用 `webgl3d` 导出。两个节点各自保存当前动画、帧索引、帧内进度和播放速度。修改共享资源中的帧会影响两个节点。

```gdscript
extends Node3D

@onready var actor: AnimatedSprite3D = $Actor
@onready var portrait: AnimatedSprite2D = $Portrait

func _ready():
    portrait.sprite_frames = actor.sprite_frames
    actor.billboard = BaseMaterial3D.BILLBOARD_FIXED_Y
    actor.play("walk")
    portrait.play_backwards("walk")
```

## 支持范围

- `SpriteFrames` 可以来自项目中的 `.tres`、`.res` 或场景内嵌资源。导出保留初始动画、帧率、单帧时长、空帧和纹理引用。支持运行时增删动画与帧、自动播放、手动定位、暂停、停止、倒放、变速、单次播放、循环和往返循环。
- `AnimatedSprite3D` 提供 `sprite_frames_changed`、`animation_changed`、`frame_changed`、`animation_looped` 和 `animation_finished`。动画按处理帧更新。一次播放完成时停在末帧，倒放完成时停在首帧。
- `Sprite3D` 和同场景的 `Sprite2D` 支持先截取区域再按 `hframes`、`vframes` 分格。可以通过 `frame` 或 `frame_coords` 换帧，监听 `frame_changed` 和 `texture_changed`。图集支持嵌套、透明边距和翻转。Canvas 上开启 `filter_clip` 或 `region_filter_clip_enabled` 可减少线性采样导致的邻格串色。
- 三维精灵支持 X、Y、Z 三个平面朝向、居中、偏移、像素尺寸、固定屏幕尺寸、双面、深度测试、光照、透明裁切和普通或固定 Y 轴的公告板。直接相邻的父子精灵会叠乘 `modulate`。关闭居中时，默认 Z 平面的锚点在左下角。
- `get_item_rect()` 返回像素坐标下的矩形。`Sprite3D` 同时使用区域和分格时，这个查询与原版一样返回整个区域。`get_aabb()` 则按实际帧、留白、平面和公告板计算本地三维包围盒。

目前导入共享的原生精灵资源。带脚本或开启 `resource_local_to_scene` 的精灵资源不在此路径的支持范围内。`generate_triangle_mesh()`、多重采样的透明边缘抗锯齿和各向异性采样未复现。透明哈希沿用空间材质的近似实现。

## 验证

先运行 `npm run build`。用 `node tests/spatial_sprites.mjs` 验证节点接口、图集裁剪以及浏览器包对分格、回放和图集模块的独立裁剪。

`python -B -X utf8 tests/spatial_sprites.py` 生成小型场景，在原版 Godot 4.8 中记录 38 帧的实际时间步、动画状态和信号，再用导出模块回放。该测试还读取由原版保存的压缩 `.res`。

加上 `--chrome` 可验证浏览器 WebGL 2 图像和上下文恢复。`--mini --native-window` 会同时运行微信、抖音和 TapTap 的本地适配层，并把结果与原版窗口的 800 × 600 截图逐像素比较。真机表现仍需在目标设备上确认。
