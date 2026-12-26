---
name: gdmini-adapt
description: 为安装了 GDMini 的 Godot 4.8 2D 工程适配抖音、微信、TapTap 小游戏或 Web 导出，诊断预检阻塞，配置动态依赖、第三方插件导入、分包、压缩和触控，并验证产物。
---

# GDMini 适配

在含 `project.godot` 的工程根目录工作。只使用随包 SDK，保留已有平台参数、业务代码和自定义配置。用户仅要求诊断时止于报告。

1. 确认目标平台与工程可信性。检查 `addons/gdmini/sdk/build/cli.py`、Python 3.10+、Node 18+、官方 Godot 4.8-stable、同版本 Recorder。完整包自动查找 sdk/bin，轻量包需显式指定 Recorder。导入会运行工程代码，先核实 `options.trusted_plugins`，未经授权不要开启或执行未知插件。
2. 按[命令和配置](references/configuration.md)读取现有配置，用相同目标和工具参数做首次预检。记录首个错误、包体和原始改动。缺少目标设置时先用临时配置，不能编造 AppID。
3. 按[动态依赖](references/dynamic-dependencies.md)扫描。检查站点和真实数据来源，只添加可证明需要的路径和成员。预检会执行代码。未获写入授权时仅返回草稿。
4. 参考[排错手册](references/diagnostics.md)逐个处理根因。先配置，再清单，再考虑用户允许的最小业务改动。每轮复检，重复错误没有新证据就停止自动尝试，记录不支持的 API 和最小复现。不要修改插件源码、移除校验、放宽信任或清空已有清单。
5. 按[交付检查](references/adaptation.md)处理预算、媒体、可选触控、构建和启动验证。报告实际测试范围，分开列出预检、成功构建和真机验证。
