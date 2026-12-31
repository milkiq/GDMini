# 3D 导出与验证

GDMini 3D 把 Godot 4.8 的场景、资源和 GDScript 编译成静态 JavaScript 和本地资源文件。浏览器、微信、抖音和 TapTap 通过 WebGL 2 渲染。ESM 模块提供相同的游戏逻辑，便于接入自定义宿主和自动化测试。

使用 [Godot 构建台或标准导出预设](spatial-editor.md) 时，选择 **GDMini 3D**。命令行用 `--renderer webgl3d` 选择这条导出流程。已有的 `webgl2` 和 `canvas2d` 选项仍用于 2D。

角色与关卡示例可参考 [3D 精灵](spatial-sprites.md)、[区域、代理与导航连接](spatial-navigation.md)、[远程变换](remote-transforms.md)、[屏幕可见性](spatial-visibility.md) 和 [CSG](spatial-levels.md)。

## JS Runtime 架构

3D 沿用 GDMini 的离线编译、纯 JavaScript 运行和平台适配分层。游戏端直接使用宿主提供的 WebGL 2，未引入 Three.js、Babylon.js、Godot Wasm、Planck 或 Rapier。Godot 的接口语义和部分数学算法是实现参考，许可见 [第三方说明](../THIRD_PARTY_NOTICES.md)。

| 阶段 | 实现与边界 |
| --- | --- |
| 工程导出 | 官方 Godot 读取场景，配套 Recorder 记录脚本指令。[3D 编译器](../build/spatial_script.py) 生成静态 JS 函数和类表，[资源处理](../build/spatial_media.py) 生成媒体和分包。esbuild 与 Acorn 只在构建时运行。 |
| 游戏逻辑 | [SpatialGame](../engine/spatial/runtime.ts) 复用对象、信号、SceneTree、Tween、基础值类型、视口映射和输入事件。3D 节点、投影、材质、网格以及部分脚本方法由空间模块实现。 |
| 渲染 | [SpatialRenderer](../engine/spatial/renderer.ts) 协调 3D 场景、子视口和 2D 界面。[WorldRenderer](../engine/spatial/world-render.ts) 收集绘制命令，[着色器转换](../engine/spatial/shader.ts) 生成 GLSL，[Device](../engine/spatial/gpu.ts) 管理 GPU 资源和绘制调用。 |
| 平台接入 | [宿主接口](../engine/spatial/contracts.ts) 隔离图像、字体、音频、存档等能力。[平台启动](../hosts/spatial.mjs) 处理画布、输入、资源挂载、帧循环和上下文恢复。模块导出省略平台启动和渲染器。 |

`webgl3d` 使用独立的场景读取、脚本生成和游戏入口。[打包器](../build/pack.mjs) 根据导出的节点、资源和脚本引用选取能力，交由 esbuild 移除未引用代码。动画、骨骼、形状键、粒子和曲线资源分别按需打包。浏览器和小游戏还可移除未使用的 `SurfaceTool` 和实例绘制。ESM 模块为宿主创建几何体保留 `SurfaceTool` 和 `MultiMesh`。3D 与 2D 的特性推导和兼容性检查有差异。可在 `report/modules.json` 核对进入产物的原始模块及其贡献字节数，在 `report/packages.json` 核对实际包大小。

## 在工作区构建

需要官方 Godot 4.8-stable、与当前工具锁配套的 Recorder、Python 3.10+ 和 Node.js 18+。从源码构建时先按[源码构建与测试](build.md)准备工具并执行 `npm run build`。如果有旧版 Recorder，请安装或构建新版。导出时会检查二进制摘要。

小游戏默认按平台压缩贴图、裁剪字体，并无损打包部分网格数据。在实际构建所用的 Python 里运行 `python -m pip install Pillow fonttools` 即可安装依赖。浏览器与模块默认保留原媒体。可用 `--compact-3d` 开启压缩，或用 `--no-compact-3d` 关闭。

网格压缩只处理能逐项还原并节省空间的长数组。顶点属性和形状键使用原始 32 位浮点数，骨骼与顶点索引按范围使用 16 或 32 位无符号整数。主包和分包共用解码方式。报告中 `media.encodings` 的 `mesh-f32`、`mesh-u16`、`mesh-u32` 记录序列化前后的通道字节数，最终包体还取决于代码压缩、解码器和资源复用。

制作自带字体裁剪工具的完整插件时，可先运行 `python -m pip install --target .local/spatial-tools fonttools==4.69.1`，再执行 `npm run build:plugin:full -- --fonttools-dir .local/spatial-tools`。这个选项只把纯 Python 模块和许可文件加入完整插件。目标开发机仍需安装 Pillow。

下面的命令在 GDMini 根目录执行。`--out` 需要新的或空的目录，支持在交付前查看编译报告。

```powershell
python -B -X utf8 build/cli.py examples/spatial --renderer webgl3d --target browser --out .work/orbit
python -B -X utf8 build/cli.py examples/spatial --renderer webgl3d --target wechat --review
python -B -X utf8 build/cli.py examples/spatial --renderer webgl3d --target wechat --out .work/orbit-wechat
```

- `payload/` 是运行目录，`export.zip` 以该目录的内容为根。只交付其中一份即可。`report/` 含工程元数据和生成代码，留作开发诊断。
- `report/result.json` 记录状态、节点、脚本、着色器、资源和模块信息。`report/packages.json` 包含最终文件大小、压缩记录、包体预算和资源归属。大小按平台开发者工具二次编译前的实际字节计算。
- `--review` 进行一次真实编译并返回预检结果。`--check --out <新目录>` 保留报告。超预算时不会生成可交付的目录或 ZIP。
- 重复构建可改用 `--deploy-dir <工程外目录> --zip-out <工程外文件.zip>`。使用已有 `gdmini.json` 时，加 `--config <文件>` 指定配置。
- 源工程只用于读取。编辑器导入和 Recorder 运行在暂存副本上。只构建可信工程。第三方编辑器插件仍需显式开启 `--trusted-plugins`。

## 运行产物

| 目标 | 使用方式 |
| --- | --- |
| `wechat`、`douyin`、`taptap` | 在对应开发者工具中导入含 `game.js`、`game.json` 和 `project.config.json` 的目录，配置自己的 AppID 或 Client ID。开启 WebGL 2 并检查分包和真机运行。 |
| `browser` | 将 `payload/` 作为静态站点根目录。资源按相对路径读取，需通过 HTTP(S) 访问，直接打开本地 HTML 可能被浏览器拦截。 |
| `module` | 从 `game.mjs` 导入 `createGame`，配置宿主后调用 `startGame()` 和 `step(delta)`。此目标不包含渲染器。图像采样、声音、测字、存档等功能依赖宿主提供的接口。 |

浏览器示例可用 `python -m http.server 8080 --bind 127.0.0.1 --directory .work/orbit/payload` 进行本地测试。点击画面可改变旋转方向。

## 支持范围

| 领域 | 当前覆盖 |
| --- | --- |
| 场景与几何 | `Node3D` 层级和变换、透视、正交与偏移视锥相机、射线与屏幕坐标换算、`MeshInstance3D`、`MultiMeshInstance3D`、`Sprite3D`、`Label3D`、`ArrayMesh`、`SurfaceTool`、盒体、平面、球体、四边形、圆柱、胶囊、圆环和棱柱网格 |
| [关卡几何](spatial-levels.md) | `GridMap`、`MeshLibrary`、脚本改格、实例批次和单元碰撞。CSG 支持原生预烘焙、运行时建模、布尔组合与三角网格碰撞 |
| [三维路径](spatial-levels.md#曲线与跟随) | `Curve3D` 运行时编辑、按弧长采样、倾斜与最近点，`Path3D` 和 `PathFollow3D` 支持循环及五种旋转模式 |
| [三维导航](spatial-navigation.md) | 已烘焙的 `NavigationMesh`、`NavigationRegion3D` 和 `GridMap` 单元导航，支持地图查询、分层寻路和路径元数据 |
| [渲染](rendering3d.md) | WebGL 2 深度、剔除、透明、实例化、平行光、点光和聚光灯累加、单盏平行光阴影、环境光、雾、程序化天空和全景天空、HDR 与 EXR 贴图、五种 SDR 色调映射、`StandardMaterial3D` 与 `ORMMaterial3D` 常用参数、部分 `spatial` 与 `canvas_item` 语法、工程内 `.gdshaderinc` |
| [角色模型](spatial-skin.md) | 由 Godot 导入 `.glb` 和 `.gltf`，支持 `Skeleton3D`、`Skin`、`BoneAttachment3D`、每顶点 4 或 8 个权重、独立实例形状键 |
| [三维动画](spatial-animation.md) | `AnimationPlayer`、`AnimationLibrary`、变换、骨骼、形状键、属性和事件轨道、自动播放、循环、队列和基础混合 |
| [三维精灵](spatial-sprites.md) | `Sprite3D` 分格、`AnimatedSprite3D` 帧动画、图集留白和公告板。可与同场景的二维精灵共享 `SpriteFrames` |
| [三维粒子](spatial-particles.md) | `CPUParticles3D` 以及使用 `ParticleProcessMaterial` 的 `GPUParticles3D`，由 JavaScript 模拟运动，WebGL 2 实例绘制，支持曲线与渐变纹理 |
| 界面和输入 | 常用 Control、容器、CanvasLayer、SubViewport、离屏文字绘制、鼠标与多点触控、可视区域变化、前后台暂停与恢复 |
| 脚本与数据 | GDScript 类、继承、信号、回调、等待、Tween、自动加载、资源目录枚举、CSV 翻译、`user://` 下单层文本存档 |
| 媒体 | 图像与字体、打包音频、浏览器和小游戏音频适配。可用的编解码器和字体加载接口取决于目标设备。 |

- 物理支持范围见 [3D 物理](physics3d.md)。渲染未覆盖完整 PBR、所有 Godot 着色器语法、粒子着色器或位置光源阴影。光照、阴影、字体和抗锯齿可能与原生 Godot 有差异。部分项目脚本调用和 GLSL 编译错误只有运行时才能发现。
- 3D 导出会索引工程内符合条件的脚本、场景和资产，用于运行时格式化资源路径和目录枚举。隐藏目录、`.gdignore` 目录和 `addons/` 不参与额外枚举。常量路径的 `res://` 文本读取支持 UTF-8 JSON、CSV、TXT。工程里无关的可导出资源也可能进入成品，请发布前核对资源表。
- 3D 与 2D 使用同一套[分包与依赖分析](packages.md)。默认自动识别可延后的异步请求，启动场景只等待启动分包及对应图像就绪。小游戏每个物理分包默认上限为 3,800,000 字节，可通过 `packages.startup_pack_bytes` 调整。`--package-strategy startup` 让所有资源在启动时就绪，`--single-package` 关闭分包。导出的 ESM 模块若暴露 `packageManifest`，需先启动 `PackageManager`。图片解码后的内存占用通常高于文件大小。
- 微信主包和分包在打包时按 ES2015 语法解析，并检查 3D 媒体扩展名。为避免开发者工具过滤 WebP 和 OTF，微信使用 JPEG、PNG 和 TrueType，关闭压缩时仍会按平台转换不兼容的格式。微信压缩模式下，大尺寸透明图使用 JPEG 色彩和独立的灰度 PNG 保存透明度。抖音与 TapTap 仍优先使用 WebP。各平台压缩都保留尺寸和透明通道，颜色可能有损。字体按导出文本裁剪，动态输入可能需要关闭压缩。建议在目标设备检查首屏耗时、峰值内存、音频解码、缺字、触摸定位与切后台恢复。

## 复现测试

运行 `npm run test:all` 检查运行时、着色器参数和模块边界。`npm run test:spatial` 使用配套的 Godot 与 Recorder 验证[独立样例](../examples/spatial)、预检、错误处理和编辑器预设。

按上面的命令导出浏览器样例后，可用本机 Chrome 验证 WebGL 2 绘制和上下文恢复。可通过 `CHROME` 指定可执行文件。

```powershell
npm ci --prefix compat --ignore-scripts
node compat/spatial.cjs .work/orbit/payload browser --restore
```

## 微信顶部菜单避让

微信 3D 小游戏默认使用系统安全区。如果整行按钮都需要避开右上角的菜单胶囊，在 `project.godot` 的 `[gdmini]` 段加入以下设置，然后重新导出。

```ini
[gdmini]
wechat/avoid_menu_button=true
```

在游戏中读取 `DisplayServer.get_display_safe_area()`。启用后，安全区上边取系统安全区顶部和菜单底边中较低的位置，左右边界和底边保持不变。返回值使用实际绘制缓冲的像素坐标，无需再乘设备倍率。窗口大小变化和回到前台时，宿主会重新查询菜单位置。菜单信息缺失或异常时沿用系统安全区。该选项不会自动移动控件，也不影响其他平台。
