# 角色模型、蒙皮与形状键

在 `webgl3d` 下可引用 `.glb` 和带配套缓冲区的 `.gltf` 场景。构建器在临时副本中调用锁定的 Godot 4.8 导入器，通过场景状态和资源接口提取节点、网格、材质、贴图、动画库和关节数据。导入时解出的图片也走现有媒体打包流程，不需要预先把图片写入项目。客户端无需再次解析 glTF。

## 角色与骨骼

- `Skeleton3D` 支持关节名称和索引、父子关系、元数据、局部静止变换和姿势、全局静止变换和姿势、禁用、复位、运动缩放和 `show_rest_only`。全局骨骼变换仍以骨架为参照。取得世界坐标时使用 `skeleton.global_transform * skeleton.get_bone_global_pose(index)`。参见 [Godot Skeleton3D](https://docs.godotengine.org/en/stable/classes/class_skeleton3d.html)。
- `Skin` 支持按名称和按索引绑定。支持通过 `create_skin_from_rest_transforms()` 生成逆绑定姿势。`MeshInstance3D` 的 `skeleton` 默认指向父节点，可显式设置。`BoneAttachment3D` 能跟随指定骨骼，也可使用外部骨架。
- `AnimationPlayer` 的位置、旋转和缩放轨道可指向 `Skeleton3D:Hand` 这样的路径。骨架同时驱动多个表面时共享关节矩阵。WebGL2 顶点阶段读取 3 列、每个绑定一行的 RGBA32F 纹理，每个顶点支持 4 或 8 个权重。调色板只在骨架或绑定变动后上传，彩色和阴影通道使用同一组变换。
- `ArrayMesh` 支持归一化与相对两种形状键模式。可用 `MeshInstance3D` 的形状键索引或 `Animation.TYPE_BLEND_SHAPE` 轨道控制权重。每个实例保留独立权重，CPU 合成活跃形状的顶点、法线和切线。权重变动时更新顶点缓冲区，之后再由 GPU 蒙皮。高面数模型同时启用许多形状键时需要在目标机测量开销。
- `bake_mesh_from_current_skeleton_pose()` 和 `bake_mesh_from_current_blend_shape_mix()` 可分别获取当前蒙皮或形状键的快照。骨骼快照不合成形状键，两种快照都不复制材质。参见 [Godot MeshInstance3D](https://docs.godotengine.org/en/stable/classes/class_meshinstance3d.html)。

## 范围与验证

导入结果仍需满足运行时的节点、资源和材质覆盖范围。没有实现骨骼修改器链、IK、布娃娃、自动重定向、动画状态机和完整根运动。每个绑定纹理的行数受设备 `MAX_TEXTURE_SIZE` 限制。当前验证对象是 Godot 导入器能读取的自包含 GLB 和带本地二进制缓冲区的 glTF，不保证任意扩展、外部转换器或专有模型格式。

```sh
node node_modules/typescript/lib/tsc.js -p tsconfig.json
node tests/spatial_skin.mjs
python -B -X utf8 tests/spatial_skin.py --mini
```

测试直接生成两个面板构成的模型、关节、动画、梯度贴图和形状键。通过原版 4.8 运行脚本，对照骨骼和附件的变换、逆绑定、禁用和复位、动画权重，并用原版变换计算预期顶点，核对运行时烘焙结果。`--chrome` 增加浏览器 WebGL2 像素检查，`--mini` 再运行微信、抖音和 TapTap SDK 模拟环境。检查对比画面中两个面板各自的位移、纹理颜色与上下文恢复结果。
