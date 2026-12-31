# 2D 和 3D 分包与依赖分析

在 Godot 的 GDMini 构建台进入「分包与资源压缩」，选择「按依赖自动分包」，先做一次预检。要判断这次导出能否减少首次启动需要的下载量，请查看「启动合计」和「延后加载」。一个项目即使有多个分包，也可能全部在启动时加载。

## 选择加载时机

| 选择 | 开始加载的时间 | 适用情况 |
| --- | --- | --- |
| 按依赖自动分包，按需加载 | 启动包先就绪，游戏发出异步请求时才下载相应分包 | 玩家可能不会进入的关卡或模式 |
| 按依赖自动分包，首屏后预取 | 首帧画面提交后发起后台请求，游戏发出的相同请求复用下载 | 玩家通常很快就会进入下一个场景 |
| 全部资源在启动时加载 | 等所有启动分包就绪，再进入主场景 | 需要随时同步读资源的工程 |
| 单包 | 关闭分包，忽略分包规则和预算 | 对比基线或小工程 |

按需加载可能让玩家在首次进入某关时等待。预取会提前占用带宽和内存，未进入的关卡也可能下载。两者均保留完整的发布资源，实际下载时间还取决于平台缓存、网速和解码工作。收到低内存通知时，运行时会放弃未被游戏使用的预取。

3D 没有指定分包入口时默认采用自动策略。2D 保留现有导出设置，选择自动策略后使用相同的分包规划。已有的分包入口仍生效，入口自己的预取选项优先。只想按大小拆分时选择全部启动加载，并移除 `main` 之外的分包入口。

## 命令行

以下命令在编译好的 GDMini 仓库根目录执行。安装版可从游戏工程中运行 `addons/gdmini/sdk/build/cli.py`，将工程参数改为 `.`，通过 `--godot-exe` 指定官方编辑器。请只扫描和导出可信工程。

```powershell
python -B -X utf8 build/cli.py examples/island-hop --target wechat --package-strategy auto --review
python -B -X utf8 build/cli.py examples/spatial --renderer webgl3d --scan-dependencies
python -B -X utf8 build/cli.py examples/spatial --renderer webgl3d --target wechat --package-strategy auto --package-prefetch first_present --out .work/auto-3d
```

使用 `--package-strategy startup` 可强制启动加载，`--single-package` 可关闭分包。`--out` 要求新的输出目录。`--review` 执行预检并返回 JSON，`--check --out <新目录>` 可保留诊断报告。传入 `--config gdmini.json` 时，两类工程都接受以下配置片段。

```json
{
  "packages": {
    "version": 1,
    "strategy": "auto",
    "prefetch": "manual",
    "startup_pack_bytes": 3800000,
    "packages": []
  }
}
```

`prefetch` 只用于自动策略，可改为 `first_present`。使用独立的 `gdmini.packages.json` 或 `--packages` 时，文件内容直接取上面的内层对象。

## 从脚本到实际分包

1. 导出器读取 Godot 场景和资源的序列化引用，以及 Recorder 记录的编译事件。统一的依赖图记录资源路径、UID 别名、场景实例、脚本继承、预加载、同步读取和异步加载调用。3D 还跟踪网格、材质和着色器参数中的贴图引用。
2. 主场景、自动加载项以及它们同步访问的资源在启动时就绪。`preload`、`load`、`ResourceLoader.load` 和 `change_scene_to_file` 不会触发自动延后。一个路径同时被同步和异步读取时，同步读取优先。
3. 能确认目标的 `ResourceLoader.load_threaded_request` 可以形成按需入口。它独有的依赖跟着入口走。状态查询和结果读取不创建入口。跨组共享的依赖放入启动资源，编码内容相同的文件只保存一份。若入口只剩内联数据和共享文件，就省去自动生成的空分包。
4. 2D 的数据表和 3D 的网格数值表可以和贴图、字体、音频一起交付。脚本和对象构造逻辑留在主包。小游戏默认每个物理分包最多 3,800,000 字节，包含分包入口文件。按编码后大小从大到小放入首个有空间的分包。一个按需入口可对应多个物理分段，全部挂载并读取成功后才可用。单个文件过大时会报告文件路径。
5. 启动资源即使被放进 `gmboot1` 等分包，也需要在启动时加载。小游戏通过平台分包接口挂载，浏览器按相对路径请求文件。浏览器和模块默认没有大小拆分上限，可以显式设置 `startup_pack_bytes`。

运行时使用现有的 Godot 异步加载接口。发出请求后先检查返回值，随后在帧回调中轮询 `load_threaded_get_status`，确认 `THREAD_LOAD_LOADED` 后再调用 `load_threaded_get`，可将结果传给 `change_scene_to_packed`。处理失败状态并允许重试。未完成时直接同步读取不会阻塞等待下载。

## 微信 3D 启动数据分包

当 `game.js` 中的场景和脚本常量占用较大时，可在微信 `webgl3d` 工程的 `gdmini.json` 中设置 `"packages": {"startup_data": true}`。已有分包规则时，将 `startup_data` 加入原来的 `packages` 对象。该选项默认关闭，可通过 `--config` 或独立分包规则文件启用，`--single-package` 会忽略它。

导出器把场景、资源目录、数据文件、分包清单和脚本字面量池写入独立的 `gminit1` 等启动分包。主包保留索引、脚本函数和构造逻辑。每段都受 `startup_pack_bytes` 限制，预计能抵消解码器成本时才采用 zlib 压缩。宿主先挂载并核对文件长度、CRC32 和完整 JSON，再初始化游戏。读取失败会显示文件路径，可点击“重试”。关卡的按需分包仍由原有异步加载接口控制。

预检时在 `report/packages.json` 查看 `startup_data` 的原始和落盘大小。启动表计入 `startup_bytes` 和 `total_bytes`，不计入 `main_bytes`。比较两次预检的主包和启动合计后再决定是否启用。大型启动表还会增加启动时的内存和解码开销。

## 解释预检报告

- `report/dependencies.json` 保存依赖图。`dependencies` 和 `preloads` 记录直接引用，`startup` 表示能否从启动入口同步到达，`threaded` 列出可确定的异步调用和位置。`dynamic` 会标注动态目标的分析方式，例如 2D 的已声明清单、3D 的路径模板或无法缩小范围时保留的整个资源目录。
- `report/packages.json` 记录最终归属。`resources` 中的 `chain` 给出引用路径，`promotions` 说明资源为什么被多个组使用。`inferred` 是自动生成的入口，`inline` 是没有独立文件的自动候选。`mounts` 只列出拆成多个物理分段的入口。`files` 可查每个真实文件的路径、归属和编码大小。
- `main_bytes` 是主包字节数，`startup_bytes` 包含主包和全部启动分包。加上 `deferred_bytes` 即为 `total_bytes`。这些值按平台开发者工具二次编译前的文件计量，不能直接换算成设备内存或加载秒数。
- `--scan-dependencies` 在编码前分析可能的归属。2D 遇到尚未确认的动态目标时可能返回 `partial: true`，可继续沿用动态清单工作流。3D 扫描只读，不支持 `--apply-scan`。3D 遇到无法缩小范围的同步读取时，保留可能被访问的资源。动态异步请求也不会凭空生成关卡分组。最终结果以预检或实际导出为准。

## ESM 模块接入

小游戏和浏览器宿主已接好分包管理器。自定义宿主可检查模块是否导出 `packageManifest`。3D 模块的启动示例如下。

```js
import * as gameModule from './game.mjs'

export async function start(host, transport) {
  const packages = gameModule.packageManifest
    ? new gameModule.PackageManager(gameModule.packageManifest, transport)
    : undefined
  try {
    await packages?.start()
    const game = gameModule.createGame({ ...host, packages }).startGame()
    return {
      step: (seconds, draw) => game.step(seconds, draw),
      lowMemory: () => packages?.lowMemory(),
      dispose: () => packages?.dispose()
    }
  } catch (error) {
    packages?.dispose()
    throw error
  }
}
```

`transport.mount(name, signal)` 等待物理分包可读，`load(key, asset, signal)` 校验文件长度和 CRC32，解码媒体或返回解析好的数据表。`commit(name)` 可在文件全部到齐时发布资源，`release(key, asset)` 释放相应缓存。传入绘制回调的 `game.step` 才会触发首帧预取。2D 的 `bootPackages` 继续接收宿主、传输接口、清单、游戏工厂和预取列表。

## 3D 网格数据表的无损压缩

在 `gdmini.json` 的 `packages` 对象中加入 `"media": {"mesh_zlib": true}`，可以对分包中的 3D 网格表尝试 zlib 压缩。该选项默认关闭，可与 `--compact-3d` 一起使用。内联网格和超过 8 MiB 的单表保持原样。每张表为清单多预留 96 字节，扣除预留后合计节省至少 64 KiB 才会启用解码器。最终包体请查看预检结果，解码时间和内存开销需要在目标设备上测量。

`report/packages.json` 的 `mesh_zlib` 记录实际压缩的表数和前后字节数。分包按落盘大小规划。清单中的 `bytes` 和 `crc32` 对应落盘文件，压缩表另有 `encoding: "zlib"`、`plainBytes` 和 `plainCrc32`。小游戏和浏览器宿主会核对两组长度与校验值，再解析 JSON。包含压缩表的 ESM 模块导出 `decodePackageTable(asset, bytes)`，自定义宿主可对所有 `kind === "data"` 的文件传入清单条目和 `Uint8Array`，直接返回其解析结果。
