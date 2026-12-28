# 2D 运行时图像和动态贴图

脚本可以在内存里画图，再用同一张贴图更新多个精灵、图集区域或 UI。像素处理只用 JavaScript 数组与类型化数组，不需要 DOM。链接器按实际调用保留图像、贴图、资源通知与精灵透明度检测功能。

~~~gdscript
extends Sprite2D

var pixels := Image.create_empty(64, 64, false, Image.FORMAT_RGBA8)
var live: ImageTexture

func _ready():
    pixels.fill(Color(0, 0, 0, 0))
    pixels.fill_rect(Rect2i(4, 4, 32, 16), Color(0, 1, 0))
    live = ImageTexture.create_from_image(pixels)
    texture = live

func mark_pixel(point: Vector2i):
    pixels.set_pixelv(point, Color(1, 0, 0))
    live.update(pixels)
~~~

## 支持范围

- 创建与复制支持 Image.new、create、create_empty、create_from_data、set_data、copy_from、duplicate、get_data。PackedByteArray、区域副本和已上传贴图各自持有独立数据。像素按行排列，多字节通道为小端。
- 格式覆盖 L8、LA8、R8、RG8、RGB8、RGBA8、RGBA4444、RGB565，以及 1 到 4 通道的单精度、半精度浮点格式。支持 convert、单像素读写、填色、裁剪、区域复制、遮罩复制、透明混合、翻转和 90°、180° 旋转。
- 支持透明度、通道与有效区域检测，RGBA8 透明边修补与预乘，亮度、对比度、饱和度调整，以及 RGB8、RGBA8、RGBH、RGBAH 的 sRGB 与线性互转。
- 支持 resize、resize_to_po2、shrink_x2 和最近邻、双线性、三次、三线性、Lanczos 插值。支持 CPU 端生成、查询和清除 mipmap。高阶滤波涉及浮点运算，在不同平台可能有舍入差异。
- ImageTexture.create_from_image 和 set_image 拷贝像素。update 需要宽高、格式和 mipmap 标志都一致。每次成功上传都会发出 changed。get_image 返回可单独修改的快照。set_size_override 支持修改逻辑尺寸。Sprite2D.is_pixel_opaque 支持普通精灵、帧和有效区域，含水平和垂直翻转。

## 渲染与限制

Canvas 2D 通过离屏画布写入像素，WebGL 2 上传预乘 RGBA8，均使用基础层渲染。每个动态贴图共用一个渲染缓存键，同一版在多处绘制只上传一次。离开当前帧的动态贴图缓存会释放，重新显示时从 CPU 副本恢复。静态图片和动态贴图的尺寸还受设备最大纹理尺寸限制。

从已导入的 Texture2D 或 AtlasTexture 读回图片时，浏览器与小游戏宿主需要可用的离屏 2D 画布和 getImageData。独立模块可在 display.readPixels(asset) 返回 {width, height, data}，data 为 RGBA8 像素。缺少读回能力时 get_image 返回 null，静态精灵透明检测按整张可见处理。宿主解码可能丢弃全透明像素的 RGB。动态 ImageTexture 的读回使用 CPU 副本。

单边最多 16384 像素，每张图像数据最多 256 MiB。此上限只检查单次图像存储，实际内存还包括脚本数组、临时副本与渲染资源。小游戏建议使用较小的图片并在批量绘制完后调用一次 update。常量中的非法尺寸、格式和插值模式会在构建时报告。运行时参数错误会抛出异常。

当前范围不含运行时压缩编码、通用图像文件编解码、GPU 端 mipmap 采样、生成 mipmap 时保持透明度覆盖率、重复贴图越界采样、视口读回和 HDR 显示。

## 动画纹理与占位纹理

当多个精灵或界面元素需要始终显示同一帧时，可以让它们共用一个 `AnimatedTexture`。导出器保留外部资源、场景子资源和图集切片的引用。每个游戏实例使用独立的绘制时钟。

~~~gdscript
extends Sprite2D

func show_pair(first: Texture2D, second: Texture2D):
    var cycle := AnimatedTexture.new()
    cycle.frames = 2
    cycle.set_frame_texture(0, first)
    cycle.set_frame_texture(1, second)
    cycle.set_frame_duration(0, 0.125)
    cycle.set_frame_duration(1, 0.25)
    texture = cycle
~~~

- 最多 256 帧，首次绘制的时间增量为零。后续使用未乘 `Engine.time_scale` 的绘制间隔，超过当前帧时长后才切换。`speed_scale` 可以取负值，`one_shot` 在播放方向的末帧停留。`pause` 期间继续累计经过的时间，手动设置 `current_frame` 则重置累计时间。
- 纹理尺寸、透明度和 `get_image()` 跟随当前帧。空帧的逻辑尺寸为 1×1，像素读取返回空值，绘制沿用上次有效帧。用动画作为图集底图或精灵区域时，固定裁切矩形应落在每一帧的尺寸内。
- `PlaceholderTexture2D` 可以直接设置 `size`，小数部分会被截去。绘制时缩放共享的 4×4 洋红黑棋盘，`get_image()` 返回空值。
- 通过 `NoiseTexture2D` 读取已导入资源的路径、尺寸、无缝拼接、反相、归一化和其他生成参数。像素来自导出时的原版 Godot。当前限于已有的共享 `FastNoiseLite` 栅格化路径，不支持脚本新建或重新生成、颜色渐变和法线贴图。`generate_mipmaps` 反映原资源设置，运行时只使用基础图像。
- 独立 TypeScript 调用可把同一个 `TextureClock` 传给 `new AnimatedTexture("", clock)` 和游戏服务 `{textureClock:clock}`。GDScript 导出会自动连接时钟。

## 已保存的便携压缩纹理

2D 项目可引用独立资源或场景内嵌的 `PortableCompressedTexture2D`。原版 Godot 在导出时将能解码为 8 位图像的基础层保存为 PNG。对于 Recorder 缺少解码器的 GPU 块压缩图像，仅当压缩字节的 SHA-256、尺寸、格式和 mip 层数匹配时，才复用本次临时导入中的原版解码结果。

- `get_compression_mode()`、`get_format()` 和 `has_alpha()` 反映源纹理元数据，`get_image()` 返回实际解码后的基础图像。例如，S3TC 源纹理的格式值和读回图像的 RGBA8 格式值可以不同。
- `size_override` 保留浮点向量，读取和设置也可使用 `get_size_override()` 与 `set_size_override()`。整图宽高不变。区域采样按 GLES3 的整数覆盖尺寸换算坐标，裁切区域须落在有效尺寸内。
- 支持已保存且包含有效图像数据的资源。运行时没有图片压缩器，不提供 `create_from_image()`、压缩缓冲区保留设置或重新编码。原版无法解码的资源在构建时报告错误。

## 验证

构建运行时后执行以下命令。第二项用真实 Godot 4.8 比较图像数据和全部 16 种格式，再用 Chrome 读取两个渲染后端的显示像素。最后一项使用 Pillow 读取导出包里的 PNG，并与原版无损、有损和 S3TC 样本逐项对照。

~~~sh
node --test tests/web-image.test.mjs
python -B -X utf8 tests/web_image.py --chrome
node --test tests/texture-frames.test.mjs
python -B -X utf8 tests/web_texture_frames.py
~~~
