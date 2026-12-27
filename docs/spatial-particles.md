# 三维粒子

`webgl3d` 支持 `CPUParticles3D` 及使用 `ParticleProcessMaterial` 的 `GPUParticles3D`。两者共享 JavaScript 粒子模拟和 WebGL2 实例绘制。后者保留 Godot 节点和材质接口，模拟仍消耗 CPU 时间。在小游戏里应按实际发射数量、曲线数量和设备帧耗时评估效果预算。

## 支持范围

- 发射数量、寿命、单次发射和 `finished`、预热、速度倍率、爆发程度、随机性、固定帧率、种子、重启、手动推进、世界或局部坐标。`GPUParticles3D` 可设置数量比例、四个绘制通道和 `emit_particle()` 的变换、速度、颜色及自定义数据。
- 发射形状支持点、球体、球面、盒和环。`CPUParticles3D` 还支持点数组、方向数组和颜色数组。支持方向、散射、重力、速度、线性和径向加速度、切向加速度、轨道运动、阻尼、初始角度、角速度、缩放、色相变化与动画帧偏移等常用参数。兼容接口参见 [CPUParticles3D](https://docs.godotengine.org/en/stable/classes/class_cpuparticles3d.html)、[GPUParticles3D](https://docs.godotengine.org/en/stable/classes/class_gpuparticles3d.html) 和 [ParticleProcessMaterial](https://docs.godotengine.org/en/stable/classes/class_particleprocessmaterial.html)。
- 支持 `Curve` 的自由与线性切线、采样和烘焙，支持 `Gradient` 的线性、常量和三次采样以及 sRGB、线性 sRGB、Oklab 色彩空间。可从编辑器读取或脚本创建 `CurveTexture`、`CurveXYZTexture` 和 `GradientTexture1D`。颜色渐变通过实例颜色传入，标准材质需要打开 `vertex_color_use_as_albedo`。
- 标准材质和着色器也可使用动态 `GradientTexture2D`。支持线性、径向、方形、锥形填充、重复与镜像重复。修改渐变或填充参数时刷新纹理。
- 粒子处理材质可使用 `velocity_limit_curve` 限制位移速度，按 `scale_over_velocity` 指定的速度区间采样 `scale_over_velocity_curve`。开启 `use_scale_3d` 时，初始缩放分别使用 XYZ 三轴的随机范围。
- 标准材质粒子公告板可使用 `particles_anim_h_frames`、`particles_anim_v_frames` 和 `particles_anim_loop`。自定义空间着色器可以读取 `INSTANCE_CUSTOM`。实例颜色、变换和自定义值共用一次缓冲区更新，多个绘制通道可以复用同一批实例。

## 边界

未实现粒子着色器、轨迹、粒子碰撞、吸引器、湍流、子发射器和 GPU 点纹理发射。固定种子用于 GDMini 内部复现。散射分布、速度积分、曲线离散采样、粒子排序和跨帧插值与原版可能不同。渐变纹理上传为 RGBA8，超出显示范围的颜色会被限制在 0 至 1。`capture_aabb()` 根据当前可见实例和首个绘制网格计算。粒子和曲线资源独立按需打包。

## 验证

```sh
node node_modules/typescript/lib/tsc.js -p tsconfig.json
node tests/spatial_particles.mjs
python -B -X utf8 tests/spatial_particles.py --mini
```

单元测试检查一次性结束信号、种子重现、局部与世界坐标、曲线、手动发射和多通道。Python 测试在临时场景中用原版 Godot 4.8 对照导出脚本的资源属性和采样值。`--chrome` 另检查浏览器像素，`--mini` 加测微信、抖音和 TapTap SDK 模拟环境。像素测试分别验证预热位移、颜色、缩放、图集帧和 WebGL 上下文恢复。
