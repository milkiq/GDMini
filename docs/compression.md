# 压缩存档和 ZIP 关卡包

2D 和 3D 导出共用同步压缩实现，无需浏览器的 CompressionStream、Node.js 或原生插件。选择格式时先看文件来源。

| 数据来源 | 读取方式 | 写入方式 |
| --- | --- | --- |
| 单个 zlib 流或 `.gz` 文件 | `PackedByteArray.decompress` 或 `decompress_dynamic` | `PackedByteArray.compress` |
| 原版 Godot 的压缩存档，文件头为 `GCPF` | `FileAccess.open_compressed` | 同一接口写入 `user://`，调用 `close()` 提交 |
| 含多个文件的 ZIP 关卡包 | `ZIPReader` 按条目读取 | `ZIPPacker` 创建或追加到 `user://` |

## 字节流

~~~gdscript
func load_level() -> PackedByteArray:
    var data := FileAccess.get_file_as_bytes("res://levels/map.gz")
    return data.decompress_dynamic(1048576, FileAccess.COMPRESSION_GZIP)
~~~

`compress(mode)` 和 `decompress(buffer_size, mode)` 支持以下 `FileAccess` 常量。互通以解压后字节一致为准，压缩后的字节序列可能因编码器而异。

- `COMPRESSION_FASTLZ` 为默认值。支持 FastLZ 1 和 2 两种编码级别。Godot 会将不足 16 字节的输入补零到 16 字节，请保存原始长度并传给 `decompress`。
- `COMPRESSION_DEFLATE` 使用 zlib 封装，包含 Adler-32 校验。ZIP 条目内部使用的裸 DEFLATE 流不能直接传给此模式。
- `COMPRESSION_GZIP` 读取单个 gzip 成员，校验 CRC 和原始大小。

`decompress_dynamic(max_output_size, mode)` 仅支持 DEFLATE 和 GZIP。建议按关卡的预计上限指定正数。负数仍受 8 MiB 上限约束。0、超出容量、流截断、校验失败、格式不符、流末尾多余数据以及不支持的模式均返回空 `PackedByteArray`。空输入的 `compress` 也返回空数组。FastLZ 本身不带校验和。Zstd、Brotli、预置字典、拼接 gzip 成员和加密不在支持范围内。

## GCPF 存档

~~~gdscript
func save_slot(data: PackedByteArray) -> bool:
    var file := FileAccess.open_compressed("user://slot.gcpf", FileAccess.WRITE, FileAccess.COMPRESSION_DEFLATE)
    if file == null:
        return false
    var ok := file.store_buffer(data)
    file.close()
    return ok and file.get_error() == OK

func load_slot() -> PackedByteArray:
    var file := FileAccess.open_compressed("user://slot.gcpf", FileAccess.READ)
    if file == null:
        return PackedByteArray()
    var data := file.get_buffer(file.get_length())
    file.close()
    return data
~~~

支持 Godot 4.8 默认的 4096 字节分块格式，含块长度表、最后一块和结尾标记。读取时从文件头选择 FastLZ、DEFLATE 或 GZIP，先校验并解压全部块。写入时使用 `WRITE` 或 `WRITE_READ`，两者都创建只写缓冲区。位置、长度和 `seek` 按未压缩字节计算。不能越过现有长度定位，不支持 `READ_WRITE` 和 `resize`。

保存游戏进度时可以直接使用 `store_var` 和 `get_var` 读写字典、数组等数据，沿用普通存档的 Variant 类型限制。读取时使用默认的对象开关，不支持还原对象实例。需要对数值调用 `typeof` 时，用 `var score: float = file.get_var()` 等显式类型接收。JavaScript 中的 `1.0` 和 `1` 是同一个数，直接对无类型的整数值调用 `typeof` 可能报类型不明确。

打开失败返回 `null`，可调用 `FileAccess.get_open_error()`。`flush()` 不提交压缩存档，请显式调用 `close()`。超限写入会返回失败，并保留之前的存档。即使选择 GZIP 模式，生成的文件仍含 GCPF 外层结构。需要标准 `.gz` 时将 `data.compress(FileAccess.COMPRESSION_GZIP)` 写入普通文件。

## ZIP 关卡包

~~~gdscript
func level_text() -> String:
    var archive := ZIPReader.new()
    if archive.open("res://levels.zip") != OK:
        return ""
    var bytes := archive.read_file("world/第一关.json")
    archive.close()
    return bytes.get_string_from_utf8()

func export_level(data: PackedByteArray) -> bool:
    var archive := ZIPPacker.new()
    if archive.open("user://levels.zip") != OK:
        return false
    archive.compression_level = ZIPPacker.COMPRESSION_FAST
    if archive.start_file("world/第一关.json") != OK:
        return false
    if archive.write_file(data) != OK or archive.close_file() != OK:
        return false
    return archive.close() == OK
~~~

- `ZIPReader.open` 接受单卷 ZIP32，支持存储和 DEFLATE 方法及带或不带签名的数据描述符。打开时校验目录、本地头、范围和路径，读取时才展开指定条目并校验长度和 CRC-32。`get_files()` 以目录顺序返回 `PackedStringArray`，包括以 `/` 结尾的目录。
- `file_exists`、`read_file`、`get_compression_level` 的第二个参数默认为区分大小写，传 `false` 可忽略大小写。缺失或损坏的条目返回空字节数组，合法空文件也是空数组。`get_compression_level` 像原版 minizip 一样按标志位估计级别，找不到时返回 -1。
- `ZIPPacker` 支持 `APPEND_CREATE` 和 `APPEND_ADDINZIP`。追加前校验旧包的每个条目，重建目录时不保留额外字段和注释。支持 `add_directory`、`start_file`、多次 `write_file`、`close_file` 和 `close`。支持 Unix 权限和修改时间。`compression_level` 或对应的设置、读取方法接受 -1 到 9，0 表示不压缩的 DEFLATE 数据块。
- 只有成功关闭整个包才提交到存储。每一步都应检查错误码。拒绝重复条目、特殊文件、符号链接、ZIP64、分卷、加密、自解压前缀和 `APPEND_CREATEAFTER`。不提供解压到宿主文件系统、挂载资源包或执行归档内脚本的能力。

## 路径和容量

`res://` 只读。字面量数据路径由链接器收集，单独查询 `file_exists` 不会打包内容。对运行时计算的项目路径，在导出时用 `--resources gdmini.resources.json` 明确列出每个数据文件。例如以下声明可用于两条导出链。3D 的这个选项仅支持数据文件。

~~~json
{"version":1,"dataFiles":["res://levels/forest.zip","res://levels/desert.zip"]}
~~~

支持按二进制打包 `.bin`、`.zip`、`.gz`、`.gzip`、`.zlib`、`.deflate`、`.fastlz`、`.gcpf`。动态路径不能借用其他调用链接的未声明文件。`user://` 使用现有的游戏存储命名空间，先创建存档所在的父目录。2D 导出时请让编译器能确定写入路径的 `user://` 前缀。ZIP 内使用相对路径和 UTF-8 文件名，每段至多 96 个 UTF-16 代码单元，总长至多 512。拒绝绝对路径、反斜杠、空段、隐藏段、含 `..` 的名称和不符合存档命名规则的字符。

| 项目 | 上限 |
| --- | --- |
| 单个字节流、GCPF 存档或 ZIP 条目的未压缩数据 | 8 MiB |
| 单个压缩流、完整 GCPF 文件或完整 ZIP 包 | 9 MiB |
| ZIP 全部条目的未压缩数据总和 | 16 MiB |
| 每个 ZIP 的条目数，含目录 | 1024 |

这些上限独立于宿主配额。脚本数组、临时缓冲区、存储使用的 Base64 以及包内嵌数据会另外占用内存或存储空间。宿主存储不可用时，标准浏览器和小游戏适配器会打印警告并退回会话内存，此时重启后无法保留新进度。小游戏建议使用较小的关卡包，按需读取。

## 验证

以下命令在仓库根目录执行。互通测试需要已配置的 Godot 4.8 和启用 ZIP 模块的 Recorder。测试先执行 Node.js 单元测试，再由原版生成样本并读回两个导出端写出的数据，另用 Python 标准库校验，检查插件 SDK 的浏览器和微信打包以及未使用压缩时的裁剪。

~~~powershell
npm.cmd run build
python -B -X utf8 tests/web_compression.py
~~~

只验证格式、容量和损坏输入时，构建后可单独运行 `node --test tests/web-compression.test.mjs`。
