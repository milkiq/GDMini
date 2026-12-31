# WebGL2 三维渲染

使用 `webgl3d` 构建 GL Compatibility 项目。浏览器和小游戏共享网格、材质和着色器代码。以下边界同样适用于运行时创建的对象。

## 光照和环境

- `DirectionalLight3D`、`OmniLight3D`、`SpotLight3D` 可同时参与着色。视口先按相机剔除遮罩过滤灯光，绘制时再按物体图层和 `light_cull_mask` 选择。每个物体每类最多使用 8 盏灯。超出上限时按场景顺序保留平行光，按物体原点距离选择点光和聚光灯。一个 `MultiMesh` 共享这次选择。
- 支持颜色、能量、负光、镜面反射强度、范围和衰减、聚光角和边缘衰减、位置光源的相机距离渐隐。空间着色器的 `light()` 按每个入选光源调用，可读 `LIGHT`、`LIGHT_COLOR`、`LIGHT_IS_DIRECTIONAL`、`ATTENUATION`、`SPECULAR_AMOUNT`。累加请使用 `DIFFUSE_LIGHT += ...` 或 `SPECULAR_LIGHT += ...`。参见 [Godot 空间着色器内置变量](https://docs.godotengine.org/en/stable/tutorials/shaders/shader_reference/spatial_shader.html)。
- 每个视口只为第一盏入选且开启阴影的平行光生成一张阴影图。支持投影遮罩、反面剔除、偏移、透明度、模糊和最远距离。未实现级联阴影、点光及聚光灯阴影、投影纹理、区域光和物理光照单位。
- 阴影图优先使用 24 位深度纹理，其次尝试 16 位深度纹理。宿主无法挂载深度纹理时，渲染器会尝试把深度写入 RGBA8 纹理的 R、G 通道，配合 16 位深度缓冲绘制。此时阴影边缘可能有差异。如果三种方式都不可用，场景会继续渲染并跳过阴影，WebGL 上下文恢复后再尝试。
- 相机可以覆盖 `WorldEnvironment` 的环境。支持背景色及能量、关闭环境光或使用背景色、指定颜色或天空、指数雾、深度雾、高度雾和近似太阳散射。`fog_sky_affect` 独立控制天空和纯色背景上的雾，透明视口会跳过背景绘制。反射探针、实时全局照明和体积雾尚未实现。
- [Environment](https://docs.godotengine.org/en/stable/classes/class_environment.html) 支持曝光、白点和 Linear、Reinhard、Filmic、ACES、AgX 五种 SDR 色调映射。AgX 单独使用 `tonemap_agx_white` 和 `tonemap_agx_contrast`。天空和几何体按线性颜色计算，叠加雾后变换到屏幕颜色。没有雾的纯色背景沿用 Compatibility 的直接清屏路径。未实现 HDR 屏幕输出、自动曝光和完整后处理链。

空间着色器中 `OUTPUT_IS_SRGB` 为 `false`，`ALBEDO` 等颜色使用线性值，渲染器在输出时统一编码为 sRGB。`canvas_item` 中该标志为 `true`，直接输出 `COLOR`。完成 `npm run build` 和 `npm ci --prefix compat --ignore-scripts` 后，设置 `CHROME` 指向浏览器可执行文件并运行 `node compat/spatial-color.cjs`，可单独检查这两条路径的中灰像素。

## 天空和全景图

在 `WorldEnvironment.environment` 或 `Camera3D.environment` 选择 `Environment.BG_SKY`，设置 `Sky.sky_material`。每个视口使用独立的相机和环境，透明视口可继续接收天空光照。支持 `sky_rotation`、`sky_custom_fov`、天空对环境光的贡献、反射来源和 `fog_sky_affect`。

- [ProceduralSkyMaterial](https://docs.godotengine.org/en/stable/classes/class_proceduralskymaterial.html) 支持天空与地面颜色、地平线、过渡曲线、能量、覆盖贴图、抖动和太阳。最多绘制四个太阳。`DirectionalLight3D.sky_mode` 可选择只照亮场景、只绘制太阳或两者都开启。`light_angular_distance` 控制太阳圆盘的角直径。
- [PanoramaSkyMaterial](https://docs.godotengine.org/en/stable/classes/class_panoramaskymaterial.html) 支持等距柱状投影的普通贴图和 Godot 能导入的 `.hdr`、`.exr`，可设置过滤及能量。天空照明和粗糙反射使用方向采样和预生成的 mipmap 近似，不包含预滤波辐照度立方图。`Sky.process_mode` 和 `radiance_size` 保留属性值。尚未实现 `PhysicalSkyMaterial` 或自定义 `shader_type sky`。
- HDR 贴图由 Godot 生成 [RGBE9995](https://docs.godotengine.org/en/stable/classes/class_image.html) 和各级 mipmap，通过两个不透明 PNG 传送四个字节，避免宿主对透明通道预乘。WebGL 2 使用 [RGB9_E5](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/texImage2D) 直接采样，可保留大于 1 的辐亮度。共享指数会限制暗部精度，不保留负值和独立透明通道。`Texture2D.get_image()` 支持读取 HDR 像素，转到普通画布或 RGBA8 时超出范围的值会被截断。加载时需要容纳两张传输图、合并后的像素以及 GPU 纹理，移动设备建议先用低分辨率全景图测量峰值。

## 自定义矩阵参数

使用 `ShaderMaterial.set_shader_parameter()` 时，单个 `mat3` 参数传入 `Basis`，单个 `mat4` 参数传入 `Transform3D`。两者都按列上传，平移量在第四列。未设置参数时使用单位阵。可省略初始值或显式写 `mat3(1.0)`、`mat4(1.0)`。暂不支持实例矩阵参数、矩阵数组、其他矩阵类型和其他初始化表达式。

## 几何与材质

- `BoxMesh`、`PlaneMesh`、`QuadMesh`、`SphereMesh`、`CapsuleMesh`、`CylinderMesh`、`TorusMesh`、`PrismMesh` 可在脚本里新建和修改。静态资源保留原版生成的顶点、索引、法线、切线、颜色和两套 UV 等可用通道，分包路径保留同样的数据。动态生成暂不自动展开光照贴图 UV2。
- `ArrayMesh` 和 `SurfaceTool` 支持顶点、法线、切线、顶点色、UV 和 UV2、骨骼索引、权重和索引，支持点、线、线带、三角形和三角带。可查询表面材质、数组、包围盒和三角面。`SurfaceTool` 支持三角扇、索引化、法线及切线生成，其切线计算使用局部三角形 UV，不保证与 Godot 的 MikkTSpace 逐顶点一致。自定义顶点通道暂未实现。模型导入、骨骼蒙皮和形状键详见[角色模型](spatial-skin.md)。
- `MultiMeshInstance3D` 支持三维变换、颜色、自定义数据、可见实例数和批量 `buffer`。对大批量实例优先整批更新，避免反复从单实例读取缓冲区。
- `StandardMaterial3D` 和 `ORMMaterial3D` 支持基础色、顶点色、自发光、法线、金属度、粗糙度、环境遮蔽、边缘光、背光和清漆等常用参数与纹理。支持 UV 缩放和偏移、面向相机、点大小、剔除、深度、混合、透明裁剪、透明预写深度、叠加材质和 `next_pass`。光照模型及屏幕空间透明哈希为近似实现，未覆盖视差、次表面散射、折射或完整 Godot 着色语言。

## 回归

先生成 TypeScript 构建产物并准备项目使用的 Godot 4.8 和 Recorder。以下命令在仓库根目录执行。

```sh
node node_modules/typescript/lib/tsc.js -p tsconfig.json
node tests/rendering3d.mjs
node tests/spatial_sky.mjs
python -B -X utf8 tests/rendering3d.py --mini
python -B -X utf8 tests/spatial_sky.py --mini
```

Python 测试创建临时场景，比较八种网格在原版与运行时生成的通道，检查脚本、序列化和导出。省略参数只测试模块，`--chrome` 增加浏览器像素检查，`--mini` 再增加微信、抖音和 TapTap 的 SDK 模拟环境。各目标检查多光源叠加、点光及聚光范围、着色器、自发光、透明裁剪、雾和实例颜色，并逐像素比较 WebGL 上下文恢复前后的静态画面。这些结果不代表手机真机性能或所有 GPU 驱动的表现。

`rendering3d.py --mini` 还会在 TapTap 模拟环境中禁用 `vertexAttrib3f`，并在上下文恢复时依次模拟仅支持 16 位深度、仅支持 RGBA、所有阴影目标不可用和缺少可选缓冲接口的情况，检查透明裁剪与投影结果。`rendering3d.mjs` 另外检查跨帧缓存和资源释放。

天空回归在原版运行脚本并对照资源属性和方法。画面检查包括默认程序化天空、朝向太阳的相机、金属与漫反射面板、子视口旋转全景图、HDR 和 EXR 在低能量下的颜色、五种色调映射、透明裁剪阴影以及雾对背景与物体的不同影响。
