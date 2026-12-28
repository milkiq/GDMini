"""Actionable CLI and workbench diagnostics. Keep the original issue intact."""


HINTS = {
    'TOOL_VERSION': 'Recorder 与工具锁不匹配，请使用同一发行版中的二进制。',
    'EDITOR_VERSION': '请使用与当前插件配套的官方 Godot 4.8-stable 编辑器。',
    'API_VERSION': 'extension_api.json 不匹配，请恢复同一发行版的 SDK。',
    'SPATIAL_OPTIONS': '3D 工程请选择 webgl3d，关闭 2D 专用的物理、触控布局、资源清单和功能裁剪选项。',
    'SPATIAL_CLASS': '当前 3D 运行时尚未实现该节点或资源。请查看 3D 支持范围并检查关联的场景和脚本。',
    'SPATIAL_SINGLETON': '当前 3D 运行时尚未提供该 Godot 单例。请检查使用它的脚本。',
    'SPATIAL_SCRIPT': '脚本使用了尚未支持的 GDScript 指令。请检查提示中的脚本和函数。',
    'SPATIAL_SHADER': '检查着色器的 #include 路径，使用工程内的 .gdshaderinc 文件并避免循环引用。',
    'TRANSLATION_CATALOG': '请检查项目翻译资源。压缩的 .translation 需要保留能还原键名的 CSV 源文件和正确的导入设置。',
    'TRANSLATION_PLURAL': '请检查语言包的 Plural-Forms。当前支持基于 n 的整数运算、比较、逻辑运算与条件表达式。',
    'TRANSLATION_REMAP': '请检查国际化设置中的语言资源重映射。当前支持文本语言包，尚未按语种替换图片或音频。',
    'SPATIAL_FONT': '用构建台实际调用的 Python 安装 fonttools，或关闭 3D 资源压缩。',
    'NO_PROJECT': '请选择包含 project.godot 的工程根目录。',
    'METADATA_KEY': '对象元数据键需要 String 或 StringName，不能通过成员清单改变键类型。',
    'PACKAGE_CONFLICT': '启动场景和同步依赖应留在主包，请检查子包根路径与预加载时机。',
    'PACKAGE_RULE': '按依赖分包选择 auto，启动时全部挂载选择 startup。只有 auto 支持为自动分包设置首帧后预取。',
    'PACKAGE_BUDGET': '检查预检报告中的物理分包和逻辑组预算。每个编码文件和分包入口须能完整放入一个分包。',
    'IMAGE_OPTIMIZE_TOOL': '用构建台实际调用的 Python 安装 Pillow，或清空图片压缩参数。',
    'DESTINATION': '选择工程外新建、空白或由 GDMini 管理的交付目录。确认归属前不要清空已有文件。',
    'RESOURCE_SCOPE': '检查动态清单版本和路径。资源放 resources，文本、二进制数据和压缩包放 dataFiles，反射可以单独声明。重复项、通配符和脚本资源无效。',
    'RESOURCE_PATH': '使用工程内规范的 res:// 路径，去掉 ..、反斜线和子资源后缀。',
    'MISSING_RESOURCE': '检查文件是否存在、大小写、UID 和导入结果。不要把缺失文件加入清单。',
    'FILE_SCOPE': '动态读取的工程数据文件须逐个加入 dataFiles。检查隐藏目录、.gdignore 和链接，排除项无法通过清单恢复。',
    'FILE_PATH': '读取工程文件时请使用受支持的 res:// 数据路径。存档使用 user:// 下的规范相对名称，不能包含上级目录或空目录段。',
    'VARIANT_OBJECTS': '小游戏仅支持数据型 Variant。请省略最后的对象开关，或传入字面量 false。对象引用可改用数据字典和资源标识。',
    'EXACT_MATCH': '精确匹配参数需要布尔值。按键还会检查修饰键，手柄方向由轴值确定。',
    'INPUT_EVENT': '请输入键盘、鼠标按钮、手柄按钮或手柄轴绑定。',
    'FILE_MODE': 'res:// 仅支持读取。存档和 ZIP 请写入 user://。FileAccess 请使用明确的 READ、WRITE 或 WRITE_READ 模式，普通文件还支持 READ_WRITE。',
    'FILE_ENCODING': '将源文本转换为 UTF-8，二进制数据不能当文本读取。',
    'PROPERTY_SCOPE': '按已链接的 .gd 路径声明真实字段。检查字段名、类型和所属脚本，仅支持标量及无类型容器。',
    'METHOD_SCOPE': '仅添加已链接脚本的实例方法，核对签名。空数组会禁止动态调用并可能裁剪方法。',
    'CALLABLE_TARGET': '核对 Callable 接收者和方法。动态方法名需声明可调用实例方法。',
    'METADATA_SCOPE': '同时声明方法和字段，再启用 scriptMetadata。方法表和属性表仅支持直接遍历。',
    'CLASS_SCOPE': '直接遍历全局类列表。仅允许已注册、非工具、非抽象、可无参构造的 RefCounted 脚本。',
    'EXPORT_VARIANT': '检查导出变体 JSON 的工程内相对路径、字段和类型。只允许修改临时工程已有的脚本、场景和 Ogg 导入设置。',
    'VARIANT_MISMATCH': '变体修改与原文不再唯一匹配，请核对对应源文件和变体上下文后再构建。',
    'IMPORT_SETTINGS': '仅在可信插件导入时使用。检查已启用插件的命名空间，值限布尔或整数，不能覆盖已有工程设置。',
    'IMPORT_PLUGIN': '第三方编辑器插件可能执行代码。核实来源后再手动开启「信任项目编辑器插件」，或停用不需要的插件。',
    'PLUGIN_PATH': '请检查已启用插件的 addons 目录和 plugin.cfg 路径。',
    'SCENE_MISMATCH': '官方编辑器与 Recorder 的场景结果不同。检查配套版本、非确定性 @tool 代码及导入缓存，按详情定位首个差异。',
    'SCENE_READ': '场景读取没有返回结果。先用配套 Godot 打开主场景并修复加载错误。',
    'SCENE_FEATURE': '场景读取器无法导出此节点或资源。按位置检查类型和属性支持情况。',
    'FRONTEND': 'Godot 导入或脚本编译失败。先修复详情中的第一条解析、资源或插件错误，再重新扫描。',
    'AUDIO_OPTIMIZE_TOOL': '安装 FFmpeg 并让编辑器能从 PATH 找到它。MP3 需要 libmp3lame，也可关闭音频压缩。',
    'AUDIO_OPTIMIZE_OPTIONS': '检查 packages.media.audio 中的码率与采样率。WAV 转 MP3 需显式设置 wav_to_mp3_kbps。',
    'AUDIO_OPTIMIZE_CODEC': '检查 FFmpeg 解码器、libmp3lame 和输入音频格式，或暂时关闭音频压缩。',
    'AUDIO_OPTIMIZE_VERIFY': '转码结果未通过校验，请保留原始音频并检查采样率、声道和时长。',
    'AUDIO_OPTIMIZE_DATA': '源音频格式或数据异常，请检查文件头、采样率与声道。',
    'CONFIG': '按字段位置检查 JSON 类型和重复键。若文件已变更，请重新加载后再操作。',
    'SCAN_CONFLICT': '清单已变更或会丢失已有声明。请重新扫描并检查差异。',
    'SCAN_PATH': '选择工程内独立的白名单 JSON 文件，不能写入链接、插件或其他配置文件。',
    'SKILL_INSTALL': '安装目录已存在或不可写。请先比对已有 Skill，安装器不会覆盖它。',
    'DYNAMIC_CALL': '检查接收者类型和调用名。只有受支持的对象反射可声明，普通动态分派需要改为明确调用。',
    'SAVE_PATH': '存档路径需要有明确的 user:// 前缀和 .tres 或 .res 后缀。每个目录段或文件名最多替换一处，例如 "user://slot_%02d.tres" % slot。',
    'SAVE_TYPE': '将存档参数声明为具体的 Resource 脚本类型，同一路径始终使用同一脚本。',
    'SAVE_FIELD': '存档只支持无自定义访问器的数据字段和类型明确的 Resource 脚本字段。节点或其它对象引用请改为编号或数据。',
    'SAVE_FLAGS': '存档支持默认标志、FLAG_CHANGE_PATH 和 FLAG_OMIT_EDITOR_PROPERTIES，不支持压缩或捆绑外部资源。',
    'SAVE_UNBOUND': '同一工程中需要有对应路径的 ResourceSaver.save 调用，才能确定读档所用脚本。',
    'RECORDER_MODULE': '当前 Recorder 缺少项目所用的模块。请选择 4.8-p6-v6-web-projection 版本或使用含此版本的完整插件。',
    'RECORDER_WEBSOCKET': '当前 Recorder 未包含 WebSocketPeer。请选择 4.8-p6-v6-web-projection 版本或使用含此版本的完整插件。',
    'MISSING_RECORDER': '使用完整版，或选择与插件匹配的独立 Recorder 目录。',
    'MISSING_EDITOR': '用 --godot-exe 指定配套的官方 Godot 4.8 编辑器。',
}
EXAMPLES = {
    'RESOURCE_LITERAL': {'resources':['res://levels/level1.tscn']},
    'FILE_SCOPE': {'dataFiles':['res://data/items.json']},
    'METHOD_SCOPE': {'dynamicMethods':['increase']},
    'PROPERTY_SCOPE': {'dynamicProperties':{'res://counter.gd':['total']}},
    'METADATA_SCOPE': {'dynamicMethods':['increase'],'dynamicProperties':{'res://counter.gd':['total']},'scriptMetadata':True},
}
EXAMPLES['CLASS_SCOPE'] = dict(EXAMPLES['METADATA_SCOPE'],dynamicClasses=['res://token.gd'])


def explain(issue):
    code = issue.get('code','')
    feature = str(issue.get('feature',''))
    hint = HINTS.get(code)
    sample = EXAMPLES.get(code)
    if code == 'DYNAMIC_CALL' and feature in ('get','set','call','callv','call_deferred','has_method','get_property_list','get_method_list','has_signal'):
        scope = ('PROPERTY_SCOPE' if feature in ('get','set') else
                 'METADATA_SCOPE' if feature in ('get_property_list','get_method_list','has_signal') else 'METHOD_SCOPE')
        hint = '若接收者是脚本对象，'+HINTS[scope]
        sample = EXAMPLES[scope]
    if code == 'RESOURCE_LITERAL':
        if feature in ('load','ResourceLoader.load'):
            hint = '动态 load 路径无法确定。扫描并勾选可能加载的资源，或改用静态路径。'
        else:
            hint = '此加载操作要求静态路径，请改为常量或显式分支。添加白名单无法解除限制。'
            sample = None
    if code == 'FILE_SCOPE' and 'declare dynamic' not in issue.get('detail',''):
        sample = None
    if not hint:
        return issue
    advice = dict(hint=hint, automatic=False)
    if sample:
        example = dict(version=1, **sample)
        if code in ('METHOD_SCOPE','PROPERTY_SCOPE') and feature.isidentifier() and feature not in ('get','set','call','callv','has_method','call_deferred','Callable'):
            if code == 'METHOD_SCOPE':
                example['dynamicMethods'] = [feature]
            elif issue.get('where','').endswith('.gd'):
                example['dynamicProperties'] = {issue['where']:[feature]}
        advice.update(action='scan', file='gdmini.resources.json', example=example)
    elif code == 'AUDIO_OPTIMIZE_TOOL':
        advice.update(file='gdmini.json', example={'packages':{'media':{'audio':{'enabled':False}}}})
    return dict(issue,diagnosis=advice)
