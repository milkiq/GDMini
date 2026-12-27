# 二维绘制与粒子

小游戏项目可在 `canvas2d` 和 `webgl2` 后端使用渐变、画布分层、多边形、粒子与 `CanvasModulate`。有 `PointLight2D`、`DirectionalLight2D` 或光照遮挡的项目请选 `--renderer webgl2`。导出器会用 `LIGHT_RENDERER` 提示不支持的 Canvas2D 组合。

## 画布和材质

| 功能 | 兼容范围 |
| --- | --- |
| `CanvasLayer` | 图层顺序、显示和隐藏、`visibility_changed`、位移、旋转、缩放、`transform`、`follow_viewport_enabled`、`follow_viewport_scale` 和 `get_final_transform()`。跟随缩放的实际绘制以视口中心为支点，脚本查询按 Godot 的局部原点规则计算。 |
| `Polygon2D` | 顶点与偏移、纯色、顶点色、纹理、独立 UV、纹理偏移、旋转和缩放、子多边形索引、内部顶点、反向填充及边界宽度。反向填充可用顺时针或逆时针轮廓。 |
| `CanvasTexture` | 通过同一组 UV 取漫反射、法线和高光贴图。可切换贴图、调整高光颜色及光泽度，指定最近邻或线性过滤。普通静态漫反射纹理可沿用单张图片的打包方式。 |
| `CanvasItemMaterial` | 常规、`UNSHADED`、`LIGHT_ONLY`，以及粒子序列帧。内置光照可以接在现有 `canvas_item` 片元程序之后，也识别 `render_mode unshaded` 和 `light_only`。 |

`Polygon2D.antialiased` 保留属性，边缘覆盖由所选后端决定。未实现自定义画布视口、二维骨骼变形和自定义着色器 `light()`。`CanvasTexture` 使用整张贴图，不能再嵌套 `CanvasTexture` 或裁剪过的图集。带 mipmap 的过滤模式按最近邻或线性处理，不支持镜像重复。

## 光照和遮挡

- `CanvasModulate` 对当前画布生效。每个画布使用第一个可见的环境调色节点。默认图层为 1 的 `CanvasLayer` 可以让界面保持原色。
- `PointLight2D` 支持光斑纹理、局部偏移、缩放、能量、颜色、高度及加、减、混合三种模式。按图层、最终 Z、光斑包围盒和 `CanvasItem.light_mask` 筛选。`DirectionalLight2D` 按图层和方向作用于整个画布，遵循 Godot 4.8 Compatibility 的方向光规则。
- 单次绘制最多选取 8 盏相交的灯，方向光优先。自定义采样器、法线、高光和阴影也会占用 WebGL2 的纹理单元。超过可用上限时跳过后续点光源。
- `LightOccluder2D` 和 `OccluderPolygon2D` 支持开放线段、闭合多边形、正反面剔除及遮挡掩码。点光源按角度、方向光按屏幕横截面建立距离表，每盏投影灯使用 1024 个深度样本。静止画面复用上次计算，移动灯或遮挡物、切换可见性及修改顶点都会更新。
- 阴影支持颜色、无过滤、5 次或 13 次采样及平滑宽度。光斑与阴影边缘可能与原版不同。`sdf_collision` 只保留属性，没有生成带符号距离场。

## 渐变和曲线

`Gradient` 支持增删色标、反转、颜色和位置数组、常量、线性、三次插值，以及 sRGB、线性 sRGB 和 Oklab。`GradientTexture1D` 和 `GradientTexture2D` 支持脚本新建和动态更新。二维纹理支持线性、径向、方形和锥形填充，`repeat` 控制渐变本身的重复方式。静态图片可复用 Godot 导出的像素，修改渐变或布局后才重新生成。画布贴图采用 RGBA8，不支持 HDR 渐变。

`Curve` 支持点编辑、自由和线性切线、自定义值域、采样与烘焙。`CurveTexture`、`CurveXYZTexture` 可为粒子提供标量或三通道曲线。粒子使用浮点采样，直接绘制曲线纹理时将结果限制到可显示的颜色范围。

## 粒子

- `CPUParticles2D` 支持点、圆内、球面投影、矩形、点数组、定向点数组与环形发射。可为选中的发射点提供颜色和方向。支持各参数最小值和最大值、线性、径向与切向加速度、轨道运动、阻尼、角速度、初始角度、沿速度对齐、分轴缩放、初始与生命周期颜色、色相变化、精灵表动画和 `convert_from_particles()`。
- `GPUParticles2D` 使用 `ParticleProcessMaterial`。支持点、球体、球面、盒和环形发射，数量比例、局部或世界坐标、固定帧率、预热、单次发射、种子、重启、手动发射和 `finished`。材质可使用颜色与透明度曲线、速度限制、按速度缩放、独立 XY 缩放及序列帧。`capture_rect()` 根据当前绘制内容计算。
- 两类节点都由场景时钟驱动 JavaScript 模拟，绘制时不重复推进。`GPUParticles2D` 的模拟仍消耗 CPU 时间。建议在目标小游戏设备上根据发射量和曲线数量检查帧耗时。固定种子用于在 GDMini 内复现，环形和点数组抽样、GPU 随机序列、曲线离散化与排序可能和原版有差异。
- 尚未实现 GPU 粒子着色器、发射点纹理、碰撞、吸引器、轨迹、湍流和子发射器。`visibility_rect` 保留设置，未按该矩形停止离屏模拟。

## 验证

```sh
node node_modules/typescript/lib/tsc.js -p tsconfig.json
node tests/canvas_lights.mjs
node tests/particle_effects.mjs
python -B -X utf8 tests/canvas_lights.py --mini --native-window
python -B -X utf8 tests/particle_effects.py --mini --native-window
```

Python 测试会生成独立的小场景，先与 Godot 4.8 的脚本结果对照。`--chrome` 运行浏览器绘制，`--mini` 另检查微信、抖音和 TapTap 导出包和未使用模块裁剪。`--native-window` 需要图形环境，会截取原版 Compatibility 窗口做像素对照。导出验证不代表在每种小游戏真机上完成了性能和画面验收。
