# 二维物理关节

用两个 `PhysicsBody2D` 和一个关节节点制作车轮、摆锤、弹簧或滑轨。至少一端需要可以移动的 `RigidBody2D` 才会产生动力学响应。关节与刚体接触在同一物理步内迭代，Planck 和 Rapier 导出共用这套求解。

## 运行时挂接

场景里有两个同级节点 `Base` 和 `Wheel` 时，可以把下面的脚本放在它们的父节点上。`Base` 可以是静态物体，`Wheel` 使用带碰撞形状的刚体。

```gdscript
extends Node2D

func _ready():
    var pin := PinJoint2D.new()
    pin.position = $Wheel.position
    pin.node_a = ^"../Base"
    pin.node_b = ^"../Wheel"
    pin.motor_target_velocity = 3.0
    pin.motor_enabled = true
    add_child(pin)
```

路径从关节节点解析。场景节点在所有节点进树后、关节的 `_ready()` 前绑定。也可以在运行中修改 `node_a` 或 `node_b`。空路径、非物理节点或两端相同都会解除绑定。物体退出场景树时会同时解除关节。原物体重新进树后，先清空再写回对应路径，或把关节重新挂入场景树。重复写入同一路径不会触发重绑。

`disable_collision` 默认为真，在两端互相添加碰撞排除。切换该属性会按当前姿态重建关节。解绑或释放时移除这对排除。手动碰撞排除与关节使用相同的物体列表，多个关节或手动排除共用同一对物体时没有独立的引用计数。

## 参数和更新时机

| 节点 | 绑定时确定 | 可在运行中调整 |
| --- | --- | --- |
| `PinJoint2D` | 以关节世界位置作为共同支点，记录两个物体原点的初始连线 | `softness`、`motor_enabled`、`motor_target_velocity`、`angular_limit_enabled`、`angular_limit_lower`、`angular_limit_upper` |
| `DampedSpringJoint2D` | 从关节原点沿局部正 Y 轴取 `length` 作为第二锚点 | `stiffness`、`damping`、`rest_length` |
| `GrooveJoint2D` | 物体 A 上的槽从关节原点沿局部正 Y 轴延伸 `length`，物体 B 上的滑块锚点位于 `initial_offset` | 改变槽长或初始偏移后重新绑定 |

关节位置、方向和锚点几何在绑定时换算为物体局部坐标。移动关节节点不会拖动物体。弹簧的 `rest_length` 初始为零时以两个世界锚点的距离为静止长度。绑定后再写入零时采用当时的 `length`。角度单位是弧度，目标角速度单位是弧度每秒。与锁定的 Godot 4.8 一致，铰链限位按两个物体原点连线相对初始方向的转角判断。

铰链和滑槽的 `bias` 控制每步位置误差修正比例。零值沿用工程设置 `physics/2d/solver/default_constraint_bias`，默认 0.2。有关节参与时使用 `physics/2d/solver/solver_iterations`，默认迭代 16 次。

## 服务器和限制

用关节的 `get_rid()` 调用 `PhysicsServer2D.joint_get_type()`，未绑定时返回 `JOINT_TYPE_MAX`。支持通用参数、双向碰撞排除、铰链参数及标志、弹簧参数的读写。服务器侧直接修改的值不会改写节点属性，重绑时按节点属性恢复相应配置。服务器接口限节点持有的关节，独立关节 RID 的创建、构造、清除和释放尚未开放。

多个耦合关节、连续碰撞和复杂接触堆叠可能因求解次序出现差异。没有实现按整组相连物体同时休眠及唤醒。滑槽需要非零长度。调试绘制和编辑器配置警告不随游戏导出。只使用一种关节时可裁掉其他类型及未使用的服务器接口。

## 验证

使用已编译的引擎运行 `node --test tests/joints2d.test.mjs`。运行 `python -B -X utf8 tests/joints2d.py` 对照 Godot 4.8 的 12 帧动力学、节点重绑和碰撞排除记录，并检查两种物理后端与单铰链项目的裁剪。
