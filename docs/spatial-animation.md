# 三维动画

`webgl3d` 构建在场景、资源或脚本引用 `AnimationPlayer`、`AnimationLibrary` 或 `Animation` 时才打入播放器及关键帧采样模块。`report/modules.json` 可用于核查裁剪结果。播放器通过场景树的内部处理回调推进，尊重暂停、节点处理模式和物理或空闲帧选择。

## 使用范围

- 在场景中保存动画库，或通过脚本新建、添加、重命名和移除动画与库。默认库使用动画名，具名库使用 `库名/动画名`，例如 `moves/flight`。原版资源通过 [Godot Animation](https://docs.godotengine.org/en/stable/classes/class_animation.html) 的关键帧接口读取，保留路径、关键帧时间、过渡曲线、循环、启用状态、标记和资源引用。
- 支持自动播放、正放、倒放、暂停、停止、跳转、手动推进、队列、下一段、区间与标记区间、线性循环、往复循环、播放速度、切换混合和开始、结束、切换等信号。`play()` 通常在下一次处理时写入姿势。需要立即应用首帧时可调用 `advance(0)`。参考 [AnimationPlayer](https://docs.godotengine.org/en/stable/classes/class_animationplayer.html)。
- 支持位置、旋转、缩放和属性轨道。四元数按短弧插值，节点支持 `quaternion` 和六种欧拉角顺序。属性路径可指向子资源或不可变值的分量，例如 `Actor:material_override:albedo_color`、`Flag:position:y`。支持最近邻、线性、三次、角度、贝塞尔、离散更新和基础捕获。材质被替换时会重新解析路径。
- 方法轨道支持立即与延迟调用。嵌套动画轨道可触发子播放器。音频轨道可触发零偏移的单个流，未实现偏移裁切、多声部及随混合权重改变音量。对未实现的轨道类型和插值，导出器会返回带资源路径与轨道序号的诊断。

## 边界

支持[角色模型](spatial-skin.md)中的骨骼与形状键轨道。`AnimationTree`、状态机、根运动提取、Makima、电影模式和编辑器操作不在本模块中。切换以参与轨道的权重混合，捕获使用线性权重。复杂嵌套、重复同属性轨道、跨多个完整循环的事件、三次四元数插值和非线性捕获可能与原版有差异。脚本创建的普通数值键不保留 GDScript 的整型标签，编辑器资源中的整型属性键保留取整行为。

## 验证

```sh
node node_modules/typescript/lib/tsc.js -p tsconfig.json
node tests/spatial_animation.mjs
python -B -X utf8 tests/spatial_animation.py --mini
```

Python 测试使用原版 Godot 4.8 写出动画库，运行与导出产物相同的 GDScript，比较位姿、颜色、灯光、离散属性、四元数及信号序列。省略参数可只做原版和模块对照，`--chrome` 增加浏览器，`--mini` 增加浏览器与三个小游戏 SDK 模拟环境的 WebGL2 绘制和上下文恢复。
