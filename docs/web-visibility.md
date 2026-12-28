# 二维屏幕可见性与自动启停

Canvas2D 和 WebGL2 共用同一次场景遍历。导出场景或脚本使用 `VisibleOnScreenNotifier2D` 时会带入 `screen_notifier`。使用 `VisibleOnScreenEnabler2D` 还会带入 `screen_enabler` 与节点处理模式所需的 `scene_timers`。两个类均可在场景中配置或由脚本构造。

## 屏幕事件

`rect` 的默认值为 `Rect2(-10, -10, 20, 20)`。`show_rect` 只控制编辑器预览。在运行时设为假仍会收到屏幕信号。

节点入树时 `is_on_screen()` 为假。渲染时会使用相机、CanvasLayer、父级变换、可见层、视口遮罩和继承透明度判定。局部矩形先与节点自身的绘制边界合并。空绘制列表的初始边界为 `Rect2()`，因此偏离原点的区域也可能覆盖原点。变换后的轴对齐包围盒接触视口边缘就算可见。视差重复实例采用合并边界。

只有实际参与当前帧的 SubViewport 才贡献结果。隐藏、移动或修改矩形后，状态会在渲染遍历结束时更新。每次变化只发一次 `screen_entered` 或 `screen_exited`。回调读取到新状态。移出场景树直接清除状态，无额外的离屏信号。

## 自动启停

启用器入树时将 `enable_node_path` 指向的节点设为 `PROCESS_MODE_DISABLED`。默认路径是 `..`。屏幕信号发出后再更新处理模式，因而回调仍能观察到目标先前的模式。离屏时目标停用。

| enable_mode | 入屏后的 process_mode |
| --- | --- |
| ENABLE_MODE_INHERIT | PROCESS_MODE_INHERIT |
| ENABLE_MODE_ALWAYS | PROCESS_MODE_ALWAYS |
| ENABLE_MODE_WHEN_PAUSED | PROCESS_MODE_WHEN_PAUSED |

修改目标路径会立即把当前状态应用到新目标，旧目标保留原有模式。清空路径或卸载启用器也不会恢复历史模式。目标已释放或路径无效时跳过更新。重复写同一路径不会重新查找目标，重复写同一模式会重新应用。

边界判定不检查像素遮挡，也不推算着色器顶点位移。变换不可逆时跳过自定义绘制的额外局部边界。无窗口 Godot 的空渲染后端无法提供屏幕事件参考。

## 独立验证

使用已编译引擎运行 `node --test tests/screen_visibility.test.mjs`。运行 `python -B -X utf8 tests/web_visibility.py` 会检查场景属性、脚本导出、无窗口生命周期、原版 22 次屏幕回调的记录及功能裁剪。加上 `--native-window` 可用 Godot 4.8 的 Compatibility 窗口逐项比较所有回调与 26 帧状态。加上 `--chrome` 会从两种浏览器后端逐帧读取状态色块，三个通道分别表示通知器、启用器和目标节点的处理状态。
