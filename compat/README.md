# GDMini 兼容性测试

本目录是开发工具。运行时、编辑器插件和正式游戏包不依赖此目录。测试只运行受信任的本地工程，Godot 导入和工具脚本可以执行代码。

## 快速检查与 P6 发布验证

源码开发和 CI 使用 Node.js 24 和 Python 3.12。锁文件中 Planck 的对等依赖 `stage-js@1.0.2` 要求 Node.js 24 或以上。使用已打包插件的环境要求仍见[插件说明](../README.md)。

在 SDK 根目录执行 `npm ci`、`npm run test:all`。快速检查包括编译、模块边界、单元测试、脚本运行时和失败用例。单元入口已收集 `p5_bench.test.cjs`。快速检查在单元组执行 `p6_aim.test.mjs`，完整 P6 在空间组执行它，每次只运行一遍。编辑器和原生对照另列。

```powershell
# Windows x64，在快速检查完成后运行
npm run setup:godot
npm run test:godot

# 若本机尚无锁定的 Recorder，先下载下文列出的配套独立 ZIP
$env:GDMINI_RECORDER_ZIP = 'D:\tools\gdmini-recorder-4.8-win64.zip'
python -B -X utf8 tests/ci_recorder.py
npm run test:native -- --jobs 3

# P6 还需要 Chrome 和 PATH 中带 libmp3lame 的 ffmpeg
npm ci --prefix compat --ignore-scripts
python -m pip install -r compat/requirements.txt
npm run test:release -- --jobs 3 --out .work/release-p6
# 只复核一次已成功的运行，保留原输出目录和同一份 SDK、用例
python -B -X utf8 compat/p6_ci.py --recheck --out .work/release-p6

# 有桌面和 OpenGL Compatibility 环境时，额外采集原版窗口与图像
python -B -X utf8 compat/p6_ci.py --live --samples 5 --out .work/release
```

每次采集选择新目录。`test:release` 运行失败用例和 `python -B -X utf8 compat/p6_ci.py` 的全部默认分组，包括官方无头 Godot、浏览器、编辑器、脚本、媒体和空间对照。可用 `CHROME` 和 `PW_CORE` 指定 Chrome 可执行文件和 playwright-core 包。必需项缺失会产生非零退出码，查看 `prerequisites.log`、`summary.json` 和 `junit.xml`。未启动的分组列在 `not_run`。SDK、脚本和空间分组成功时会在 `jobs.<分组>.not_run` 中列出未验证的可选项，控制台和 JUnit 也会输出 `SKIP`。

### 并行与发布校验

两个入口省略 `--jobs` 都会串行运行。Windows CI 使用 3 个工作进程，在同一台机器上共用已校验的工具和只读的编译结果，各组使用独立的临时目录和日志。日常检查用 `test:native -- --jobs 3 --preview <轻量包路径>`，同时验证解压后的预览、编辑器导出和六个专项。上传前复核预览包的 SHA-256。

发布先编译一次，打出轻量包、完整包和独立 Recorder，记录 SDK 与三个 ZIP 的摘要。先从完整包导出并启动四个 2D 宿主和 3D 浏览器场景，再检查两个解压后的插件和独立 Recorder。P6 通过 `--built-sdk` 核对本次打包的 SDK，避免再次编译。日常 CI 使用不同的版本号和轻量包，还允许旧版 Recorder，因此标签任务只复用锁定的工具缓存，重新验证发布包和全部必测项。

无头 P6 的 `--jobs` 可取 1 到 4。并行时先派发脚本、媒体、空间等独立分组。等构建矩阵和其他分组完成，再依次检查 SDK、浏览器手势和反例，避免并发负载干扰浏览器计时。`--live` 或 `--project` 需要串行运行。完成后按原顺序汇总 JUnit 和 JSON，核对各组报告、源码和测试输入，并离线复核证据。任何必测组失败、报告缺失，或发布前 ZIP 和校验清单与启动前不一致，都会阻止发布。

比较耗时时，在相同提交和缓存条件下分别运行串行与并行命令，使用不同输出目录。`summary.json` 的 `seconds` 记录从 P6 开始到分组和证据检查结束的墙钟时间，不含后续文件封存和离线复核。比较整条流水线请使用 Actions 作业的开始与结束时间。GitHub Actions 中手动运行 Release 只做验收，只有推送版本标签才会自动发布。

### Windows 长路径

Godot 的导入缓存文件名可能带有两段哈希。深层检出或报告目录可能让完整路径超过 259 个字符，清理 `.godot/editor` 时会出现 `WinError 145`。媒体测试将临时工程和扫描缓存放在 `GDMINI_TEMP` 下，默认使用 SDK 的 `.work`。每项测试有独立临时目录，报告和日志仍写到 `--out`。

长路径环境下，选择两个全新、可写的短路径。下面的 PowerShell 示例使用 D 盘，请按本机情况替换。

```powershell
$env:GDMINI_TEMP = (New-Item -ItemType Directory -Path D:\p6-01\tmp).FullName
npm run test:release -- --out D:\p6-01\run
```

### Recorder 和 CI 制品

- 在 [工具链锁](../build/toolchain.json) 的 `recorder_dir` 下准备 `binaries` 中的两份 Windows 文件。默认工具根为 `.local`，也可设置 `GDMINI_TOOLS`。独立 ZIP 的文件放在 `gdmini-recorder-4.8/`。相同版本的源码在不同环境编译可能产生不同哈希，v1.0.0 发布的 ZIP 也与当前锁不同。缓存中的损坏或不匹配文件会阻断检查。请改用全新的工具目录并重新运行 `npm run setup:godot` 与上述安装命令。
- GitHub Actions 冷缓存需要设置仓库变量 `GDMINI_RECORDER_URL`，指向允许向 CI 参与者分发的独立 ZIP 的 HTTPS 地址。变量和缓存中不要放访问凭据或私有项目。安装前逐个校验两个成员，恢复缓存后同样执行完整工具校验。工作流不会自动更新哈希。
- PR 始终运行快速检查。Windows 额外运行官方 Godot 的颜色、音频时钟对照和 ZIP 内的 API 校验。未提供 Recorder 且无缓存时，CI 摘要标记 `SKIP`，不运行依赖 Recorder 的编辑器和脚本等检查，也不上传插件。已提供的制品校验失败会使 CI 失败。只有解压后的轻量插件预检、导出和 60 步原生对照通过，才上传该 ZIP。使用轻量包仍要另配 Recorder。Linux 仅检查 ZIP 结构，产物不提供给用户。
- 发布只接受[当前配套的 Recorder](https://github.com/milkiq/GDMini/releases/download/recorder-4.8-p6-v6-web-projection/gdmini-recorder-4.8-win64.zip)。旧版可用于兼容检查，但不能打进完整插件。默认 P6、两个插件的解压验证、独立 Recorder 校验、完整包的四端 2D 启动和 3D 浏览器启动均通过后才可发布。无头运行不包含 `--live` 的原生窗口截图或真机验证。

### 旧版外部夹具

`python -B -X utf8 tests/verify.py .work/legacy/builds .work/legacy/records` 会执行仓库内的示例和编辑器对照。可选的 `holdout/game/project.godot` 和 `holdout/oracle.json` 未随仓库分发。两者均未提供时，输出 `SKIP held-out-repeat`，并在 `records/verification.json` 中记为 `holdout.status = not_run`。提供其一后必须补齐另一项。可用 `--holdout D:\fixtures\holdout` 显式要求这组验证。请放入可信的完整 `game/` 工程，并按 [dual.py](../tests/dual.py) 的格式提供与该工程对应的数值预期，例如 `{"ticks":60,"checks":[{"node":".","key":"total","value":9}]}`。空断言、无效数据和对照差异都会失败。

下文的 P1–P5 历史命令依赖相应归档。运行 `compat/run.py audit`、`compat/run.py verify` 或 `compat/ci.py --p5 --p6` 前，需从已审阅的归档恢复 `compat/golden/<digest>/`，摘要见 [baseline.lock.json](baseline.lock.json)。P6 独立入口直接使用仓库内的 [P6 参考数据](p6/reference/index.json)。

### 附加验收

若要求抖音和 TapTap 的工具证据，设置 `GDMINI_RSPUCK` 和 `GDMINI_TAPTAP` 为本机的编译脚本和 CLI 路径，加上 `--require-sdk douyin --require-sdk taptap`。微信和设备状态另列，浏览器中的 SDK 模拟不会记作真机通过。

`--project` 面向受信任的附加项目。只有配合 `--application --live` 才会运行 [特定项目验收](p6/application.py)，使用 [该测试的输入](../tests/application)，并在结果目录生成含项目美术与代码的构建物、图像、日志。请勿将专有项目结果上传到公开 CI。普通项目导出无需这些配置或测试。

## 选择比较方式

| 运行条件 | 验收依据 | 定位方式 |
|---|---|---|
| 设备与显示节奏不同 | 事件与行为片段。输入、对象、事件顺序、关键状态、可见画面、片段不变量和耗时 | 按事件标识及发生序号配对。两侧独立选择各自的画面，帧号只用于本地排查 |
| 可控的单元测试和固定时钟回放 | 精确的离散值、相同物理步与显示帧中的状态和事件，连续值按字段设误差 | 分别记录物理步、显示帧和阶段。可以发现第 60 步相同但第 29 步或 58 步错误的情况 |
| 同后端回归 | 已锁定环境中的像素变化。事件用例仍按各自的行为节点对照 | 固定回放比较解码 RGBA 和记录。行为片段在同一语义位置严格比较 RGBA，允许经过校准的时间差 |

真实设备采样使用 `session`。只要输入时间戳和画面事件可追溯，同一操作允许有不同帧数。跨设备不要求每一帧的位置相同。

## 本机命令

在 GDMini 根目录运行。Node、TypeScript、esbuild、官方编辑器和记录器的准备见[项目说明](../README.md)。Windows 图形采集需要可用的 Compatibility 上下文。浏览器运行器使用本机 Chrome 和独立的 Playwright Core。通过 `CHROME` 或 `PW_CORE` 选择可执行文件或包。验证完成后同一后端的浏览器版本也写入基准。

```powershell
# 首次准备依赖。已配置的开发机可跳过
npm.cmd ci
npm.cmd ci --prefix compat --ignore-scripts
python -m pip install -r compat/requirements.txt

# 不启动图形环境的用例检查和单元测试
python -X utf8 compat/run.py list
python -X utf8 compat/run.py audit
# 从已保存的成功报告重算差异与覆盖，仅需 Python、Pillow、NumPy
python -X utf8 compat/recheck.py records/p4/ci/compat
npm.cmd run test:unit

# 日常对照。用锁定的官方参考，只重新导出 JS
python -X utf8 compat/run.py verify --out .work/compat-001

# 完整流水线。包含编译、依赖边界、负例、旧套件和双基准回归
python -X utf8 compat/ci.py --out .work/ci-001

# 独立图形执行机上，额外重新运行官方 Godot 做复录核验
python -X utf8 compat/ci.py --live --out .work/ci-live-001
```

[离线复核](recheck.py)只读取已保存的两侧记录，在临时目录重算行为、图像、故障、自身回归及覆盖。结果应与原始报告一致。这能核对归档中的证据，当前源码仍需重新执行测试。

输出路径必须为新目录。默认在 `.work` 下按时间命名。外部 CI 可使用最后两条命令，归档输出目录与根 `junit.xml`。退出码非零代表运行异常或未通过。即使采集器异常，也要归档日志。普通 CI 不能批准基准，未创建任何云端任务。

## 抖音模拟器的独立资源

抖音开发者工具 4.5.7 自带的 Rspuck 2.17.7 会读上层目录的 `package.json`。当上层声明 `"sideEffects": false` 时，旧版导出包的三张 PNG 会在模拟器编译时被移除，编译进程仍可能返回成功。GDMini 先用 esbuild 裁剪 JS，再为抖音小游戏根目录生成单独的 `package.json`，显式设置 `"sideEffects": true`。保留这个文件和 `assets/` 一起导入。SDK 自身的模块裁剪和浏览器导出不变。

常规导出测试检查这个配置。设置 `GDMINI_RSPUCK` 后，`test:p4` 和完整 CI 的 `interaction` 还会调用开发者工具自带的编译器。测试把同一份 ZIP 解压在两个不同的父包配置下，分别检查 `ide-simulator` 编译结果中每个资源的路径和 SHA-256。也可单测一个带独立素材的可信导出包。

```powershell
# 按本机的抖音开发者工具目录调整
$env:GDMINI_RSPUCK = '<path-to-Douyin-DevTools>\resources\app\app.content\node_modules\@byted-rspuck\ide\bin\rspuck'
npm.cmd run test:p4

# 单独验证刚导出的 ZIP
python -X utf8 tests/douyin_assets.py .\preview\Pong-P4-Douyin\export.zip --rspuck $env:GDMINI_RSPUCK
```

这个检查覆盖模拟器编译产物，不启动 IDE、不上传项目。运行时验证另行检查同一个模拟器窗口的控制台、画面和 `tt.getFileSystemManager()` 实际读到的资源。手机预览和发布包需要单独验证。

## P4 怎样验证区域接触、反弹和重置

[原工程](fixtures/godot-demo-projects/2d/pong)由 [origin.json](fixtures/godot-demo-projects/origin.json) 固定版本与 18 个文件。[`pong`](cases/pong/case.json) 让球两次碰到左挡板，中间反弹并在右侧重置。[`miss`](cases/miss/case.json) 把两块挡板推到边界，在左侧漏球。普通导出不会固定随机流。复放通过外部种子保持两侧的全局 `randf()` 顺序一致。

- 用 `behavior.snapshots = "events"` 只保存输入和信号的前、中、后三个显示样本。两端分别在自己的记录中按名字、顺序和参数找到事件，再取图。这个节省空间的模式需要共同的受控显示时钟。不同频率或不等间隔的真实会话使用普通事件模式。[`passage`](cases/passage/case.json) 额外跟踪每一端移动期间的实际图像中心，覆盖锚点之间的偏移。
- [独立时钟探针](../tests/p4_rates.py) 在 30、120 Hz 各跑两条路径，逐事件对比同频原版。30 Hz 的预期位置不能取自 60 Hz。多次比较复用同一截图时分别报告检查数和去重后的图像对数。
- [公开 API 直测](../tests/p4_oracle.py) 在官方 Godot 与独立 JS 进程上运行同一份输入。按每对区域的本地顺序比较事件，不要求无关对象间存在相同的全局顺序。输入强度检查含死区 0、1、阈值、正负方向和反向切换，随机数以原版输出的单精度字节为准。
- 默认的官方参考取自逻辑视口。Windows 可能扩大装饰窗口，采集器仍检查实际 PNG 尺寸。对矢量边缘需要相同物理采样密度时，使用 [独立样例](../holdout/p4-case.json) 的 `compare.reference = "native"`，要求相同纵横比和整数放大，逐一核对窗口、缓冲区和画面。拒绝拿逻辑分辨率图代替原生参考。

```powershell
# 通用单测、直测、额外频率、三种导出目标、编辑器、负例和宿主模拟
npm.cmd run test:p4
# 独立复核，不更新基准
python -X utf8 tests/p4_rates.py --recheck records/p4/ci/interaction-rates
python -X utf8 tests/p4_holdout.py --recheck records/p4/holdout
python -X utf8 tests/p4_oracle.py
# 生成五个临时工程，双端核对改名、速度、尺寸和过滤条件
python -X utf8 tests/p4_general.py
# 正式产物。Chrome 直开 file URL、无 DOM 的 tt 接口桩、ESM
node compat/yard.cjs artifacts/p4 .work/yard-play.json
# 从实测记录生成独立的 P4 验收页并逐项遍历图片和字段
python -X utf8 tests/p4_review.py .work/inspect.html
node compat/review.cjs .work/inspect.html .work/inspect-check.json
# 两段会话。第一段应通过，第二段预期返回 1，同时报 contact 的位置和图像
python -X utf8 compat/run.py session --case passage.vary --actual records/p4/ci/compat/data/passage.vary/js --out .work/passage-normal
python -X utf8 compat/run.py session --case passage.fps60 --actual records/p4/ci/compat/data/passage.fps60/fault --out .work/passage-lag
```

`compat/run.py verify` 复用锁定的官方参考。完整 CI 的 `interaction` 还要在本机运行原版图形窗口探针及额外频率测试，`--live` 再为整个兼容性套件复录官方参考。测试报告只代表所列配置和宿主条件。

## P3 画面和输入怎么验收

[测试清单](requirements.json)中的每条行为要求都要指向具体工程、状态、信号、图像或负例。P3 新增的所有配置使用事件片段。原始截图文件名和帧号只在各自的本端记录内有意义。新的用例可从 [Aim](cases/aim/case.json)、[Follow](cases/follow/case.json)、[Panels](cases/panels/case.json) 和 [Layout](cases/layout/case.json) 开始。

```powershell
# 公共 API、实际模块裁剪、拒绝项、编辑器与多目标导出、Chrome 窗口变化
npm.cmd run test:p3
# 从保存的 9 张图独立重算窗口变化前后的可见中心
python -X utf8 tests/p3_surface.py records/p3/ci/display-resize
# 以下两条需在 P3 的锁定 SDK 上单独复核或重新采集双场景工程
python -X utf8 tests/p3_holdout.py --recheck records/p3/holdout
python -X utf8 tests/p3_holdout.py .work/transit-001
# 直接运行已分发的独立模块、抖音入口接口桩和本地浏览器文件
node compat/transit.cjs artifacts/p3 .work/transit-play.json
# 不均匀显示节奏的离线重放
python -X utf8 compat/run.py session --case aim.fractional --actual records/p3/ci/compat/data/aim.fractional/js --out .work/aim-ok
# 负例应以 1 退出，首次差异在 center 的 state.lx
python -X utf8 compat/run.py session --case aim.dpr3 --actual records/p3/ci/compat/data/aim.dpr3/fault --out .work/aim-wrong
```

### 从实际绘图选择点击点

1. 用 `target` 声明可见目标的 RGB、允许色差和逻辑宽高。适用于完整可见、不透明、唯一纯色的轴对齐矩形。输入事件指定 `aim` 和独立的 `logical` 预期坐标。宿主输入与游戏命中代码不共享公式。
2. 浏览器驱动从输入前一次实际画布中找目标。支持中心、左边、右边内侧、右边、下边和外侧。留黑区独立按显示契约选择。浏览器从页面外部派发真实指针动作，并在 `environment.json` 的 `picks` 里保存边界及 CSS 坐标。
3. Python 从此前保存的 PNG 再次提取目标。检查完整矩形、大小、采样序号、实际目标边界、点击点及是否在内容区内。对齐截图日志和外部点击坐标时容许 0.25 个缓冲区像素，逻辑命中断言另行执行。此检查针对受控浏览器回放。普通外部 `session` 只具备传入的时序、事件、状态和画面证据。
4. [同页窗口变化](resize.cjs) 不注入探针或替换帧调度。按住后改变浏览器大小、松手、点击留边、设置画布 CSS 偏移，再次查找和点击。独立检查按真实缓冲区取整后的像素计算误差，中心上限为 0.5 个物理像素。

P3 的 `mispoint` 仅改输入，`clip` 将裁剪宽度收窄一个逻辑像素，`sampler` 在绘制精灵时强制最近邻。故障自检要在指定事件及通道被抓住，本次发生普通脚本异常不能代替检出预期偏差。

## P2 工程怎么验收

[Relay](cases/relay/case.json) 在受控时钟下检查同一局内的移除、提交、旧对象失效及二次进入。[重入片段](cases/reentry/case.json) 复用相同原始工程，以常驻节点的六次信号及其参数配对，分别在切出和返回时核对状态、图像及延迟。跨刷新率不要求相同的帧序号。

[Gallery](cases/gallery/case.json) 通过 `scope=project` 观察根窗口下的主场景和常驻节点。`keys` 的 `code` 用于原版键盘事件，`key` 用于浏览器实际按键。该固定时钟输入表必须成对按下与释放。[触摸动作](cases/virtual/case.json) 则使用行为时间线，从原始屏幕触摸进入 GDScript，再调用动作 API，检验强度和两个边沿。

```powershell
npm.cmd run test:p2
# Foundry 的额外采集使用对应版本的 P2 归档，P3 新增工程见上一节
# 不同总帧数的同一片段
python -X utf8 compat/run.py session --case reentry.fps60 --actual records/p3/ci/compat/data/reentry.fps120/js --out .work/reentry-001
```

[工程打包检查](../tests/p2_export.py) 包含独立目录复编、禁用必要模块、UID 移动、缓存重试和多实例隔离。抖音用宿主接口桩执行正式入口，不能推导真机性能或平台审核结果。三套输入事件均以可信样例为前提。

## 用一个行为片段看实际流程

[交互清单](cases/action/case.json)的四个播放计划共用一份 60 Hz 原版参考。浏览器以 30、60、120 Hz 和非均匀时间间隔分别回放。每个执行环境只看自己收到的输入和产生的信号。

1. 以实际投递的按下事件为起点，取它前一张显示图。
2. 核对命中的目标 ID，记录输入后的状态。移动和到位各取本端信号所在的首次呈现图。
3. 从按下到首次移动计时，从移动到到位单独计时。按下期间必须持续按下，向右移动的片段不能倒退。完成信号的次序、次数和参数必须满足清单。松开后核对停止状态。
4. 仅在测试进程中人为多延迟 100 ms。动作和关键图仍然一致时，延迟门禁必须能单独报错。

预算来自这个小场景的测试设计。首次移动需在按下后 86 ms 内，且与基准偏差小于等于 35 ms。后续动作具有各自的预算。这些值不代表设备性能承诺。回放时钟是受控时间，实机要使用同一单调时钟上的输入与呈现时间戳，不能用帧号除以平均帧率反推。信号与视觉反馈不在同一帧时，可改用可见状态变化作为锚点，或另加可见状态和绘制时间的采集。

### 连续运动和单端一致性

[glide](cases/glide/case.json) 测试一段持续移动。两个环境都从按下前一张图开始，各自追踪到到位。开始移动的那次呈现，30 Hz 可能已经推进两个物理步，120 Hz 可能只推进一个。因此这个事件只比状态、首次反馈时间和本地可见性，`image: false` 跳过跨端同姿态要求。到位和松开的画面仍然必须对照。

`behavior.tracks` 可以登记一个或多个互不干扰的区域。每个区域内放一个绿色亮标记，背景颜色取区域左上角。比较器按像素中心提取重心，独立用声明的视口映射逻辑位置。对每一端自己的每次呈现，核对两个轴的偏差、实际首次位移和信号发生时间。移动中途错画或漏图会失败。没有把两边的轨迹插值成相同长度。这个策略只适用于已校准的平涂测试场景。遮挡、多目标重叠、相机变换或插值应声明专门的观察方式。

连续区间里，单调约束包含结束位置，等值约束止于结束事件之前，例如检查松开之前始终按住。浮点测试参考 [precision](cases/precision/case.json)，逐物理步检查单精度向量与双精度标量。默认误差为零，需放宽的字段必须显式登记。

### 已采集会话的离线验收

```powershell
python -X utf8 compat/run.py session --case action.fps60 --actual records/p3/ci/compat/data/action.uneven/js --out .work/session-001
```

上例刻意选择与输入记录帧数不同的参考配置。目录格式如下。

| 文件 | 必需内容 |
|---|---|
| `timeline.json` | `present_ms` 为单调递增的每次呈现时间。每条 `inputs` 含 `frame`、`at_ms`、`down`，输入发生在上一呈现与本次呈现之间 |
| `frames.json` | 每条为 `[本次呈现号, 本端物理步号, 状态字段字典]`。呈现号从 1 连续编号，不要求两机等长 |
| `events.json` | 每条为 `[本次呈现号, 本端物理步号, 阶段, 节点路径:信号名, 参数数组]`。同一帧保持发生顺序 |
| `frame-NNNN.png` | 图像断言对应的本端 RGBA PNG。启用轨迹时还需提供该片段内的所有本端呈现图，符合声明的视口、DPR、颜色与 Alpha 口径 |

设备适配器负责采集这四类数据。当前实现包含官方 Windows Godot 和本地浏览器执行器，外部设备提供上述记录即可比较。尚未实现手机 SDK 取图或真机上报。运行器不上传数据，Chrome 通过请求拦截只加载本地导出包。

## 如何新增测试

在 `compat/cases/<id>/` 下加入 `case.json` 和标准 Godot 工程 `project/`。已有的仓库内测试工程可以用 `source` 引用。清单支持多个 `variants`。每个测试同时在 [requirements.json](requirements.json) 登记行为和所需证据。

- 比较真实交互时参照 [action](cases/action/case.json)。`behavior.sequence` 可按输入、信号、被观察字段的变化选择锚点。用 `fields` 校验状态，`before` 取动作前一张，`after` 选择计时起点。用 `invariants` 指定区间内的相等或单调约束。当前移动示例在每个环境内检查其全部区间，不把两个设备的中间帧强行配对。
- 测核心语义时参照 [lifecycle](cases/lifecycle/case.json) 或 [ordering](cases/ordering/case.json)。`watch` 记录数值、布尔、字符串或空值。用例用 `expect` 额外写出少量独立预期。每个物理步结束和每次显示分别记录，`signals` 支持观测零到两个参数。
- 图像用例参照 [transforms](cases/transforms/case.json)、[textures](cases/textures/case.json)。参考图要求不透明。`flat` 适用于平涂深底亮绿色形状，只在原版边缘的 3×3 邻域内允许受控的采样差异，独立检查目标区域重心。`pixel` 与 `texture` 逐像素比较，各 RGB 通道最多相差 1 级，Alpha 必须相同。仅按预先声明的 keep 或 ignore 方式投影官方图，支持小数倍率，Golden 外侧留边要求整数像素。实际浏览器截图保留原样，不会搜索类似画面或事后校正位移。字体、透明图层、任意材质应另设策略和正反样本。
- [obligations.py](obligations.py) 检查成员、方法绑定、字段、事件、图像与故障证明。新增能力没有关联行为、信号未实际发出、证据缺失或整行用例被删都会触发门禁。关联成员数描述当前支持子集的证据范围，不能当成整个 Godot 的兼容率。静态方法绑定也不能证明所有参数组合均已执行。
- 比较器的自检在 [test_guards.py](test_guards.py)。修复引擎缺陷时保留最小复现和对应故障。应先确认旧版本失败，再修复实现，不能只放宽比较阈值。

## 基准管理

`record` 只生成候选。核验通过时输出 `candidate.json` 和摘要，摘要包含引擎来源版本、测试清单、资源哈希、比较策略版本和采集结果哈希。已经接受的目录保持不变。新建或更新版本必须检查差异、误差预算、用例增删和预期行为。先看报告，再由维护人以明确的完整摘要批准。初始目录是本机开发基准。

```powershell
python -X utf8 compat/run.py record --out .work/review-001
# 审阅 .work/review-001/index.html、summary.json、coverage.json、候选清单和旧版差异后执行
$digest = Read-Host '输入已核对的 64 位候选摘要'
python -X utf8 compat/run.py approve --run .work/review-001 --digest $digest
```

`approve` 检查摘要和文件后写入新的内容寻址目录，最后原子更新 [baseline.lock.json](baseline.lock.json)。请把锁文件和对应目录一起保存。普通验证读取已锁定的官方与 JS 基准，不要求当前引擎实现哈希保持不变。换 Godot、浏览器、用例内容、采集协议或比较规则时应显式评审环境和基准变化。

单次报告在 `index.html`，包含状态、事件、原图、实际图和误差区域。红色为不满足规则的像素，灰色显示采样差异，重心异常可单独触发失败。结构化结果为 `summary.json`、`coverage.json`、`junit.xml`。测试中的预期故障被正确识别时，自检项显示通过。
