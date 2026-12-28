# 虚拟目录与临时文件

Web 和小游戏的 2D、3D 模块使用同一套目录接口。`user://` 由当前游戏的存储实例管理，`res://` 只展示当前导出包已经链接的条目。目录查询不会扫描设备或读取用户的真实目录。

## 枚举目录

```gdscript
func list_slots() -> PackedStringArray:
    var dir := DirAccess.open("user://")
    dir.include_navigational = false
    dir.set_include_hidden(false)
    return dir.get_directories()
```

| 接口 | 行为 |
| --- | --- |
| `include_hidden`、`get_include_hidden()`、`set_include_hidden()` | 默认关闭。虚拟目录用名称开头的点识别隐藏项。已有的 `user://` 存档校验仍禁止写入以点开头的名称。 |
| `include_navigational`、`get_include_navigational()`、`set_include_navigational()` | 默认关闭。开启后，目录列表包含 `.` 和 `..`，两者的 `current_is_dir()` 均为真。 |
| `get_files()`、`get_directories()` | 返回按 Unicode 码点排序的 `PackedStringArray`。区分大小写，数字按文本比较。调用会结束当前枚举。 |
| `get_files_at()`、`get_directories_at()` | 使用默认选项，与其他目录实例上的设置相互独立。 |
| `list_dir_begin()`、`get_next()`、`current_is_dir()`、`list_dir_end()` | 枚举开始时记录名称，取下一项时检查当前选项。虚拟目录先列目录再列文件。Godot 的原生枚举顺序受文件系统影响，依赖顺序的脚本应使用排序后的列表。 |

`is_case_sensitive(path)` 对有效虚拟路径返回真。Windows 原版可能返回假。`is_equivalent(a, b)` 在当前目录下解析相对路径，比较时允许 `.`、`..` 和末尾斜杠。相同的合法字符串可直接判为等价。两种不同拼写必须解析到同一个已存在的虚拟条目。跨根、越过根目录、系统绝对路径和外部协议均无法匹配。比较时的路径简化不会放宽写入校验。没有符号链接、磁盘卷、系统隐藏属性或权限模拟。

## 临时文件和目录

```gdscript
func prepare_cache() -> PackedStringArray:
    var cache := DirAccess.create_temp("level")
    if cache == null:
        return PackedStringArray()
    var path := cache.get_current_dir().path_join("stage.txt")
    var file := FileAccess.open(path, FileAccess.WRITE)
    file.store_string("ready")
    file.close()
    return cache.get_files()
```

`FileAccess.create_temp(mode_flags, prefix, extension, keep)` 支持 `READ`、`WRITE`、`READ_WRITE` 和 `WRITE_READ`。扩展名可以写成 `txt` 或 `.txt`。`DirAccess.create_temp(prefix, keep)` 创建一个空目录。两个接口都在 `user://` 下选择未占用的名称。前缀和扩展名不能包含路径分隔符，生成的单个名称仍受 96 字符的存档规则限制。失败时返回 `null`，可用相应类的 `get_open_error()` 检查。

- 默认 `keep=false`。内容仅保存在本次游戏实例的内存中。临时文件的 `close()` 会提交剩余字节，关闭后仍可通过路径读取。最后一个局部引用释放时，文件才被移除。临时目录释放时会清理创建时的整个子树，即使已在该目录上调用 `change_dir()`。
- `keep=true` 会使用项目原有的持久化存储。关闭文件后数据保留，可用 `DirAccess.remove_absolute()` 手动清理。缺少持久化存储的宿主仍使用会话内存。
- 两种导出后端都会跟踪局部变量和直接的局部别名。显式赋值 `null`、编译器清除局部变量和退出函数均会释放相应引用。把非保留句柄直接返回、写入成员、存入容器、传给其他函数或捕获到闭包会触发 `TEMP_LIFETIME`。需要让句柄离开创建函数时，请显式传入常量 `keep=true`，并由接收方关闭文件。异步函数未结束时局部变量仍在其调用帧中。
- 2D 编译器会识别从临时句柄取得的路径及同一基本块内的 `path_join()`。它会在调用存档接口前再次检查 `user://` 范围。切换到 `res://` 后，请按普通项目数据的规则声明并读取资源。

## 验证

完成引擎构建后，运行 `node --test tests/directories.test.mjs` 检查存储隔离、枚举、文件生命周期和延迟写回。运行 `python tests/web_directories.py` 会在独立的配置与临时目录中使用锁定的 Godot 4.8 生成参照值，然后分别检查 `webgl2` 和 `webgl3d` 模块。对照用例会排序原生游标的结果，单独核对虚拟文件系统的大小写规则。
