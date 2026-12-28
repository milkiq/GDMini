# 二维骨架与多边形蒙皮

`Skeleton2D` 按场景树顺序收录直接相连的 `Bone2D`。例如 `Rig/Hip/Tip` 中，`Rig` 为骨架，`Hip` 和 `Tip` 都是骨骼。把 `Node2D`、精灵或武器作为 `Tip` 的子节点，就能跟随骨骼运动。普通节点会截断骨骼链，其下方的骨骼不计入这套骨架。

## 绑定与动画

把每根骨骼的局部初始变换保存在 `rest`。编辑器中的已有绑定请直接保留。下面的脚本适用于以场景初始姿态创建绑定的节点，假设 `Mesh` 是包含四个顶点的 `Polygon2D`，与 `Rig` 同级。

```gdscript
extends Node2D

@onready var hip: Bone2D = $Rig/Hip
@onready var tip: Bone2D = $Rig/Hip/Tip
@onready var mesh: Polygon2D = $Mesh

func _ready():
    hip.rest = hip.transform
    tip.rest = tip.transform
    mesh.skeleton = ^"../Rig"
    mesh.clear_bones()
    mesh.add_bone(^"Hip", PackedFloat32Array([1.0, 0.25, 0.0, 1.0]))
    mesh.add_bone(^"Hip/Tip", PackedFloat32Array([0.0, 0.75, 1.0, 0.0]))
    tip.rotation = 0.5
```

- `apply_rest()` 恢复自身局部变换。首个直接子骨骼在就绪时决定自动长度与角度。调用 `set_autocalculate_length_and_angle(true)` 可重新计算。场景字段 `bone_angle` 使用度，方法 `get_bone_angle()` 与 `set_bone_angle()` 使用弧度。
- `AnimationPlayer` 可直接驱动 `Rig/Hip:position`、`Rig/Hip/Tip:rotation` 等普通属性轨道。增删、重排骨骼和修改 `rest` 会在重新建立绑定时发出 `bone_setup_changed`。读取骨骼数量或索引可立即完成待处理的重建。直接播放姿态动画不会逐帧发出该信号。
- `set_bone_local_pose_override()` 在未安装修改栈时只记录姿态。可用 `rig.set_modification_stack(SkeletonModificationStack2D.new())` 安装空栈，在每次普通处理或调用 `execute_modifications(delta, 0)` 时按强度混合缓存姿态。按 Godot 4.8 的实际行为，`persistent` 为真时首次应用后清零强度，为假时重复应用。物理处理阶段不写回姿态。

## 蒙皮与边界

`Polygon2D.skeleton` 路径相对多边形，每个骨骼路径相对骨架。Canvas2D 和 WebGL2 都在 CPU 上按原始顶点建立三角索引与 UV，再应用当前骨骼姿态与逆绑定矩阵。每个顶点采用最大的四个正权重，同权保留较早的条目，归一化后截为 16 位。参考 Godot 4.8 的 GL Compatibility 渲染器，全零权重顶点落在骨架原点。反向填充关闭蒙皮。路径暂时不存在或权重数量与当前顶点数不符的条目不参与计算。

导出器会检查可静态解析的加权骨骼路径和绑定。缺失或不可逆的绑定矩阵、跨骨架路径、无效权重数组及非空修改栈会给出诊断。动态建立骨骼时，应在首次绘制前为所有加权骨骼及其祖先设置可逆的 `rest`。暂不支持 IK、物理骨骼、自定义修改器和带脚本或按场景本地化的修改栈。指向同一个修改栈实例的多个骨架会共享状态，建议为每套骨架单独创建栈。

基础节点启用 `skeleton2d`。修改栈和多边形蒙皮分别按需启用 `skeleton_stack`、`polygon_skin2d`。普通多边形项目不需要骨架和蒙皮模块。

## 对照

`python -B -X utf8 tests/skeleton2d.py` 用原版 Godot 执行骨架和动画脚本，比较两个 Web 导出模块的记录、挂点及绘制顶点。无窗口原版的顶点参考来自实际骨骼矩阵及 GL Compatibility 权重换算，未使用 GPU 像素截图。`node --test tests/skeleton2d.test.mjs` 检查权重排序、姿态缓存、移除重挂以及三角形折叠。
