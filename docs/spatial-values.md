# 空间数学值

Godot 4.8 的 Web Compatibility 导出在 `webgl3d`、`webgl2` 和对应的小游戏包中共用空间数学值。2D 项目可在脚本中计算相机、朝向和包围盒，使用这些值不会引入 3D 场景树或渲染器。

| 类型 | 4.8 方法数 | 典型用途 |
| --- | ---: | --- |
| Quaternion | 19 | 轴角、最短旋转、球面插值、带时间的球面三次插值 |
| Basis | 21 | 六种欧拉顺序、正交化、反射、局部与全局缩放 |
| Transform3D | 13 | 仿射逆、局部与全局变换、插值、朝向 |
| Plane | 11 | 三面交点、投影、射线和线段求交 |
| AABB | 25 | 端点、轴选择、相交、合并、射线和线段求交 |
| Projection | 26 | 透视、正交、偏轴与双眼投影、视锥面、求逆 |
| Vector3.outer | 1 | 两个向量的外积矩阵 |

支持常量、场景导出字段、构造与复制、分量写回、类型化数组和字典。矩阵的 `x/y/z/w` 和数字索引访问列。修改嵌套分量后，先前保存的值保持原样。`Transform3D` 可与向量、平面、包围盒及 `PackedVector3Array` 相乘。非均匀缩放下平面法向使用逆转置。求交未命中返回 `null`。

`str`、`var_to_str`、`var_to_bytes`、`hash`、`JSON.from_native` 和对应解码遵循各自的排列。特别是 `Basis` 和 `Transform3D`，Variant 文本和二进制按行，原生 JSON 按列。解码只构造已知数据类型，不加载对象或脚本。

## 边界与验证

- 使用锁定的 `4.8-p6-v6-web-projection` Recorder。旧版缺少已折叠的平面或投影常量时，导出会报错。
- 支持参数默认值 `handle: RID = RID()`。导出器核对原版和 Recorder 的方法元数据与参数槽，只恢复已确认的空句柄。独立的 `RID()` 折叠常量仍会被拒绝。
- 空间分量按单精度 `real_t` 存储。数值对照允许 `2e-5` 的相对或绝对误差。旋转轴、单位四元数和非奇异矩阵仍需满足 Godot 方法的输入条件。奇异矩阵、无效索引等错误输入不保证重现编辑器诊断。
- 2D 导出依赖静态类型和已链接的操作。仅在外部数据中出现的类型应在脚本里显式声明。脚本未使用的投影计算、包围盒扩展查询和四元数三次插值可分别裁剪。
- 运行 `npm.cmd run build`、`node tests/boundaries.mjs`、`node tests/spatial_math_values.mjs` 和 `python tests/spatial_math_values.py`。最后一项包含边界样例和 560 组固定种子的输入，用原版 Godot 对比两个压缩模块，核对全部 116 个方法的 API 哈希，并检查微信包裁剪。
- 加 `--minigames` 可额外构建使用这些值的微信 3D 包和抖音 2D 包。传入 `--keep` 可在 `.work/spatial-math-values` 查看生成的项目及报告。
