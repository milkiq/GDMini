# Input 传感器

2D、3D 和混合场景共用每个游戏实例自己的 `Input`。下表每个名称都支持无参数的 `get_名称()` 和单参数的 `set_名称(value)`。读取返回值的副本，写入返回 `void`。脚本写入立即生效，后续有效的同通道样本会覆盖它。切换焦点、清空按键或结束一帧会保留上一次读数。

| 名称 | 类型 | 含义 | 启动值 |
| --- | --- | --- | --- |
| `accelerometer` | `Vector3` | 含重力的加速度，m/s² | `Vector3.ZERO` |
| `gravity` | `Vector3` | 重力加速度，m/s² | `Vector3.ZERO` |
| `gyroscope` | `Vector3` | 绕 X、Y、Z 轴的角速度，rad/s | `Vector3.ZERO` |
| `magnetometer` | `Vector3` | 磁场，μT | `Vector3.ZERO` |
| `device_orientation` | `Quaternion` | 设备坐标到参考坐标的旋转 | `Quaternion.IDENTITY` |

```gdscript
var tilt := Input.get_gravity()
var attitude := Input.get_device_orientation()
Input.set_gyroscope(Vector3(0.0, PI, 0.0))
```

脚本注入保留 Godot 4.8 的单精度值，包含未经归一化的四元数。没有硬件或没有权限时，未注入的通道保持启动值。缺少分量、非有限数值和失效会话的回调都会被忽略。

## 导出与生命周期

编译器只为脚本实际使用的 `Input.get_*` 选择设备监听。工程中显式设置 `input_devices/sensors/enable_名称=false` 可关闭对应硬件来源，脚本读写仍然可用。未指定该配置时按读取需求选择宿主能力。只写入的项目和 `module` 导出不监听设备。没有调用任何传感器方法时，打包器会裁掉传感器状态和宿主适配器。

页面或小游戏进入后台时暂停读取，回到前台重新订阅。3D 上下文丢失时也会暂停。销毁时移除本实例注册的回调。小游戏的 `stop*` 作用于宿主传感器，若同一宿主还有独立脚本使用这些通道，需要协调启停。

## 浏览器

Web 适配器在安全上下文中等待用户交互，已有用户激活记录时可直接监听。适配器不会调用 `requestPermission()`。在要求显式授权的浏览器中，由承载页面在用户手势处理函数中申请所需权限。磁力计仅在权限状态已为 `granted` 时启动，撤销权限会停止读取。浏览器支持情况和嵌入页面的权限策略仍会限制可用通道。参见 [W3C 设备方向与运动规范](https://www.w3.org/TR/orientation-event/) 和 [MDN Magnetometer](https://developer.mozilla.org/en-US/docs/Web/API/Magnetometer)。

- `devicemotion` 的总加速度按标准屏幕朝上静止时 Z 为正的约定取反。只有同一条事件也提供线性加速度时，才用线性加速度减去总加速度得到重力。参见 [MDN 总加速度](https://developer.mozilla.org/en-US/docs/Web/API/DeviceMotionEvent/accelerationIncludingGravity)。
- 角速度取 `rotationRate.beta/gamma/alpha`，按 X、Y、Z 顺序从度每秒转换成弧度每秒。磁场按 Godot Android 输入约定对设备坐标取反。所有三轴读数都会随当前屏幕方向调整。参见 [MDN 角速度](https://developer.mozilla.org/en-US/docs/Web/API/DeviceMotionEvent/rotationRate)。
- `deviceorientation` 以度为单位。按设备 Z、旋转后的 X、再旋转后的 Y 的顺序生成四元数，保持设备坐标，切换横竖屏不会额外旋转。参考方向取决于设备与浏览器，不能保证指向真北。

## 微信、抖音、TapTap

使用宿主提供的 `onAccelerometerChange`、`onGyroscopeChange` 和 `onDeviceMotionChange`，搭配各自的启停与取消监听接口。仅订阅可完整启停和解绑的通道。方向回调的 `alpha/beta/gamma` 按弧度处理。横屏正反向优先使用设备方向通知，缺少初始方向时以窗口宽高推断正向横屏或竖屏。设备方向通知只能调整三轴坐标，无法替代姿态样本。

| 平台 | 回调依据 |
| --- | --- |
| 微信 | [微信小游戏 SDK 接口](https://github.com/wechat-miniprogram/minigame-tuanjie-transform-sdk/blob/main/Runtime/WX.cs) 及 [Taro 方向回调说明](https://docs.taro.zone/docs/apis/device/motion/onDeviceMotionChange) |
| 抖音 | [加速度](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/api/javascript-api/device/jerkmeter/tt-on-accelerometer-change)、[角速度](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/api/javascript-api/device/gyroscope/tt-on-gyroscope-change)、[方向](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/api/javascript-api/device/device-motion/tt-on-device-motion-change) |
| TapTap | [加速度](https://developer.taptap.cn/minigameapidoc/dev/api/device/accelerometer/tap.onAccelerometerChange/)、[角速度](https://developer.taptap.cn/minigameapidoc/dev/api/device/gyroscope/tap.onGyroscopeChange/)、[方向](https://developer.taptap.cn/minigameapidoc/dev/api/device/motion/tap.onDeviceMotionChange/) |

**真机验证范围**　三家小游戏的三轴回调文档没有统一标注单位。当前采用微信生态记录的 [加速度 g](https://www.cnblogs.com/dianzan/p/9668488.html) 和 [角速度 rad/s](https://forum.cocos.org/t/topic/169396) 约定，加速度乘以 9.80665。抖音及 TapTap 的具体基础库仍需真机确认单位、横屏轴向和俯仰角正方向。适配器不根据读数大小猜测单位。没有可靠的独立重力向量或三轴磁场来源时，这两项只保留脚本写入值或启动值。指南针的航向角无法给出磁场向量。

## 复测

构建 SDK 后运行 `node --test tests/sensors.test.mjs` 检查单位、权限、旋转与会话生命周期。运行 `python -B -X utf8 tests/web_sensors.py`，将 Godot 4.8 的脚本读数与 2D、3D 导出模块对照，并检查浏览器和微信包选择的宿主模块。自动测试使用模拟设备事件，真机可先检查屏幕朝上静止时总加速度的 Z 约为 −9.81 m/s²，再检查绕单轴旋转和切换横屏后的轴向。
