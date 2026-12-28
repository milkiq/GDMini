# Web 与小游戏的 Parallax2D

Godot 4.8 的 `Parallax2D` 可以直接写在场景里，也可以从 GDScript 创建。导出器按需启用 `parallax`。只有相机、没有视差层的项目会裁掉视差节点、相机监听和重复绘制模块。

## 制作横向滚动背景

将可水平拼接的 512 像素宽背景放进 `Parallax2D` 下的 `Sprite2D`。关闭精灵的 `centered`，把左边缘放在视差层的局部原点。以下示例适用于宽度不超过 512 个世界单位的视野。

```gdscript
extends Node2D

func _ready():
    var sky: Parallax2D = $Sky
    sky.scroll_scale = Vector2(0.3, 1.0)
    sky.repeat_size = Vector2(512, 0)
    sky.repeat_times = 1
    sky.autoscroll = Vector2(-24, 0)
```

相机向右移动时，背景以相机水平速度的 30% 向左移动，另有每秒 24 个单位的自动滚动。视野变宽或相机缩小时，可增大 `repeat_times`。重复范围不足会留下空白，子节点内容也需要能在指定宽度处拼接。

## 位置和相机

| 属性 | Godot 4.8 的行为 |
| --- | --- |
| `scroll_scale` | 每轴独立计算。0 使背景跟随视口，1 与普通世界物体同速。 |
| `scroll_offset` | 指定背景自身的偏移。相机更新不会覆盖它。 |
| `screen_offset` | 同一视口的当前相机用屏幕中心减去逻辑视口尺寸的一半更新此值。缩放、旋转、固定左上锚点和相机偏移都会影响结果。启用变换像素对齐后，偶数尺寸轴采用就近取整，奇数尺寸轴向下取整。 |
| `ignore_camera_scroll` | 打开后可手动驱动 `screen_offset`。清除此标志后，下一次相机滚动通知恢复自动更新。 |
| `follow_viewport` | 默认开启。若置于已跟随视口的 CanvasLayer 下，可以关闭此项以去掉额外的视口位移。 |
| `limit_begin` 和 `limit_end` | 按轴把滚动输入限制在起点与终点减视口尺寸之间。如果区间小于该方向的视口尺寸，该轴的限制不生效。 |

视差层在进入场景树时由上述偏移计算本地 `position`。将固定的内容位移放在子节点上，或通过 `scroll_offset` 调整。复制节点时会保留视差参数、旋转和缩放，副本进入场景树后重新计算位置。

写入 `scroll_scale`、上下限、`follow_viewport` 或节点缩放后，位置在下一次实际滚动更新时重算。需要立即读取位置时，可以在改好配置后更新 `scroll_offset` 或 `screen_offset`。重复写入相同的偏移量不会触发重算。

## 重复绘制与剪裁

* `repeat_size` 按视差层局部尺寸设置。负值钳制到零，零关闭对应轴。自动滚动只在至少一个轴启用重复且 `autoscroll` 非零时运行。此时两个方向都累加速度乘以空闲帧时间，启用重复的轴按未缩放的周期回绕。
* `repeat_times` 最小为 1。每个启用的轴会绘制原件和指定数量的副本。取值 1 时偏移为 0、1 个周期，取值 2 时偏移为 −1、0、1 个周期。双轴按先行后列的顺序排列。缩放和旋转使用视差层的坐标轴。
* 子树继承最近的有效重复设置。普通 Node、画布边界、子视口和 `top_level` 会中断继承。重复只作用于绘制。脚本、输入目标、碰撞体和节点本身保持一份。
* `Control.clip_contents` 先合并重复区域的包围盒，再与父级剪裁区相交。普通绘制命令会估算可见副本范围。含顶点着色器位移的命令保留全部候选副本，过大的重复次数可能造成高内存开销。
* 暂不支持把重复项本身作为 `clip_children` 遮罩。能从场景里判定时，导出器报告 `MASK_PARALLAX`。运行中动态引入这种组合也会报错。旧版 `ParallaxBackground` 与 `ParallaxLayer` 未接入。

## 验证

在完成引擎编译后运行以下命令。第二条对照原版状态与生成的游戏模块。最后一条还会检查 Godot Compatibility、Canvas2D 和 WebGL2 的完整 320×180 画面。

```powershell
node --test tests/parallax.test.mjs
python -B -X utf8 tests/web_parallax.py
python -B -X utf8 tests/web_parallax.py --chrome --native-window
```
