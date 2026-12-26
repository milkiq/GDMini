# 交付检查

1. 从 --review 的 layout 读取 main_bytes、startup_bytes、total_bytes、packages、budgets 和 media，记录目标平台与限制来源。没有 layout 时检查是否开启分包，查看 --out 的 report。不要把压缩估算当作平台实测。
2. 主场景及即时依赖留在 main。按实际关卡拆分 packages.packages，例如 `[{"name":"reef","roots":["res://reef/lagoon.tscn"],"prefetch":"manual"}]`，验证首次加载前已具备分包。按用户给出的字节限制设置 main_budget、total_budget。不得调高预算掩盖超限。
3. 仅根据体积和画质需求增量启用 packages.media。图片可设置 images.jpeg_quality、rgb_bits、min_bytes，需 Pillow。音频可设置 audio.mp3_kbps、wav_rate，WAV 转 MP3 单独使用 wav_to_mp3_kbps。核对 FFmpeg、循环和时长。保留源文件，比较前后体积。
4. 游戏已支持触控时避免重复注入。仅键盘游戏可用 options.touch_layout 指向独立文件，例如 `{"version":1,"zones":[{"action":"jump","rect":[0.6,0.5,0.4,0.5]}]}`。action 必须存在，矩形为归一化坐标。验证多点、松手、方向和菜单。
5. 用相同配置复检，再构建到工程外新目录。核对归档和入口，在目标工具或设备上验证启动、关卡、动态读取、输入及媒体。报告配置差异、白名单依据、构建目录、主包与启动包大小、测试结果、未测平台和剩余阻塞。
