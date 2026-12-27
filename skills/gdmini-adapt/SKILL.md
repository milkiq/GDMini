---
name: gdmini-adapt
description: 为已安装 GDMini 的 Godot 4.8 工程适配 2D 或 3D 小游戏与 Web 导出。用于微信、抖音、TapTap 和浏览器的导出预检、动态依赖排查、分包优化与产物验证。
---

# GDMini 工程适配

在含 `project.godot` 的游戏工程根目录工作，使用 `addons/gdmini/sdk/` 随包工具。导入、扫描和预检都可能执行工程代码。先确认工程可信，核实 `options.trusted_plugins`，不要为消除报错擅自启用第三方插件。仅要求诊断时，保留工程原状。

真实工程的名称、路径、源码、资源和回放数据只留在工程方指定的私有位置。涉及 SDK 修复时，使用独立构造的最小示例和通用标识，不把真实工程的文件、片段、报告或日志放进 SDK 仓库、提交说明、测试命令或发布附件。

## 先确定导出路线

读取现有 `gdmini.json`、主场景和平台设置。2D 使用 `canvas2d` 或 `webgl2`。需要导出 3D 场景时选择 **`webgl3d`**，即使界面使用 2D 控件。按[命令与配置](references/configuration.md)执行 `--review`，记录首个阻塞项和包体基线。后续命令沿用相同的工程、目标、渲染器和工具路径。

## 按问题选择操作

- **安装或更新 Skill** 时，查看[随包位置与安装命令](references/configuration.md#安装或更新-skill)。仅安装时无需运行导出预检。
- **预检失败**时，按[排错手册](references/diagnostics.md)定位首个根因。先检查配置与资源，再考虑任务允许的最小业务改动。保留原有平台参数和自定义配置，不修改插件来绕过校验。
- **缺少动态依赖或需要解释分包**时，按[依赖扫描](references/dynamic-dependencies.md)查看引用来源。2D 只增量合并有依据的声明。3D 扫描只读，不支持 `--apply-scan`。
- **减小包体或准备交付**时，按[分包与交付检查](references/adaptation.md)区分主包、启动资源和按需资源，复检后构建到工程外。分别说明已验证的预检、导出、模拟宿主与真机结果。
