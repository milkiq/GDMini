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

当前范围不含压缩纹理、图像文件编解码、GPU 端 mipmap 采样、生成 mipmap 时保持透明度覆盖率、重复贴图越界采样、视口读回和 HDR 显示。

## 验证

构建运行时后执行以下命令。第二项用真实 Godot 4.8 比较图像数据和全部 16 种格式，再用 Chrome 读取两个渲染后端的显示像素。

~~~sh
node --test tests/web-image.test.mjs
python -B -X utf8 tests/web_image.py --chrome
~~~
