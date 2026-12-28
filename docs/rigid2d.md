# 2D 刚体与移动平台

`RigidBody2D` 支持场景和脚本构造。勾选接触监视时，需要同时把 `max_contacts_reported` 设为正数。下面的例子让一个小球起跳，并在落地后接收接触信号。

```gdscript
extends RigidBody2D

func _ready():
    contact_monitor = true
    max_contacts_reported = 4
    body_entered.connect(landed)
    apply_central_impulse(Vector2(0, -240))

func landed(body: Node):
    print(body.name)
```

## 状态和运动

- 支持质量、自动或手动惯量、自动或自定义质心、旋转锁定、线速度和角速度、沿指定轴设速、中心或偏心力和冲量、持续力和扭矩。重力、线性阻尼、角阻尼分别按 `Area2D.priority` 从高到低叠加，再由刚体决定合并或替换阻尼。项目默认值作为最后一层。
- 水域、风场等可分别配置 `gravity_space_override`、`linear_damp_space_override` 和 `angular_damp_space_override`。五种模式可独立使用。物理步先计算受力，再更新重叠关系。首次进入、退出或修改掩码会延后一步反映到刚体受力中。与 Godot 4.8 的 GodotPhysics2D 一致，运行时从一个已启用的模式切换到另一个时，先设为 `SPACE_OVERRIDE_DISABLED` 再打开新模式，才能刷新服务端行为。
- 物理服务保存下一步状态。脚本调用 `apply_impulse` 后直接状态立刻改变，节点的速度和位置在下一次物理同步发布。支持 `custom_integrator` 和 `_integrate_forces(state)`，其中可以读取接触、修改变换和速度，也可以调用 `integrate_forces()` 应用重力与阻尼。
- 支持手动睡眠、静置后自动睡眠、冲量唤醒、冻结和解冻。支持 `sleeping_state_changed`、`body_entered/exited`、`body_shape_entered/exited` 和 `get_colliding_bodies()`。计数按接触点，信号按碰撞体和形状对去重。
- `PhysicsMaterial` 支持内嵌资源、外部 `.tres` 与动态构造，可配置 `friction`、`rough`、`bounce`、`absorbent`。
- `StaticBody2D` 的恒定线速度和角速度可用于传送带。`AnimatableBody2D.sync_to_physics` 开启时，脚本写入的位置在下次物理同步生效。角色站上平台后可读取 `get_platform_velocity()`，并通过地板或墙的平台层和 `platform_on_leave` 控制跟随与离开速度。

## 服务器接口

`PhysicsServer2D` 接受场景节点的 RID。可读取场景空间、形状、对象 ID、模式、直接状态、层与掩码，可向刚体施力和读写常用状态或参数。使用 `PhysicsTestMotionParameters2D` 和 `PhysicsTestMotionResult2D` 做无位移试探，支持排除 RID、实例 ID、恢复接触和安全距离。

```gdscript
var query := PhysicsTestMotionParameters2D.new()
query.from = global_transform
query.motion = Vector2(0, 24)
var result := PhysicsTestMotionResult2D.new()
if PhysicsServer2D.body_test_motion(get_rid(), query, result):
    print(result.get_collision_normal())
```

## 精度与限制

- Planck 与 Rapier 的原有运动查询和宽阶段索引保持独立。刚体共用 TypeScript 的凸体接触、顺序冲量和位置修正。用于小规模碰撞、弹跳、抛射、机关等场景。接触排序、形状组合后的惯量、摩擦、回弹、静置阈值与多体堆叠可能和 GodotPhysics2D 不同。支持[铰链、阻尼弹簧和滑槽关节](joints2d.md)，暂不支持复杂受力岛休眠。同优先级区域按场景顺序处理，建议有覆盖关系时显式指定不同的优先级。
- 两种连续检测模式均采用平移形状扫描。单个形状优先处理本步最早的连续命中，大角速度或一帧多次弹射的轨迹可能有差异。
- 冻结后停止动力学，冻结模式可读取。移动的平台建议使用 `AnimatableBody2D`。服务器只支持节点拥有的物体与当前世界。没有独立创建或释放低级刚体、形状、空间和服务器回调。静态和运动学对象的直接状态只提供查询快照。仅可单独禁用对应一个物理形状的所有者。
- 服务器的参数或状态写入会与节点共享部分属性，脚本若依赖两套值之间的独立缓存，应以原版项目逐帧对照。
- `body_test_motion` 支持 `collide_separation_ray`。复用 `PhysicsTestMotionResult2D` 时先判断布尔返回值。未命中会清空碰撞对象和实例 ID，并更新行程。接触点、法线、深度、RID 及安全比例等仍可保留前一次命中的值。

## 回归验证

`npm run build` 后运行 `node --test tests/rigid2d.test.mjs` 和 `python -B -X utf8 tests/rigid2d.py`。后者在固定 Godot 4.8 上运行源场景，再回放两套后端导出的模块。比较刚体、接触、休眠、脚本积分和移动平台行为，另检查非法参数以及纯角色微信小游戏的模块裁剪。

`python -B -X utf8 tests/platforms2d.py` 对照多个区域对重力与两种阻尼的独立覆盖、掩码变化、运行时优先级和刚体替换模式。
