@tool
extends Window

const Locator = preload("res://addons/gdmini/sdk_locator.gd")
const Platform = preload("res://addons/gdmini/platform.gd")
const CONFIG_PATH := "res://gdmini.json"

const TARGETS := [
    {"id": "douyin", "label": "抖音小游戏 (Douyin)"},
    {"id": "wechat", "label": "微信小游戏 (WeChat)"},
    {"id": "taptap", "label": "TapTap 小游戏 (TapTap)"},
    {"id": "browser", "label": "Web 浏览器 (H5)"},
    {"id": "module", "label": "纯 ESM 模块 (Module)"},
]
const RENDERERS := ["webgl2", "canvas2d"]
const PHYSICS := [
    {"id": "planck", "label": "Planck.js（默认纯 JS，轻量无 Wasm）"},
    {"id": "rapier", "label": "Rapier2D（Rust + Wasm，高密物理更强）"},
]
const ORIENTATIONS := ["auto", "landscape", "portrait", "landscapeLeft", "landscapeRight"]

# Top status & tabs
var status_panel := PanelContainer.new()
var status_label := Label.new()
var jump_log_btn := Button.new()
var tabs := TabContainer.new()

# Tab 1: Basic & Output
var target_opt := OptionButton.new()
var profile_opt := OptionButton.new()
var renderer_opt := OptionButton.new()
var physics_opt := OptionButton.new()
var compact_3d_opt := OptionButton.new()
var spatial_hint := Label.new()
var only_2d: Array[Control] = []
var output_dir_edit := LineEdit.new()
var output_zip_chk := CheckBox.new()
var sdk_info_label := Label.new()
var godot_info_label := Label.new()
var recorder_edit := LineEdit.new()
var recorder_status_label := Label.new()
var sdk_fallback_edit := LineEdit.new()
var sdk_fallback_row := HBoxContainer.new()

# Tab 2: Platform configs (per-target panels)
var platform_sections := {}
var plat_fields := {}
var module_label := Label.new()

# Tab 3: Subpackages & Media Optimization
var single_pkg_chk := CheckBox.new()
var strict_chk := CheckBox.new()
var strategy_opt := OptionButton.new()
var prefetch_opt := OptionButton.new()
var main_budget_edit := LineEdit.new()
var total_budget_edit := LineEdit.new()
var startup_budget_edit := LineEdit.new()
var package_hint := Label.new()
var package_controls := VBoxContainer.new()
var pkg_rows_box := VBoxContainer.new()
var pkg_rows: Array[Dictionary] = []
var media_edits := {}
var trusted_chk := CheckBox.new()
var touch_edit := LineEdit.new()
var resources_edit := LineEdit.new()
var import_edit := LineEdit.new()
var variant_edit := LineEdit.new()
var scan_btn := Button.new()
const DependencyDialog = preload("res://addons/gdmini/dependency_dialog.gd")
const SKILL_PATH := "skills/gdmini-adapt/SKILL.md"

# Tab 4: Preflight & Logs
var log_box := TextEdit.new()
var report_tree := Tree.new()

# Bottom bar
var save_btn := Button.new()
var reload_btn := Button.new()
var review_btn := Button.new()
var build_btn := Button.new()
var open_out_btn := Button.new()
var close_btn := Button.new()

var worker: Thread
var worker_mode := ""
var last_deploy_dir := ""
var last_errors: PackedStringArray = PackedStringArray()
var _ui_built := false
var _config_revision := ""
var _initial_form := {}

func _ready():
    if _ui_built:
        return
    _ui_built = true
    title = "GDMini · 小游戏构建台"
    unresizable = false
    transient = true
    min_size = Vector2i(740, 480)
    close_requested.connect(hide)
    _build_ui()
    _load_config()
    _refresh_toolchain_status()
    set_process(false)

func open_centered():
    _refresh_toolchain_status()
    var screen := DisplayServer.window_get_current_screen()
    var usable := DisplayServer.screen_get_usable_rect(screen)
    var w := clampi(int(usable.size.x * 0.72), 760, 1040)
    var h := clampi(int(usable.size.y * 0.78), 520, 740)
    size = Vector2i(w, h)
    position = usable.position + (usable.size - size) / 2
    popup()

func _build_ui():
    var root := MarginContainer.new()
    root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    root.add_theme_constant_override("margin_left", 12)
    root.add_theme_constant_override("margin_right", 12)
    root.add_theme_constant_override("margin_top", 10)
    root.add_theme_constant_override("margin_bottom", 10)
    add_child(root)

    var vbox := VBoxContainer.new()
    vbox.add_theme_constant_override("separation", 8)
    root.add_child(vbox)

    # Top status banner
    var banner_row := HBoxContainer.new()
    banner_row.add_theme_constant_override("separation", 8)
    status_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    status_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
    status_label.text = "就绪。配置文件将保存至 res://gdmini.json（编辑器与 CI 共用）。"
    banner_row.add_child(status_label)
    jump_log_btn.text = "查看错误详情"
    jump_log_btn.visible = false
    jump_log_btn.pressed.connect(func(): tabs.current_tab = 3)
    banner_row.add_child(jump_log_btn)
    var banner_margin := MarginContainer.new()
    banner_margin.add_theme_constant_override("margin_left", 10)
    banner_margin.add_theme_constant_override("margin_right", 10)
    banner_margin.add_theme_constant_override("margin_top", 6)
    banner_margin.add_theme_constant_override("margin_bottom", 6)
    banner_margin.add_child(banner_row)
    status_panel.add_child(banner_margin)
    _set_banner("info", status_label.text)
    vbox.add_child(status_panel)

    # Center TabContainer (expands & scrolls cleanly)
    tabs.size_flags_vertical = Control.SIZE_EXPAND_FILL
    tabs.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    vbox.add_child(tabs)

    tabs.add_child(_build_basic_tab())
    tabs.set_tab_title(0, "1. 基础与输出")
    tabs.add_child(_build_platform_tab())
    tabs.set_tab_title(1, "2. 平台配置")
    tabs.add_child(_build_packages_tab())
    tabs.set_tab_title(2, "3. 分包与资源压缩")
    tabs.add_child(_build_log_tab())
    tabs.set_tab_title(3, "4. 预检与日志")
    _sync_platform_visibility()

    # Fixed bottom action bar (never pushed off-screen)
    var sep := HSeparator.new()
    vbox.add_child(sep)
    var footer := HBoxContainer.new()
    footer.add_theme_constant_override("separation", 8)
    save_btn.text = "保存配置"
    save_btn.pressed.connect(func(): _save_config())
    reload_btn.text = "重新加载"
    reload_btn.tooltip_text = "从磁盘重新加载配置，放弃未保存的修改。"
    reload_btn.pressed.connect(_request_reload)
    review_btn.text = "预检体积与兼容性"
    review_btn.tooltip_text = "预检当前表单，不写入工程配置。"
    review_btn.pressed.connect(_run_review)
    build_btn.text = "一键构建小游戏"
    build_btn.pressed.connect(_run_build)
    open_out_btn.text = "打开输出目录"
    open_out_btn.pressed.connect(_open_output_dir)
    var spacer := Control.new()
    spacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    close_btn.text = "关闭"
    close_btn.pressed.connect(hide)
    for c in [save_btn, reload_btn, review_btn, build_btn, open_out_btn, spacer, close_btn]:
        footer.add_child(c)
    vbox.add_child(footer)

func _make_scroll_page() -> Array:
    var scroll := ScrollContainer.new()
    scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
    scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
    var margin := MarginContainer.new()
    margin.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    margin.add_theme_constant_override("margin_left", 10)
    margin.add_theme_constant_override("margin_right", 14)
    margin.add_theme_constant_override("margin_top", 10)
    margin.add_theme_constant_override("margin_bottom", 10)
    scroll.add_child(margin)
    var body := VBoxContainer.new()
    body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    body.add_theme_constant_override("separation", 10)
    margin.add_child(body)
    return [scroll, body]

func _section(parent: Control, title_text: String) -> VBoxContainer:
    var hdr := Label.new()
    hdr.text = title_text
    hdr.add_theme_font_size_override("font_size", 15)
    parent.add_child(hdr)
    var box := VBoxContainer.new()
    box.add_theme_constant_override("separation", 6)
    parent.add_child(box)
    parent.add_child(HSeparator.new())
    return box

func _form_row(parent: Control, label_text: String, field: Control, tip := "") -> HBoxContainer:
    var row := HBoxContainer.new()
    row.add_theme_constant_override("separation", 8)
    var lbl := Label.new()
    lbl.text = label_text
    lbl.custom_minimum_size.x = 175
    if not tip.is_empty():
        lbl.tooltip_text = tip
        field.tooltip_text = tip
    field.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    row.add_child(lbl)
    row.add_child(field)
    parent.add_child(row)
    return row

func _build_basic_tab() -> Control:
    var pair := _make_scroll_page()
    var body: VBoxContainer = pair[1]

    var sec1 := _section(body, "目标平台与引擎后端")
    for t in TARGETS:
        target_opt.add_item(t.label)
    target_opt.item_selected.connect(func(_idx): _sync_platform_visibility())
    _form_row(sec1, "目标平台", target_opt, "选择要导出的小游戏平台或 Web 目标。")

    profile_opt.add_item("2D 场景")
    profile_opt.add_item("3D 场景 · WebGL 2（webgl3d）")
    profile_opt.item_selected.connect(func(_idx): _sync_platform_visibility())
    _form_row(sec1, "工程类型", profile_opt, "含有 Node3D、Camera3D 或 3D 网格的工程请选择 3D。")

    for r in RENDERERS:
        renderer_opt.add_item(r)
    _form_row(sec1, "2D 渲染后端", renderer_opt, "webgl2 支持着色器和遮罩，canvas2d 兼容性最广。")

    for p in PHYSICS:
        physics_opt.add_item(p.label)
    only_2d.append(_form_row(sec1, "2D 物理后端", physics_opt, "Planck.js 零 Wasm 开销、包体最小。Rapier2D 在高密度多体碰撞中峰值更低。"))

    compact_3d_opt.add_item("自动")
    compact_3d_opt.add_item("开启 · 平台贴图压缩和字体子集")
    compact_3d_opt.add_item("关闭 · 保留原始素材")
    compact_3d_opt.item_selected.connect(func(_idx): _sync_platform_visibility())
    _form_row(sec1, "3D 资源压缩", compact_3d_opt, "仅修改导出产物。自动模式下小游戏开启，浏览器和 ESM 模块关闭。")
    spatial_hint.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
    sec1.add_child(spatial_hint)

    var sec2 := _section(body, "构建产物输出路径")
    var out_row := HBoxContainer.new()
    out_row.add_theme_constant_override("separation", 6)
    output_dir_edit.placeholder_text = "例如 ../build/douyin 或 D:/build/mygame-douyin（必须位于工程目录外）"
    output_dir_edit.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    out_row.add_child(output_dir_edit)
    var pick_out := Button.new()
    pick_out.text = "浏览目录..."
    pick_out.pressed.connect(func(): _pick_filesystem(output_dir_edit, true))
    out_row.add_child(pick_out)
    _form_row(sec2, "输出目录", out_row, "直接生成可供抖音/微信/TapTap 开发者工具打开的项目目录，每次构建原子更新。")
    output_zip_chk.text = "同时生成 .zip 压缩包（与输出目录同级，便于归档与 CI 分发）"
    output_zip_chk.button_pressed = true
    sec2.add_child(output_zip_chk)

    var sec3 := _section(body, "工具链与本地路径（无需配置环境变量）")
    _form_row(sec3, "GDMini SDK 状态", sdk_info_label)
    _form_row(sec3, "Godot 4.8 编辑器", godot_info_label, "自动复用当前运行的官方 Godot 4.8，无需额外安装第二份编辑器。")

    var rec_row := HBoxContainer.new()
    rec_row.add_theme_constant_override("separation", 6)
    recorder_edit.placeholder_text = "留空自动检测插件 addons/gdmini/sdk/bin/；也可手动选择共享 Recorder 目录"
    recorder_edit.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    recorder_edit.text_submitted.connect(func(v): Locator.save_recorder(v); _refresh_toolchain_status())
    rec_row.add_child(recorder_edit)
    var pick_rec := Button.new()
    pick_rec.text = "选择目录..."
    pick_rec.pressed.connect(func(): _pick_filesystem(recorder_edit, true, func(p): Locator.save_recorder(p); _refresh_toolchain_status()))
    rec_row.add_child(pick_rec)
    var apply_rec := Button.new()
    apply_rec.text = "保存路径"
    apply_rec.pressed.connect(func(): Locator.save_recorder(recorder_edit.text); _refresh_toolchain_status())
    rec_row.add_child(apply_rec)
    _form_row(sec3, "GDScript Recorder 目录", rec_row, "魔改版无头 Godot 4.8 字节码记录器。保存后写入编辑器全局设置，所有工程共用。")
    _form_row(sec3, "Recorder 检测结果", recorder_status_label)

    # Optional SDK fallback row (shown if addons/gdmini/sdk is not embedded yet)
    sdk_fallback_row.add_theme_constant_override("separation", 6)
    sdk_fallback_edit.placeholder_text = "仅在开发源码模式未内嵌 sdk/ 时填写 GDMini 仓库根目录"
    sdk_fallback_edit.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    sdk_fallback_row.add_child(sdk_fallback_edit)
    var pick_sdk := Button.new()
    pick_sdk.text = "选择 SDK..."
    pick_sdk.pressed.connect(func(): _pick_filesystem(sdk_fallback_edit, true, func(p): Locator.save_sdk(p); _refresh_toolchain_status()))
    sdk_fallback_row.add_child(pick_sdk)
    var apply_sdk := Button.new()
    apply_sdk.text = "保存"
    apply_sdk.pressed.connect(func(): Locator.save_sdk(sdk_fallback_edit.text); _refresh_toolchain_status())
    sdk_fallback_row.add_child(apply_sdk)
    _form_row(sec3, "外部 SDK 根目录（可选）", sdk_fallback_row)

    return pair[0]

func _build_platform_tab() -> Control:
    var pair := _make_scroll_page()
    var body: VBoxContainer = pair[1]

    var note := Label.new()
    note.text = "下列参数会自动写入目标平台的 game.json、project.config.json 或 index.html（根据「基础与输出」中选定的平台自动切换显示）。"
    note.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
    body.add_child(note)

    # Douyin section
    var dy := VBoxContainer.new()
    dy.add_theme_constant_override("separation", 6)
    body.add_child(dy)
    platform_sections["douyin"] = dy
    var dy_box := _section(dy, "抖音小游戏配置（game.json / project.config.json）")
    plat_fields["douyin"] = _build_mini_fields(dy_box, "douyin", "ttxxxxxxxxxxxxxxxx", "留空使用 Godot 项目名称")

    # WeChat section
    var wx := VBoxContainer.new()
    wx.add_theme_constant_override("separation", 6)
    body.add_child(wx)
    platform_sections["wechat"] = wx
    var wx_box := _section(wx, "微信小游戏配置（game.json / project.config.json）")
    plat_fields["wechat"] = _build_mini_fields(wx_box, "wechat", "wxxxxxxxxxxxxxxxxx（测试可填 touristappid）", "留空使用 Godot 项目名称")

    # TapTap section
    var tap := VBoxContainer.new()
    tap.add_theme_constant_override("separation", 6)
    body.add_child(tap)
    platform_sections["taptap"] = tap
    var tap_box := _section(tap, "TapTap 小游戏配置（game.json / project.config.json）")
    plat_fields["taptap"] = _build_mini_fields(tap_box, "taptap", "TapTap 小游戏 AppID（可选）", "留空使用 Godot 项目名称")

    # Browser section
    var br := VBoxContainer.new()
    br.add_theme_constant_override("separation", 6)
    body.add_child(br)
    platform_sections["browser"] = br
    var br_box := _section(br, "Web 浏览器配置（index.html）")
    var br_title := LineEdit.new()
    var br_bg := LineEdit.new()
    br_bg.placeholder_text = "#101820"
    _form_row(br_box, "网页标题 (<title>)", br_title)
    _form_row(br_box, "页面背景色 (Hex)", br_bg)
    plat_fields["browser"] = {"title": br_title, "backgroundColor": br_bg}

    # Module section
    var mod_sec := VBoxContainer.new()
    module_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
    mod_sec.add_child(module_label)
    body.add_child(mod_sec)
    platform_sections["module"] = mod_sec

    return pair[0]

func _build_mini_fields(box: VBoxContainer, kind: String, appid_hint: String, name_hint: String) -> Dictionary:
    var f := {}
    var appid := LineEdit.new()
    appid.placeholder_text = appid_hint
    _form_row(box, "小游戏 AppID", appid)
    f["appid"] = appid

    if kind == "taptap":
        var cid := LineEdit.new()
        cid.placeholder_text = "TapTap 开发者中心获取的 Client ID"
        _form_row(box, "TapSDK Client ID", cid)
        f["client_id"] = cid

    var pname := LineEdit.new()
    pname.placeholder_text = name_hint
    _form_row(box, "项目名称 (projectname)", pname)
    f["projectname"] = pname

    if kind == "wechat":
        var libv := LineEdit.new()
        libv.placeholder_text = "latest 或指定版本号如 3.4.0"
        libv.text = "latest"
        _form_row(box, "基础库版本 (libVersion)", libv)
        f["libVersion"] = libv

    var orient := OptionButton.new()
    for o in ORIENTATIONS:
        if kind != "wechat" and o in ["landscapeLeft", "landscapeRight"]:
            continue
        orient.add_item("自动（按视口宽高）" if o == "auto" else o)
    _form_row(box, "屏幕方向 (deviceOrientation)", orient)
    f["deviceOrientation"] = orient

    var flags_row := HBoxContainer.new()
    flags_row.add_theme_constant_override("separation", 14)
    var status_bar := CheckBox.new()
    status_bar.text = "显示状态栏 (showStatusBar)"
    flags_row.add_child(status_bar)
    f["showStatusBar"] = status_bar
    if kind == "taptap":
        var ios_hp := CheckBox.new()
        ios_hp.text = "iOS 高性能模式 (iOSHighPerformance)"
        ios_hp.button_pressed = true
        flags_row.add_child(ios_hp)
        f["iOSHighPerformance"] = ios_hp
    _form_row(box, "运行时开关", flags_row)

    if kind == "wechat":
        var odc := LineEdit.new()
        odc.placeholder_text = "可选，如 src/myOpenDataContext"
        _form_row(box, "开放数据域 (openDataContext)", odc)
        f["openDataContext"] = odc

    # Network timeouts
    var nt_row := HBoxContainer.new()
    nt_row.add_theme_constant_override("separation", 6)
    var nt := {}
    for k in ["request", "connectSocket", "uploadFile", "downloadFile"]:
        var e := LineEdit.new()
        e.placeholder_text = k
        e.text = "10000"
        e.size_flags_horizontal = Control.SIZE_EXPAND_FILL
        e.tooltip_text = k + " 超时时间（毫秒）"
        nt_row.add_child(e)
        nt[k] = e
    _form_row(box, "网络超时 (ms)", nt_row, "依次为 request / connectSocket / uploadFile / downloadFile，单位毫秒。")
    f["networkTimeout"] = nt

    # DevTools compile settings
    var set_row := GridContainer.new()
    set_row.columns = 3
    set_row.add_theme_constant_override("h_separation", 12)
    var st := {}
    var keys := ["urlCheck", "es6", "minified"]
    if kind == "douyin":
        keys = ["urlCheck", "es6", "postcss", "minified"]
    elif kind == "wechat":
        keys = ["urlCheck", "es6", "enhance", "postcss", "minified", "bigPackageSizeSupport"]
    for sk in keys:
        var cb := CheckBox.new()
        cb.text = sk
        cb.button_pressed = sk in ["urlCheck", "es6", "enhance", "postcss", "minified"]
        set_row.add_child(cb)
        st[sk] = cb
    _form_row(box, "开发者工具编译设置", set_row)
    f["setting"] = st

    if kind in ["douyin", "wechat"]:
        var nav := LineEdit.new()
        nav.placeholder_text = "多个 AppID 用英文逗号分隔（可选）"
        _form_row(box, "跳转小游戏 AppID 列表", nav)
        f["navigateToMiniGameAppIdList"] = nav

    return f

func _build_packages_tab() -> Control:
    var pair := _make_scroll_page()
    var body: VBoxContainer = pair[1]

    var sec1 := _section(body, "分包策略与体积预算（字节）")
    var mode_row := HBoxContainer.new()
    mode_row.add_theme_constant_override("separation", 16)
    single_pkg_chk.text = "单包模式（忽略分包规则与预算）"
    single_pkg_chk.toggled.connect(func(_pressed): _sync_platform_visibility())
    strict_chk.text = "同步依赖冲突时停止 (strict)"
    strict_chk.button_pressed = true
    mode_row.add_child(single_pkg_chk)
    mode_row.add_child(strict_chk)
    sec1.add_child(mode_row)
    package_hint.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
    sec1.add_child(package_hint)
    sec1.add_child(package_controls)
    package_controls.add_theme_constant_override("separation", 6)
    strategy_opt.add_item("沿用默认策略")
    strategy_opt.add_item("按依赖自动分包")
    strategy_opt.add_item("全部资源在启动时加载")
    strategy_opt.item_selected.connect(func(_idx): _sync_packages())
    _form_row(package_controls, "分包策略", strategy_opt)
    prefetch_opt.add_item("按需加载")
    prefetch_opt.add_item("首屏后预取")
    _form_row(package_controls, "自动分包加载时机", prefetch_opt, "只影响自动识别的分包。手动填写的入口沿用各自的加载时机。")

    var budget_row := HBoxContainer.new()
    budget_row.add_theme_constant_override("separation", 8)
    for item in [
        [main_budget_edit, "主包预算 B（如 3900000）"],
        [total_budget_edit, "总预算 B（如 19900000）"],
        [startup_budget_edit, "分包上限 B（如 3800000）"],
    ]:
        var e: LineEdit = item[0]
        e.placeholder_text = item[1]
        e.size_flags_horizontal = Control.SIZE_EXPAND_FILL
        budget_row.add_child(e)
    _form_row(package_controls, "体积预算", budget_row, "主包和总预算留空表示不额外设限。自动模式下，分包上限同时约束启动包和按需包。")

    var add_row := HBoxContainer.new()
    var add_btn := Button.new()
    add_btn.text = "+ 添加分包入口"
    add_btn.pressed.connect(func(): _add_pkg_row())
    add_row.add_child(add_btn)
    var pkg_hint := Label.new()
    pkg_hint.text = "可选。主场景和同步依赖保留在 main，按需加载的场景或目录可指定其他包名。"
    pkg_hint.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
    pkg_hint.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    add_row.add_child(pkg_hint)
    package_controls.add_child(add_row)
    pkg_rows_box.add_theme_constant_override("separation", 4)
    package_controls.add_child(pkg_rows_box)

    var media_box := VBoxContainer.new()
    body.add_child(media_box)
    only_2d.append(media_box)
    var sec2 := _section(media_box, "图片与音频交付压缩（仅修改导出产物，不动原工程素材）")
    var img_row := HBoxContainer.new()
    img_row.add_theme_constant_override("separation", 8)
    for item in [
        ["webp_quality", "WebP 质量 (50-100)", "保留尺寸和透明度，需要 Pillow 与宿主支持 WebP。与 JPEG、PNG 色深互斥。"],
        ["jpeg_quality", "JPEG 质量 (50-100)", "将不透明大图转为 JPEG 4:4:4，留空关闭（需 Python Pillow）。"],
        ["rgb_bits", "PNG 色深 (4-8)", "降低透明 PNG RGB 位深（Alpha 保持无损），留空关闭。"],
        ["min_bytes", "图片阈值 B (默认 65536)", "小于该字节数的贴图跳过压缩。"],
    ]:
        var e := LineEdit.new()
        e.placeholder_text = item[1]
        e.tooltip_text = item[2]
        e.size_flags_horizontal = Control.SIZE_EXPAND_FILL
        img_row.add_child(e)
        media_edits[item[0]] = e
    _form_row(sec2, "图片压缩参数", img_row)

    var aud_row := HBoxContainer.new()
    aud_row.add_theme_constant_override("separation", 8)
    for item in [
        ["mp3_kbps", "MP3 码率 kbps (32-320)", "标准码率如 64 / 96 / 128，需本机安装 FFmpeg（含 libmp3lame），留空关闭。"],
        ["wav_rate", "WAV 采样率 Hz (8000-48000)", "降低 WAV 采样率如 22050，留空关闭。"],
    ]:
        var e := LineEdit.new()
        e.placeholder_text = item[1]
        e.tooltip_text = item[2]
        e.size_flags_horizontal = Control.SIZE_EXPAND_FILL
        aud_row.add_child(e)
        media_edits[item[0]] = e
    _form_row(sec2, "音频压缩参数", aud_row)

    var sec3 := _section(body, "高级工程选项")
    trusted_chk.text = "信任项目编辑器插件 (--trusted-plugins，仅对可信工程开启)"
    sec3.add_child(trusted_chk)
    for item in [
        ["触控布局 JSON", touch_edit, "可选：虚拟摇杆/触控按键配置文件"],
        ["动态资源白名单 JSON", resources_edit, "可选：如 res://gdmini.resources.json"],
        ["导出变体 JSON", variant_edit, "可选，限工程内。只对导出副本应用文本修改和交付设置。"],
        ["导入覆盖设置 JSON", import_edit, "可选：如 res://gdmini.import.json"],
    ]:
        var r := HBoxContainer.new()
        r.add_theme_constant_override("separation", 6)
        var ed: LineEdit = item[1]
        ed.placeholder_text = item[2]
        ed.size_flags_horizontal = Control.SIZE_EXPAND_FILL
        r.add_child(ed)
        var b := Button.new()
        b.text = "浏览..."
        b.pressed.connect(func(): _pick_filesystem(ed, false))
        r.add_child(b)
        var row := _form_row(sec3, item[0], r)
        if ed != import_edit:
            only_2d.append(row)

    scan_btn.pressed.connect(_start_job.bind("scan"))
    _form_row(sec3, "依赖分析", scan_btn)
    var actions := HBoxContainer.new()
    for item in [["安装 Skill 到当前工程", _install_skill], ["复制适配提示词", _copy_prompt], ["打开适配文档", _open_docs]]:
        var button := Button.new()
        button.text = item[0]
        button.pressed.connect(item[1])
        actions.add_child(button)
    only_2d.append(_form_row(sec3, "AI 适配", actions))

    return pair[0]

func _copy_prompt():
    DisplayServer.clipboard_set("请阅读 addons/gdmini/sdk/" + SKILL_PATH + "，按该 Skill 为当前工程适配 GDMini 小游戏导出。先读取现有配置并预检，扫描动态依赖，按需增量合并。不要修改插件、擅自开启信任或放宽校验。验证后报告改动、包体、测试及剩余风险。")
    _set_banner("ok", "已复制适配提示词。")

func _open_docs():
    var doc := Locator.resolve_sdk_root().path_join(SKILL_PATH)
    if not FileAccess.file_exists(doc) or OS.shell_open(doc) != OK:
        _set_banner("error", "无法打开文档，请检查 SDK 或 Markdown 文件关联。")

func _install_skill():
    var cli := Locator.cli_path()
    if cli.is_empty():
        _set_banner("error", "未找到 SDK。")
        return
    var info := _exec_cli(PackedStringArray(["-X","utf8",cli,ProjectSettings.globalize_path("res://"),"--install-skill"]), "")
    if info.status == "installed":
        _set_banner("ok", "已安装到 " + str(info.path))
    else:
        _set_banner("error", Locator.explain_issue(info.issues[0]))

func _build_log_tab() -> Control:
    var box := VBoxContainer.new()
    box.add_theme_constant_override("separation", 6)
    var margin := MarginContainer.new()
    margin.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    margin.size_flags_vertical = Control.SIZE_EXPAND_FILL
    margin.add_theme_constant_override("margin_left", 10)
    margin.add_theme_constant_override("margin_right", 10)
    margin.add_theme_constant_override("margin_top", 8)
    margin.add_theme_constant_override("margin_bottom", 8)
    margin.add_child(box)

    var bar := HBoxContainer.new()
    bar.add_theme_constant_override("separation", 8)
    var lbl := Label.new()
    lbl.text = "构建与错误诊断（可选中复制）"
    lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    bar.add_child(lbl)
    var copy_btn := Button.new()
    copy_btn.text = "复制完整日志"
    copy_btn.pressed.connect(func(): DisplayServer.clipboard_set(log_box.text); _set_banner("info", "已将完整诊断日志复制到剪贴板。"))
    bar.add_child(copy_btn)
    var clear_btn := Button.new()
    clear_btn.text = "清空"
    clear_btn.pressed.connect(func(): log_box.text = ""; report_tree.clear())
    bar.add_child(clear_btn)
    box.add_child(bar)

    log_box.editable = false
    log_box.wrap_mode = TextEdit.LINE_WRAPPING_BOUNDARY
    log_box.custom_minimum_size.y = 140
    log_box.size_flags_vertical = Control.SIZE_EXPAND_FILL
    log_box.size_flags_stretch_ratio = 1.0
    box.add_child(log_box)

    var tree_lbl := Label.new()
    tree_lbl.text = "依赖、分包与体积报告"
    box.add_child(tree_lbl)

    report_tree.columns = 4
    report_tree.column_titles_visible = true
    report_tree.hide_root = true
    report_tree.custom_minimum_size.y = 160
    report_tree.size_flags_vertical = Control.SIZE_EXPAND_FILL
    report_tree.size_flags_stretch_ratio = 1.3
    for i in range(4):
        report_tree.set_column_title(i, ["包名 / 资源 / 预算", "文件大小", "显存估算", "说明 / 归属链"][i])
        report_tree.set_column_expand_ratio(i, [4, 2, 2, 5][i])
    box.add_child(report_tree)

    return margin

func _add_pkg_row(group: Dictionary = {}, root_path := ""):
    var panel := PanelContainer.new()
    var line := HBoxContainer.new()
    line.add_theme_constant_override("separation", 6)
    panel.add_child(line)
    var key := LineEdit.new()
    key.text = str(group.get("name", "pack" + str(pkg_rows.size() + 1)))
    key.placeholder_text = "包名"
    key.custom_minimum_size.x = 95
    var entry := LineEdit.new()
    entry.text = root_path
    entry.placeholder_text = "res://levels/ 或 res://levels/stage2.tscn"
    entry.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    var b_scene := Button.new()
    b_scene.text = "场景"
    b_scene.pressed.connect(func(): _pick_res(entry, false))
    var b_dir := Button.new()
    b_dir.text = "目录"
    b_dir.pressed.connect(func(): _pick_res(entry, true))
    var policy := OptionButton.new()
    policy.add_item("按需")
    policy.add_item("首屏后预取")
    policy.select(1 if str(group.get("prefetch", "")) == "first_present" else 0)
    var budget := LineEdit.new()
    budget.placeholder_text = "单包预算 B"
    budget.custom_minimum_size.x = 95
    if group.has("budget"):
        budget.text = str(int(group.budget))
    var b_del := Button.new()
    b_del.text = "删除"
    b_del.pressed.connect(func(): _remove_pkg_row(panel))
    for c in [key, entry, b_scene, b_dir, policy, budget, b_del]:
        line.add_child(c)
    pkg_rows_box.add_child(panel)
    pkg_rows.append({"panel": panel, "key": key, "entry": entry, "policy": policy, "budget": budget})
    _sync_packages()

func _remove_pkg_row(panel: PanelContainer):
    for i in range(pkg_rows.size()):
        if pkg_rows[i].panel == panel:
            pkg_rows.remove_at(i)
            pkg_rows_box.remove_child(panel)
            panel.queue_free()
            _sync_packages()
            return

func _highlight_row(row: Dictionary, is_error: bool):
    var panel: PanelContainer = row.panel
    if is_error:
        var sb := StyleBoxFlat.new()
        sb.bg_color = Color(0.55, 0.14, 0.14, 0.35)
        sb.border_color = Color(0.95, 0.35, 0.35, 0.9)
        sb.set_border_width_all(1)
        sb.set_corner_radius_all(4)
        panel.add_theme_stylebox_override("panel", sb)
    else:
        panel.remove_theme_stylebox_override("panel")

func _set_banner(level: String, text: String, show_jump := false):
    status_label.text = text
    jump_log_btn.visible = show_jump
    var sb := StyleBoxFlat.new()
    sb.set_corner_radius_all(4)
    sb.border_width_left = 4
    match level:
        "error":
            sb.bg_color = Color(0.42, 0.11, 0.11, 0.65)
            sb.border_color = Color(0.95, 0.32, 0.32, 1.0)
        "ok":
            sb.bg_color = Color(0.10, 0.35, 0.18, 0.65)
            sb.border_color = Color(0.28, 0.82, 0.45, 1.0)
        "busy":
            sb.bg_color = Color(0.36, 0.28, 0.08, 0.65)
            sb.border_color = Color(0.95, 0.75, 0.22, 1.0)
        _:
            sb.bg_color = Color(0.16, 0.20, 0.26, 0.65)
            sb.border_color = Color(0.38, 0.62, 0.95, 1.0)
    status_panel.add_theme_stylebox_override("panel", sb)

func _current_target() -> String:
    return TARGETS[target_opt.selected].id

func _is_spatial() -> bool:
    return profile_opt.selected == 1

func _spatial_conflicts() -> PackedStringArray:
    # Switching profiles must never silently erase existing 2D project settings.
    var fields := PackedStringArray()
    if PHYSICS[physics_opt.selected].id == "rapier":
        fields.append("Rapier2D（改回默认 Planck）")
    if not touch_edit.text.strip_edges().is_empty():
        fields.append("触控布局")
    if not resources_edit.text.strip_edges().is_empty():
        fields.append("动态资源白名单")
    if not variant_edit.text.strip_edges().is_empty():
        fields.append("2D 导出变体")
    if not single_pkg_chk.button_pressed:
        for edit in media_edits.values():
            if not edit.text.strip_edges().is_empty():
                fields.append("2D 图片或音频压缩参数")
                break
    var errors := PackedStringArray()
    if not fields.is_empty():
        errors.append("3D 不支持以下设置，请切回 2D 调整后再导出：" + "、".join(fields) + "。")
    if FileAccess.file_exists("res://gdmini.resources.json"):
        errors.append("3D 不支持工程根目录的 gdmini.resources.json，导出前请将该 2D 清单移出工程。")
    return errors

func _sync_packages():
    var single := single_pkg_chk.button_pressed
    package_controls.visible = not single
    strict_chk.visible = not single
    prefetch_opt.get_parent().visible = strategy_opt.selected == 1
    if single:
        package_hint.text = "单包模式忽略分包和预算设置，关闭后可继续编辑。"
        return
    var automatic := strategy_opt.selected == 1 or (strategy_opt.selected == 0 and _is_spatial() and pkg_rows.is_empty())
    if automatic:
        package_hint.text = "启动时加载同步依赖。仅由异步请求引用的资源可自动分包。"
    elif strategy_opt.selected == 2:
        package_hint.text = "启动时挂载全部分包。只有 main 可以指定入口。"
    elif not pkg_rows.is_empty():
        package_hint.text = "按下方入口和依赖关系分包，未指定的资源保留在启动阶段。"
    else:
        package_hint.text = "沿用 2D 工程的分包设置。选择「按依赖自动分包」可自动识别异步资源。"
    if _current_target() in ["browser", "module"]:
        package_hint.text += " 浏览器和模块默认不拆分启动资源。"
    elif _is_spatial() or strategy_opt.selected != 0:
        package_hint.text += " 分包上限留空时默认每包 3,800,000 字节。"

func _sync_platform_visibility():
    var cur := _current_target()
    var spatial := _is_spatial()
    var mini := cur not in ["browser", "module"]
    for k in platform_sections:
        platform_sections[k].visible = (k == cur)
    for control in only_2d:
        control.visible = not spatial
    renderer_opt.disabled = spatial or cur == "module"
    renderer_opt.get_parent().visible = not renderer_opt.disabled
    scan_btn.text = "查看依赖报告" if spatial else "扫描并预览动态清单…"
    scan_btn.tooltip_text = "仅对可信工程执行。使用当前表单扫描依赖，不写入工程。" if spatial else "仅对可信工程执行。使用当前表单扫描并预览，确认后预检，通过才写入清单。"
    plat_fields.browser.title.placeholder_text = "留空使用工程名称" if spatial else "留空默认显示 GDMini 2D"
    module_label.text = "输出 game.mjs 和资源文件，供外部宿主集成。模块不包含渲染器。"
    if spatial:
        module_label.text += " 3D 模块导出 createGame、SpatialGame 和场景数据。"
    compact_3d_opt.get_parent().visible = spatial
    compact_3d_opt.set_item_text(0, "自动 · 当前目标" + ("开启" if mini else "关闭"))
    spatial_hint.visible = spatial
    spatial_hint.text = "3D 模块由外部宿主负责渲染。" if cur == "module" else "3D 运行时需要宿主支持 WebGL 2。"
    if compact_3d_opt.selected == 1 or (compact_3d_opt.selected == 0 and mini):
        spatial_hint.text += " 压缩保留贴图原尺寸，按工程文本裁剪字体。请检查动态文字。构建环境需安装 Pillow，未内置 fontTools 的插件还需安装 fonttools。"
    _sync_packages()
    if spatial:
        var conflicts := _spatial_conflicts()
        if not conflicts.is_empty():
            spatial_hint.text += "\n" + "\n".join(conflicts)

func _refresh_toolchain_status():
    var root := Locator.resolve_sdk_root()
    if root.is_empty():
        sdk_info_label.text = "❌ 未找到 SDK（请确认 addons/gdmini/sdk 完整，或在下方指定外部 SDK 根目录）"
        sdk_info_label.modulate = Color(1.0, 0.45, 0.45)
        sdk_fallback_row.get_parent().visible = true
    else:
        sdk_info_label.text = "✓ " + root
        sdk_info_label.modulate = Color(0.55, 0.95, 0.65)
        sdk_fallback_row.get_parent().visible = not root.ends_with("addons/gdmini/sdk")
    sdk_fallback_edit.text = Locator.get_saved_sdk()

    var ver := Locator.check_editor_version()
    godot_info_label.text = ("✓ " if ver.get("ok", false) else "⚠ ") + str(ver.get("message", "")) + "  (" + Locator.godot_exe() + ")"
    godot_info_label.modulate = Color(0.55, 0.95, 0.65) if ver.get("ok", false) else Color(1.0, 0.80, 0.35)

    recorder_edit.text = Locator.get_saved_recorder()
    var rec := Locator.resolve_recorder()
    if str(rec.get("path", "")).is_empty():
        recorder_status_label.text = "❌ 未检测到 Recorder。请下载后放入 addons/gdmini/sdk/bin/ 或在上方选择目录。"
        recorder_status_label.modulate = Color(1.0, 0.45, 0.45)
    else:
        recorder_status_label.text = "✓ 已就绪 [%s]：%s" % [rec.source, rec.path]
        recorder_status_label.modulate = Color(0.55, 0.95, 0.65)

func _pick_filesystem(target_edit: LineEdit, directory: bool, after_cb: Callable = Callable()):
    var dlg := FileDialog.new()
    dlg.access = FileDialog.ACCESS_FILESYSTEM
    dlg.file_mode = FileDialog.FILE_MODE_OPEN_DIR if directory else FileDialog.FILE_MODE_OPEN_FILE
    if not directory:
        dlg.add_filter("*.json", "JSON 配置文件")
    if directory:
        dlg.dir_selected.connect(func(p): target_edit.text = p; if after_cb.is_valid(): after_cb.call(p))
    else:
        dlg.file_selected.connect(func(p): target_edit.text = p; if after_cb.is_valid(): after_cb.call(p))
    dlg.visibility_changed.connect(func(): if not dlg.visible: dlg.queue_free())
    add_child(dlg)
    dlg.popup_centered_ratio(0.75)

func _pick_res(target_edit: LineEdit, directory: bool):
    var dlg := FileDialog.new()
    dlg.access = FileDialog.ACCESS_RESOURCES
    dlg.file_mode = FileDialog.FILE_MODE_OPEN_DIR if directory else FileDialog.FILE_MODE_OPEN_FILE
    if directory:
        dlg.dir_selected.connect(func(p): target_edit.text = p.trim_suffix("/") + "/")
    else:
        dlg.add_filter("*.tscn, *.scn", "Godot 场景")
        dlg.file_selected.connect(func(p): target_edit.text = p)
    dlg.visibility_changed.connect(func(): if not dlg.visible: dlg.queue_free())
    add_child(dlg)
    dlg.popup_centered_ratio(0.75)

func _config_error(message: String):
    _set_banner("error", message, true)
    log_box.text = message

func _request_reload():
    if _config_revision.is_empty() or _collect_config() == _initial_form:
        _load_config()
        return
    var dialog := ConfirmationDialog.new()
    dialog.title = "重新加载配置"
    dialog.dialog_text = "重新加载会丢弃表单中尚未保存的修改。"
    dialog.ok_button_text = "放弃修改并加载"
    dialog.confirmed.connect(_load_config)
    dialog.visibility_changed.connect(func(): if not dialog.visible: dialog.queue_free())
    add_child(dialog)
    dialog.popup_centered()

func _config_request(mode: String, draft := "") -> Dictionary:
    var sdk := Locator.resolve_sdk_root()
    var helper := sdk.path_join("build/workbench_config.py")
    if sdk.is_empty() or not FileAccess.file_exists(helper):
        _config_error("未找到配置工具。请确认 GDMini SDK 路径后重新加载。")
        return {}
    var args := PackedStringArray(["-X", "utf8", helper, ProjectSettings.globalize_path(CONFIG_PATH), mode])
    if not draft.is_empty():
        args.append(draft)
    var output: Array = []
    var rc := OS.execute("python", args, output, true)
    var text := "\n".join(output).strip_edges()
    var json := JSON.new()
    if json.parse(text) == OK and json.data is Dictionary:
        if rc == 0 and json.data.has("revision"):
            return json.data
        text = str(json.data.get("error", text))
    _config_error("配置操作失败，请检查后重新加载。\n" + (text if not text.is_empty() else "请确认 Python 已安装并可执行。"))
    return {}

func _load_config():
    if worker != null:
        return
    _config_revision = ""
    _set_busy(false)
    var response := _config_request("load")
    if response.is_empty():
        return
    var data: Dictionary = response.config
    for r in pkg_rows.duplicate():
        _remove_pkg_row(r.panel)
    for edit in media_edits.values():
        edit.clear()
    var default_name := str(ProjectSettings.get_setting("application/config/name", "mygame")).strip_edges()
    if default_name.is_empty():
        default_name = "mygame"
    output_dir_edit.text = "../gdmini-build/" + default_name.to_lower().replace(" ", "-")
    output_zip_chk.button_pressed = true
    target_opt.select(0)
    profile_opt.select(0)
    renderer_opt.select(0)
    physics_opt.select(0)
    compact_3d_opt.select(0)

    var t_id := str(data.get("target", "douyin"))
    for i in range(TARGETS.size()):
        if TARGETS[i].id == t_id:
            target_opt.select(i)
    var renderer := str(data.get("renderer", "webgl2"))
    var r_idx := RENDERERS.find(renderer)
    if renderer == Platform.SPATIAL_RENDERER:
        profile_opt.select(1)
    if r_idx >= 0:
        renderer_opt.select(r_idx)
    var p_id := str(data.get("physics", "planck"))
    for i in range(PHYSICS.size()):
        if PHYSICS[i].id == p_id:
            physics_opt.select(i)

    var out_cfg = data.get("output", {})
    if out_cfg is Dictionary:
        if not str(out_cfg.get("dir", "")).is_empty():
            output_dir_edit.text = str(out_cfg.dir)
        output_zip_chk.button_pressed = out_cfg.get("zip", true)

    var opts = data.get("options", {})
    if opts is Dictionary:
        if opts.has("compact_3d"):
            compact_3d_opt.select(1 if opts.compact_3d else 2)
        single_pkg_chk.button_pressed = opts.get("single_package", false)
        trusted_chk.button_pressed = opts.get("trusted_plugins", false)
        touch_edit.text = str(opts.get("touch_layout", ""))
        resources_edit.text = str(opts.get("resources", ""))
        import_edit.text = str(opts.get("import_settings", ""))
        variant_edit.text = str(opts.get("variant", ""))

    var plats = data.get("platforms", {})
    if plats is Dictionary:
        for pk in ["douyin", "wechat", "taptap"]:
            var pc = plats.get(pk, {})
            if pc is Dictionary:
                _apply_mini_fields(plat_fields[pk], pk, pc)
        var bc = plats.get("browser", {})
        if bc is Dictionary:
            plat_fields["browser"].title.text = str(bc.get("title", ""))
            plat_fields["browser"].backgroundColor.text = str(bc.get("backgroundColor", "#101820"))

    var pkg = data.get("packages", {})
    if pkg is Dictionary:
        strict_chk.button_pressed = pkg.get("strict", true)
        strategy_opt.select(["", "auto", "startup"].find(pkg.get("strategy", "")))
        prefetch_opt.select(1 if pkg.get("prefetch") == "first_present" else 0)
        for pair_item in [["main_budget", main_budget_edit], ["total_budget", total_budget_edit], ["startup_pack_bytes", startup_budget_edit]]:
            pair_item[1].text = str(int(pkg[pair_item[0]])) if pkg.has(pair_item[0]) else ""
        var media = pkg.get("media", {})
        if media is Dictionary:
            for grp_name in ["images", "audio"]:
                var sub = media.get(grp_name, {})
                if sub is Dictionary:
                    for mk in sub:
                        if media_edits.has(mk):
                            media_edits[mk].text = str(int(sub[mk]))
        for group in pkg.get("packages", []):
            if group is Dictionary:
                for root_path in group.get("roots", []):
                    _add_pkg_row(group, str(root_path))

    _sync_platform_visibility()
    _initial_form = _collect_config()
    if _initial_form.is_empty():
        _config_error("配置校验未通过，请修复后重新加载。\n" + "\n".join(last_errors))
        return
    _config_revision = response.revision
    _set_busy(false)
    _set_banner("info", "配置已就绪。预检不会保存，构建前将保存到 " + CONFIG_PATH + "。")
    log_box.clear()

func _apply_mini_fields(f: Dictionary, kind: String, pc: Dictionary):
    f.appid.text = str(pc.get("appid", ""))
    if kind == "taptap" and f.has("client_id"):
        f.client_id.text = str(pc.get("client_id", ""))
    f.projectname.text = str(pc.get("projectname", ""))
    if kind == "wechat" and f.has("libVersion"):
        f.libVersion.text = str(pc.get("libVersion", "latest"))
    var orient := str(pc.get("deviceOrientation", "auto"))
    var opt: OptionButton = f.deviceOrientation
    opt.select(0)
    for i in range(opt.item_count):
        var txt := "auto" if i == 0 else opt.get_item_text(i)
        if txt == orient:
            opt.select(i)
    f.showStatusBar.button_pressed = pc.get("showStatusBar", false)
    if kind == "taptap" and f.has("iOSHighPerformance"):
        f.iOSHighPerformance.button_pressed = pc.get("iOSHighPerformance", true)
    if kind == "wechat" and f.has("openDataContext"):
        f.openDataContext.text = str(pc.get("openDataContext", ""))
    var nt = pc.get("networkTimeout", {})
    if nt is Dictionary:
        for k in f.networkTimeout:
            f.networkTimeout[k].text = str(int(nt.get(k, 10000)))
    var st = pc.get("setting", {})
    if st is Dictionary:
        for k in f.setting:
            f.setting[k].button_pressed = st.get(k, k != "bigPackageSizeSupport")
    if f.has("navigateToMiniGameAppIdList"):
        f.navigateToMiniGameAppIdList.text = ", ".join(pc.get("navigateToMiniGameAppIdList", []))

func _collect_mini_fields(f: Dictionary, kind: String, errs: PackedStringArray) -> Dictionary:
    var out := {}
    var appid := str(f.appid.text).strip_edges()
    if not appid.is_empty():
        out["appid"] = appid
    if kind == "taptap" and f.has("client_id"):
        var cid := str(f.client_id.text).strip_edges()
        if not cid.is_empty():
            out["client_id"] = cid
    var pname := str(f.projectname.text).strip_edges()
    if not pname.is_empty():
        out["projectname"] = pname
    if kind == "wechat" and f.has("libVersion"):
        var lv := str(f.libVersion.text).strip_edges()
        if not lv.is_empty():
            out["libVersion"] = lv
    var opt: OptionButton = f.deviceOrientation
    out["deviceOrientation"] = "auto" if opt.selected == 0 else opt.get_item_text(opt.selected)
    out["showStatusBar"] = f.showStatusBar.button_pressed
    if kind == "taptap" and f.has("iOSHighPerformance"):
        out["iOSHighPerformance"] = f.iOSHighPerformance.button_pressed
    if kind == "wechat" and f.has("openDataContext"):
        var odc := str(f.openDataContext.text).strip_edges()
        if not odc.is_empty():
            out["openDataContext"] = odc
    var nt := {}
    for k in f.networkTimeout:
        var t := str(f.networkTimeout[k].text).strip_edges()
        if t.is_empty():
            continue
        if not t.is_valid_int() or t.to_int() <= 0:
            errs.append("平台 [%s] 的网络超时 %s 必须为正整数毫秒（当前值：%s）。" % [kind, k, t])
        else:
            nt[k] = t.to_int()
    if not nt.is_empty():
        out["networkTimeout"] = nt
    var st := {}
    for k in f.setting:
        st[k] = f.setting[k].button_pressed
    out["setting"] = st
    if f.has("navigateToMiniGameAppIdList"):
        var raw_list := str(f.navigateToMiniGameAppIdList.text).strip_edges()
        if not raw_list.is_empty():
            var arr: Array[String] = []
            for seg in raw_list.split(","):
                var s := seg.strip_edges()
                if not s.is_empty():
                    arr.append(s)
            if not arr.is_empty():
                out["navigateToMiniGameAppIdList"] = arr
    return out

func _parse_optional_int(edit: LineEdit, label: String, lo: int, hi: int, errs: PackedStringArray):
    var t := edit.text.strip_edges()
    if t.is_empty():
        return null
    if not t.is_valid_int():
        errs.append("「%s」必须为整数（当前输入：%s）。" % [label, t])
        return null
    var v := t.to_int()
    if v < lo or v > hi:
        errs.append("「%s」必须在 %d 到 %d 之间（当前输入：%d）。" % [label, lo, hi, v])
        return null
    return v

func _collect_config() -> Dictionary:
    var errs := PackedStringArray()
    for r in pkg_rows:
        _highlight_row(r, false)

    var out_dir := output_dir_edit.text.strip_edges()
    if out_dir.is_empty():
        errs.append("「基础与输出 → 输出目录」不能为空，请填写工程目录之外的输出路径（如 ../build/douyin）。")

    var plats := {}
    for pk in ["douyin", "wechat", "taptap"]:
        plats[pk] = _collect_mini_fields(plat_fields[pk], pk, errs)
    var bg := str(plat_fields["browser"].backgroundColor.text).strip_edges()
    if not bg.is_empty() and (bg.length() - 1 not in [3, 4, 6, 8] or not RegEx.create_from_string("^#[0-9a-fA-F]+$").search(bg)):
        errs.append("浏览器页面背景色格式无效（应如 #101820，当前值：%s）。" % bg)
    plats["browser"] = {
        "title": str(plat_fields["browser"].title.text).strip_edges(),
        "backgroundColor": bg if not bg.is_empty() else "#101820",
    }

    var pkg_data := {"version": 1, "strict": strict_chk.button_pressed, "packages": []}
    if strategy_opt.selected == 1:
        pkg_data["strategy"] = "auto"
        pkg_data["prefetch"] = "first_present" if prefetch_opt.selected == 1 else "manual"
    elif strategy_opt.selected == 2:
        pkg_data["strategy"] = "startup"
    var mb = _parse_optional_int(main_budget_edit, "主包预算", 0, 9007199254740991, errs)
    if mb != null: pkg_data["main_budget"] = mb
    var tb = _parse_optional_int(total_budget_edit, "总预算", 0, 9007199254740991, errs)
    if tb != null: pkg_data["total_budget"] = tb
    var sb = _parse_optional_int(startup_budget_edit, "分包上限", 9, 9007199254740991, errs)
    if sb != null: pkg_data["startup_pack_bytes"] = sb

    var media := {}
    var imgs := {}
    var wq = _parse_optional_int(media_edits["webp_quality"], "WebP 质量", 50, 100, errs)
    if wq != null: imgs["webp_quality"] = wq
    var jq = _parse_optional_int(media_edits["jpeg_quality"], "JPEG 质量", 50, 100, errs)
    if jq != null: imgs["jpeg_quality"] = jq
    var rb = _parse_optional_int(media_edits["rgb_bits"], "PNG 色深", 4, 8, errs)
    if rb != null: imgs["rgb_bits"] = rb
    if wq != null and (jq != null or rb != null):
        errs.append("WebP 质量不能与 JPEG 质量或 PNG 色深同时设置。")
    var minb = _parse_optional_int(media_edits["min_bytes"], "图片压缩阈值", 0, 2147483647, errs)
    if minb != null: imgs["min_bytes"] = minb
    if not imgs.is_empty(): media["images"] = imgs

    var aud := {}
    var kbps = _parse_optional_int(media_edits["mp3_kbps"], "MP3 码率", 32, 320, errs)
    if kbps != null:
        if kbps not in [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]:
            errs.append("「MP3 码率」需选择标准码率（如 64 / 96 / 128 / 192），当前值：%d。" % kbps)
        else:
            aud["mp3_kbps"] = kbps
    var wr = _parse_optional_int(media_edits["wav_rate"], "WAV 采样率", 8000, 48000, errs)
    if wr != null: aud["wav_rate"] = wr
    if not aud.is_empty(): media["audio"] = aud
    if not media.is_empty(): pkg_data["media"] = media

    var main_scene := str(ProjectSettings.get_setting("application/run/main_scene", ""))
    var valid_name := RegEx.create_from_string("^[A-Za-z][A-Za-z0-9_-]{0,47}$")
    var by_name := {}
    for idx in range(pkg_rows.size()):
        var row := pkg_rows[idx]
        var k := str(row.key.text).strip_edges()
        var path := str(row.entry.text).strip_edges()
        var row_bad := false
        if strategy_opt.selected == 2 and k != "main":
            errs.append("第 %d 行分包「%s」需要按需加载，请改用「按依赖自动分包」或移除此入口。" % [idx + 1, k])
            row_bad = true
        if valid_name.search(k) == null:
            errs.append("第 %d 行分包名「%s」不合法：必须以英文字母开头，仅含字母/数字/下划线/短横线。" % [idx + 1, k])
            row_bad = true
        if not (path.begins_with("res://") or path.begins_with("uid://")):
            errs.append("第 %d 行分包「%s」的入口路径必须以 res:// 或 uid:// 开头（当前：%s）。" % [idx + 1, k, path])
            row_bad = true
        if not row_bad and k != "main" and strict_chk.button_pressed and not main_scene.is_empty() and path == main_scene:
            errs.append("第 %d 行分包「%s」包含了项目主场景 %s：主场景启动期必须留在主包 main，请改包名为 main 或删除该行。" % [idx + 1, k, main_scene])
            row_bad = true
        var item := {"name": k, "roots": [path]}
        var b = _parse_optional_int(row.budget, "第 %d 行分包预算" % (idx + 1), 0, 9007199254740991, errs)
        if b != null: item["budget"] = b
        if row.policy.selected == 1:
            if k == "main":
                errs.append("第 %d 行：主包 main 在启动时自动加载，请将加载策略改为「按需」。" % (idx + 1))
                row_bad = true
            else:
                item["prefetch"] = "first_present"
        if not row_bad and by_name.has(k):
            var prev: Dictionary = by_name[k]
            if prev.get("budget") != item.get("budget") or prev.get("prefetch") != item.get("prefetch"):
                errs.append("第 %d 行：同名分包「%s」的预算与预取策略必须保持一致。" % [idx + 1, k])
                row_bad = true
            elif path not in prev.roots:
                prev.roots.append(path)
        elif not row_bad:
            by_name[k] = item
            pkg_data.packages.append(item)
        if row_bad:
            _highlight_row(row, true)

    last_errors = errs
    if not errs.is_empty():
        return {}

    var options := {
        "single_package": single_pkg_chk.button_pressed,
        "trusted_plugins": trusted_chk.button_pressed,
        "touch_layout": touch_edit.text.strip_edges(),
        "resources": resources_edit.text.strip_edges(),
        "import_settings": import_edit.text.strip_edges(),
    }
    # Absence means follow the selected host, including after changing targets.
    if not _is_spatial() and not variant_edit.text.strip_edges().is_empty():
        options["variant"] = variant_edit.text.strip_edges()
    if compact_3d_opt.selected != 0:
        options["compact_3d"] = compact_3d_opt.selected == 1
    var renderer: String = Platform.SPATIAL_RENDERER if _is_spatial() else RENDERERS[renderer_opt.selected]
    return {
        "version": 1,
        "target": _current_target(),
        "renderer": Platform.renderer_for(_current_target(), renderer),
        "physics": PHYSICS[physics_opt.selected].id,
        "output": {
            "dir": out_dir,
            "zip": output_zip_chk.button_pressed,
        },
        "options": options,
        "platforms": plats,
        "packages": pkg_data,
    }

func _save_config() -> bool:
    if _prepare_config("save").is_empty():
        return false
    _set_banner("ok", "已保存配置到 " + CONFIG_PATH + "（编辑器构建与 CI 将共用此文件）。")
    return true

func _prepare_config(mode: String) -> String:
    if worker != null or _config_revision.is_empty():
        return ""
    var data := _collect_config()
    if _is_spatial() and mode != "save":
        last_errors.append_array(_spatial_conflicts())
    if not last_errors.is_empty():
        _set_banner("error", "配置校验未通过（共 %d 处问题）：%s" % [last_errors.size(), last_errors[0]], true)
        log_box.text = "=== 配置校验失败 ===\n" + "\n".join(last_errors)
        return ""
    var file := FileAccess.create_temp(FileAccess.WRITE, "gdmini-", "json", true)
    if file == null:
        _config_error("无法创建临时配置文件（错误码：%d）。" % FileAccess.get_open_error())
        return ""
    var draft := file.get_path_absolute()
    var written := file.store_string(JSON.stringify({"revision": _config_revision, "before": _initial_form, "form": data}))
    file.close()
    if not written:
        DirAccess.remove_absolute(draft)
        _config_error("无法写入临时配置文件。")
        return ""
    var response := _config_request(mode, draft)
    if response.is_empty() or mode == "save":
        DirAccess.remove_absolute(draft)
    if response.is_empty():
        return ""
    if mode != "review":
        _config_revision = response.revision
        _initial_form = data
    return CONFIG_PATH if mode == "save" else draft

func _prepare_cli_args(mode: String) -> PackedStringArray:
    var cli := Locator.cli_path()
    if cli.is_empty():
        _set_banner("error", "未找到 GDMini SDK，请确认 addons/gdmini/sdk 完整或在「基础与输出」中指定 SDK 路径。", true)
        log_box.text = "错误：未找到 build/cli.py。"
        return PackedStringArray()
    var ver := Locator.check_editor_version()
    if not ver.get("ok", false):
        _set_banner("error", str(ver.get("message", "Godot 版本不匹配")), true)
        log_box.text = str(ver.get("message", ""))
        return PackedStringArray()
    var rec := Locator.resolve_recorder()
    if str(rec.get("path", "")).is_empty():
        var m := "未找到 GDScript Recorder 二进制！请在「1. 基础与输出」选择 Recorder 目录，或将二进制放入 addons/gdmini/sdk/bin/。"
        _set_banner("error", m, true)
        log_box.text = m
        return PackedStringArray()
    var args := PackedStringArray([
        "-X", "utf8", cli, ProjectSettings.globalize_path("res://"),
        "--godot-exe", Locator.godot_exe(),
        "--recorder", str(rec.path),
    ])
    if mode == "review":
        args.append("--review")
    elif mode == "scan":
        args.append("--scan-dependencies")
    return args

func _run_review():
    _start_job("review")

func _run_build():
    _start_job("build")

func _start_job(mode: String, request: Dictionary = {}):
    if worker != null or _config_revision.is_empty():
        return
    if _is_spatial() and mode == "apply":
        _set_banner("error", "3D 依赖报告仅供查看，无需写入动态清单。")
        return
    var args := _prepare_cli_args(mode)
    if args.is_empty():
        return
    var draft := _prepare_config("build" if mode == "build" else "review")
    if draft.is_empty():
        return
    args.append_array(PackedStringArray(["--config", draft]))
    var proposal := ""
    if mode == "apply":
        var file := FileAccess.create_temp(FileAccess.WRITE, "gdmini-scan-", "json", true)
        if file != null:
            proposal = file.get_path_absolute()
            var written := file.store_string(JSON.stringify(request))
            file.close()
            if not written:
                DirAccess.remove_absolute(proposal)
                proposal = ""
        if proposal.is_empty():
            DirAccess.remove_absolute(draft)
            _set_banner("error", "无法写入临时清单。")
            return
        args.append_array(PackedStringArray(["--apply-scan", proposal]))
    worker_mode = mode
    report_tree.clear()
    log_box.text = "执行命令：python " + " ".join(args) + "\n正在导入场景、编译 GDScript 并计算分包体积，请稍候..."
    _set_banner("busy", "正在执行%s，请稍候…" % _job_label())
    tabs.current_tab = 3
    _set_busy(true)
    worker = Thread.new()
    if worker.start(_exec_cli.bind(args, draft, proposal)) != OK:
        if not proposal.is_empty():
            DirAccess.remove_absolute(proposal)
        DirAccess.remove_absolute(draft)
        worker = null
        _set_busy(false)
        _set_banner("error", "无法启动后台构建线程。", true)
        return
    set_process(true)

func _set_busy(busy: bool):
    reload_btn.disabled = busy
    save_btn.disabled = busy or _config_revision.is_empty()
    review_btn.disabled = save_btn.disabled
    build_btn.disabled = save_btn.disabled
    scan_btn.disabled = save_btn.disabled

func _job_label() -> String:
    return {"scan":"依赖扫描", "apply":"清单预检", "review":"预检"}.get(worker_mode, "构建")

static func _exec_cli(args: PackedStringArray, draft: String, proposal := "") -> Dictionary:
    var output: Array = []
    var rc := OS.execute("python", args, output, true)
    for path in [draft, proposal]:
        if not path.is_empty():
            DirAccess.remove_absolute(path)
    return Locator.parse_result("\n".join(output), rc)

func _process(_delta):
    if worker == null or worker.is_alive():
        return
    var info: Dictionary = worker.wait_to_finish()
    worker = null
    set_process(false)
    _set_busy(false)
    _show_result(info)

func _exit_tree():
    if worker != null:
        worker.wait_to_finish()
        worker = null

static func _dependency_summary(deps: Dictionary) -> String:
    return "资源 %d 项 | 引用 %d 条 | 启动依赖 %d 项 | 异步调用 %d 处 | 动态调用 %d 处 | 可延后 %d 项" % [
        int(deps.get("resources", 0)), int(deps.get("edges", 0)), int(deps.get("startup", 0)),
        int(deps.get("threaded", 0)), int(deps.get("dynamic", 0)), int(deps.get("deferred", 0)),
    ]

func _show_dependency_scan(info: Dictionary):
    var root := report_tree.create_item()
    log_box.text = str(info.get("coverage", ""))
    if info.has("dependencies"):
        log_box.text += "\n" + _dependency_summary(info.dependencies)
    if info.get("partial", false):
        log_box.text += "\n扫描结果仅覆盖已知引用，请补全动态清单后预检分包归属。"
    if info.get("graphIssue") is Dictionary:
        log_box.text += "\n" + Locator.explain_issue(info.graphIssue)
    var sites: Array = info.get("sites", [])
    if not sites.is_empty():
        var calls := _entry(root, "动态调用", null, null, "%d 处" % sites.size())
        var reasons := {"template":"按路径模板匹配", "catalog":"保留全部候选资源",
            "checked_missing":"已检查缺失资源", "threaded":"动态异步调用"}
        for site in sites:
            var note := str(site.get("operation", ""))
            if site.has("function"):
                note = str(site.function) + " · " + note
            if site.has("resolution"):
                note += " · " + str(reasons.get(site.resolution, site.resolution))
            if site.has("candidates"):
                note += "（%d 项）" % int(site.candidates)
            _entry(calls, str(site.get("where", "")), null, null, note)
    # Keep the graph flat. Scripts can refer to each other or share dependencies.
    var graph: Dictionary = info.get("graph", {})
    var resources := _entry(root, "资源依赖", null, null, "%d 项，悬停查看直接引用" % graph.size())
    for path in graph:
        var node: Dictionary = graph[path]
        var deps := PackedStringArray(node.get("dependencies", []))
        for call in node.get("threaded", []):
            deps.append("%s → %s" % [call.operation, call.path])
        var phase := "启动依赖" if node.get("startup", false) else "其他资源"
        if node.has("package"):
            phase = "启动加载" if node.package == "main" else "按需 · " + str(node.package)
        var item := _entry(resources, str(path), null, null, "%s · %s · 引用 %d 项" % [phase, node.get("kind", ""), deps.size()])
        if not deps.is_empty():
            item.set_tooltip_text(3, "\n".join(deps))

func _show_result(info: Dictionary):
    report_tree.clear()
    if info.get("status") == "scanned" and info.get("issues", []).is_empty():
        _show_dependency_scan(info)
        if info.get("readOnly", false):
            _set_banner("ok", "依赖扫描完成。此报告只读，分包大小请查看预检结果。")
            return
        var dialog := DependencyDialog.new()
        add_child(dialog)
        dialog.setup(info)
        dialog.apply_requested.connect(func(request): _start_job("apply", request))
        dialog.popup_centered_clamped(Vector2i(980, 650))
        log_box.text += "\n" + JSON.stringify(info.sites, "  ")
        _set_banner("ok", "扫描完成，发现 %d 处调用。确认前不会写入工程。" % info.sites.size())
        if info.get("importSuggestion") is Dictionary:
            log_box.text += "\n可选导入建议（请先核实插件设置，未自动应用）\n" + JSON.stringify(info.importSuggestion, "  ")
        return
    var root := report_tree.create_item()
    var ok: bool = str(info.get("status", "")) in ["checked", "built"]
    var spatial: bool = info.get("profile") == "spatial" or info.get("renderer") == Platform.SPATIAL_RENDERER
    var lines := PackedStringArray()
    if ok:
        var summary := "%s / %s / %s" % [str(info.get("target", "")), str(info.get("renderer", "")), str(info.get("physics", "planck"))]
        if spatial:
            summary = "%s / 3D / %s" % [info.target, "ESM" if info.target == "module" else Platform.SPATIAL_RENDERER]
        if info.has("applied"):
            lines.append("✓ 预检通过，已写入 " + str(info.applied))
            _set_banner("ok", "已合并动态清单。请验证运行时调用，新增场景后可再次扫描。")
        elif info.has("deploy_dir"):
            last_deploy_dir = str(info.deploy_dir)
            lines.append("✓ 构建成功！[%s]" % summary)
            lines.append("输出目录：" + last_deploy_dir)
            if info.has("zip_out"):
                lines.append("压缩包：" + str(info.zip_out))
            _set_banner("ok", "构建成功（%s）→ %s" % [summary, last_deploy_dir])
        else:
            lines.append("✓ 预检通过！[%s]" % summary)
            _set_banner("ok", "预检通过（%s），可直接点击「一键构建小游戏」。" % summary)
    else:
        var issues: Array = info.get("issues", [])
        lines.append("✗ %s失败（共 %d 项阻塞错误）：" % [_job_label(), issues.size()])
        if info.get("importSuggestion") is Dictionary:
            lines.append("可选导入建议（请先核实插件设置，未自动应用）\n" + JSON.stringify(info.importSuggestion, "  "))
        for issue in issues:
            if issue is Dictionary:
                lines.append(Locator.explain_issue(issue, spatial))
                var row := report_tree.create_item(root)
                row.set_text(0, str(issue.get("code", "ERROR")))
                row.set_text(3, str(issue.get("where", "")) + "  " + str(issue.get("detail", "")))
                row.set_custom_color(0, Color.CORAL)
        var first_code := str(issues[0].get("code", "BUILD_ERROR")) if issues.size() > 0 and issues[0] is Dictionary else "ERROR"
        _set_banner("error", "%s失败 [%s]，请查看下方中文诊断与修复建议。" % [_job_label(), first_code], true)

    if info.get("dependencies") is Dictionary:
        lines.append(_dependency_summary(info.dependencies))
    if info.get("spatial") is Dictionary:
        var stats: Dictionary = info.spatial
        lines.append("3D 资源：网格 %d | 着色器 %d | 贴图 %d | 脚本类 %d | 启动分包 %d | 压缩%s" % [
            int(stats.get("meshes", 0)), int(stats.get("shaders", 0)), int(stats.get("textures", 0)),
            int(stats.get("classes", 0)), stats.get("startup", []).size(), "开启" if stats.get("compact", false) else "关闭",
        ])

    var warns: Array = info.get("warnings", [])
    if not warns.is_empty():
        lines.append("\n⚠ 警告（%d 条）：" % warns.size())
        for w in warns:
            if w is Dictionary:
                lines.append("  [%s] %s: %s" % [str(w.get("code", "")), str(w.get("where", "")), str(w.get("detail", ""))])

    if info.has("layout") and info.layout is Dictionary:
        var plan: Dictionary = info.layout
        if plan.has("strategy"):
            var labels := {"auto":"按依赖自动分包", "startup":"全部启动加载", "explicit":"指定入口", "single":"单包模式"}
            lines.append("分包策略 · %s | 自动分包 %d 个 | 首屏后预取 %d 个" % [
                labels.get(plan.strategy, plan.strategy), plan.get("inferred", []).size(), plan.get("prefetch", []).size(),
            ])
        var startup := int(plan.get("startup_bytes", plan.get("main_bytes", 0)))
        var total := int(plan.get("total_bytes", 0))
        lines.append("\n包体汇总：主包 %d B | 启动合计 %d B | 延后加载 %d B | 总计 %d B | 去重节省 %d B | 压缩预估 %d B" % [
            int(plan.get("main_bytes", 0)),
            startup, int(plan.get("deferred_bytes", total - startup)), total,
            int(plan.get("deduplicated_bytes", 0)),
            int(plan.get("deflate_bytes", 0)),
        ])
        _populate_tree(root, plan)

    log_box.text = "\n".join(lines)

func _entry(parent: TreeItem, col0: String, bytes_val, mem_val, note: String) -> TreeItem:
    var item := report_tree.create_item(parent)
    item.set_text(0, col0)
    item.set_tooltip_text(0, col0)
    if bytes_val != null:
        item.set_text(1, _fmt_bytes(int(bytes_val)))
    if mem_val != null:
        item.set_text(2, _fmt_bytes(int(mem_val)))
    item.set_text(3, note)
    item.set_tooltip_text(3, note)
    return item

static func _fmt_bytes(n: int) -> String:
    if n >= 1048576:
        return "%.2f MiB" % (float(n) / 1048576.0)
    if n >= 1024:
        return "%.1f KiB" % (float(n) / 1024.0)
    return "%d B" % n

func _populate_tree(root: TreeItem, plan: Dictionary):
    if plan.has("media") and plan.media is Dictionary:
        var label := "媒体交付压缩"
        if plan.media.has("compact"):
            label = "3D 资源压缩（%s）" % ("开启" if plan.media.compact else "关闭")
        var codecs := _entry(root, label, plan.media.get("after"), null, "节省 " + _fmt_bytes(int(plan.media.get("saved", 0))))
        codecs.collapsed = true
        for m in plan.media.get("encodings", []):
            var source := str(m.get("path", ", ".join(m.get("sources", []))))
            var reason := str(m.get("reason", m.get("codec", "")))
            _entry(codecs, source, m.get("after", 0), null, "%s → %s  %s" % [_fmt_bytes(int(m.get("before", 0))), _fmt_bytes(int(m.get("after", 0))), reason])
    for lim in plan.get("budgets", []):
        var item := _entry(root, str(lim.name) + " 预算", lim.bytes, null, "上限 %s | 超出 %s" % [_fmt_bytes(int(lim.limit)), _fmt_bytes(int(lim.over))])
        if int(lim.over) > 0:
            item.set_custom_color(0, Color.CORAL)
    var inferred := {}
    for rule in plan.get("inferred", []):
        inferred[rule.name] = rule.roots
    var split := {}
    var mounts: Dictionary = plan.get("mounts", {})
    for owner in mounts:
        for part in mounts[owner]:
            split[part] = owner
    for name in plan.get("packages", {}):
        var group: Dictionary = plan.packages[name]
        var logical: String = split.get(name, name)
        var role: String = "启动必需" if str(name) == "main" or name in plan.get("startup", []) else "按需分包"
        if logical in plan.get("prefetch", []):
            role = "首屏后预取"
        if inferred.has(logical):
            role += " · 自动识别"
        if split.has(name):
            var parts: Array = mounts[logical]
            role += " · %s 第 %d/%d 段" % [logical, parts.find(name) + 1, parts.size()]
        var item := _entry(root, str(name), group.get("bytes", 0), group.get("decoded_bytes", 0), "%s（压缩估算 %s）" % [role, _fmt_bytes(int(group.get("deflate_bytes", 0)))])
        item.collapsed = true
        for path in inferred.get(name, []):
            _entry(item, str(path), null, null, "自动识别的异步入口")
        for fpath in group.get("files", []):
            var sz = plan.get("members", {}).get(fpath, {}).get("bytes")
            _entry(item, str(fpath), sz, null, "构建产物文件")

func _open_output_dir():
    var raw := last_deploy_dir if not last_deploy_dir.is_empty() else output_dir_edit.text.strip_edges()
    if raw.is_empty():
        _set_banner("error", "请先在「1. 基础与输出」设置输出目录。")
        return
    var resolved := raw
    if not raw.is_absolute_path():
        resolved = ProjectSettings.globalize_path("res://").path_join(raw).simplify_path()
    if not DirAccess.dir_exists_absolute(resolved):
        _set_banner("info", "输出目录尚未生成，请先点击「一键构建小游戏」：" + resolved)
        return
    OS.shell_open(resolved)
