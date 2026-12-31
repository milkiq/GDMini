# 更新日志

## v1.3.0 · 2027-01-01

GDMini 继续适配 **Godot 4.8-stable**。本版为微信 3D 小游戏增加了缩减主包和避开菜单的选项，修复了存档失败后无法重试、部分设备渲染异常和切回前台后无声等问题。

### 安装与升级

- **Windows x64** 推荐下载 [完整插件包](https://github.com/milkiq/GDMini/releases/download/v1.3.0/gdmini-godot-plugin-v1.3.0-full-win64.zip)，内含 Recorder 和 fontTools。保留工程里的 `gdmini.json`，整目录替换 `addons/gdmini/`，在项目设置中启用 GDMini，再执行预检并重新导出。
- 需要共享 Recorder 时，可搭配 [轻量包](https://github.com/milkiq/GDMini/releases/download/v1.3.0/gdmini-godot-plugin-v1.3.0-win64.zip) 与 [独立 Recorder](https://github.com/milkiq/GDMini/releases/download/v1.3.0/gdmini-recorder-4.8-win64.zip)。三个 ZIP 的校验值见 [SHA256SUMS.txt](https://github.com/milkiq/GDMini/releases/download/v1.3.0/SHA256SUMS.txt)。
- 插件需要 Python 3.10+ 和 Node.js 18+。图片优化需要 Pillow，2D MP3 转码需要支持 libmp3lame 的 FFmpeg。轻量包进行 3D 字体裁剪还需 fontTools。
- **Apple Silicon** 可按[源码构建说明](https://github.com/milkiq/GDMini/blob/v1.3.0/docs/build.md)配置 Godot.app 与原生 arm64 Recorder。命令行和源码版编辑器可识别对应的工具路径。本次仅提供 Windows x64 预编译包。（#42、#69）

### 三个默认关闭的选项

| 场景 | 启用方法 | 效果 |
| --- | --- | --- |
| 微信 3D 主包偏大 | 在 `gdmini.json` 中设置 `packages.startup_data` 为 `true` | 将静态场景数据和脚本字面量移入启动分包。加载校验失败时可以重试。启动分包仍计入启动总量。（#40） |
| 3D 网格表占用较大 | 在 `gdmini.json` 中设置 `packages.media.mesh_zlib` 为 `true` | 尝试无损压缩分包中的网格表，按实际落盘大小规划分包。预估收益不足时保留原格式。（#41） |
| 微信顶部菜单遮挡界面 | 在 `project.godot` 的 `[gdmini]` 段设置 `wechat/avoid_menu_button=true` | 让 `DisplayServer.get_display_safe_area()` 返回避开菜单整行的区域。控件仍需按安全区布局。（#48） |

开启分包选项后，请在 `report/packages.json` 中对比主包、启动总量与总包大小，并在目标设备检查加载耗时和内存占用。参见[分包配置](https://github.com/milkiq/GDMini/blob/v1.3.0/docs/packages.md)和[微信安全区](https://github.com/milkiq/GDMini/blob/v1.3.0/docs/spatial.md#微信顶部菜单避让)。

### 运行时与小游戏

- 存档写入暂时失败时保留本次会话的最新值，下一次显式保存会重试。普通文件和压缩文件可通过 `get_error()` 检查提交失败。读取异常时仍阻止覆盖旧档。（#30）
- 3D 导出后，通过实例动态读取脚本常量时也能找到继承的常量，并保持只读。（#31）
- 启动和前台触摸时尝试恢复挂起的 Web Audio，首次恢复被拒绝后可再次尝试。宿主同步触发帧回调时不再递归注册。（#39、#46）
- 独立获取像素倍率和窗口尺寸，修复部分高清设备画布分辨率过低的问题。macOS 浏览器中的 `ItemList` 支持按 Command 多选。（#47、#69）

### 渲染与性能

- 修正未开启拉伸时 `SubViewportContainer` 的最小尺寸。子视口申请 24 位深度缓冲失败时改试 16 位，并释放失败的分配。（#32、#38）
- TapTap 缺少部分顶点接口时仍可渲染 3D 场景。阴影贴图依次尝试 24 位、16 位和 RGBA 编码，均不可用时跳过阴影并继续绘制。
- 修正空间着色器的 `OUTPUT_IS_SRGB`，避免重复编码。解决阶段函数与同名 `varying` 的冲突。支持用 `Basis` 和 `Transform3D` 分别设置单个 `mat3` 和 `mat4` 参数。（#33、#37、#45）
- 运行时创建的 `ImageTexture` 持有独立像素快照，支持同尺寸更新。`draw_style_box` 保留绘制时的样式。首尾重复的多边形可以正常填充并保留闭合描边。（#34、#35、#36）
- 3D 界面按绘制顺序合批相邻的线条、圆和圆弧，复用缓冲。`MultiMesh` 局部修改时只上传发生变化的实例区间。（#43、#44）

### 构建与验证

- macOS 无头导入在没有启用导入插件时暂缓打开主场景，避免粒子材质在编辑器退出时触发错误。修复 Git 后台维护引起的偶发测试误报。（#68、#69）
- 发布前对解压后的完整包和轻量包执行启动检查，并在完整 P6 回归后再次校验 ZIP。小游戏自动化覆盖使用模拟宿主，包体、权限和性能仍需在目标设备复核。

[查看自 v1.2.1 以来的全部变更](https://github.com/milkiq/GDMini/compare/v1.2.1...v1.3.0)
