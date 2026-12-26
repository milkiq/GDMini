@tool
extends ConfirmationDialog

signal apply_requested(request: Dictionary)

var report: Dictionary
var choices := Tree.new()
var preview := TextEdit.new()
var draft: Dictionary
var note := Label.new()

func setup(info: Dictionary):
    report = info
    title = "动态依赖 · 扫描结果"
    ok_button_text = "预检通过后合并写入"
    cancel_button_text = "取消"
    var body := VBoxContainer.new()
    body.custom_minimum_size = Vector2(660, 390)
    add_child(body)
    var summary := Label.new()
    summary.text = str(info.coverage) + "\n" + str(info.path)
    summary.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
    body.add_child(summary)
    var sites := TextEdit.new()
    sites.editable = false
    sites.custom_minimum_size.y = 88
    var lines := PackedStringArray()
    for site in info.sites:
        lines.append("%s   %s()   %s → %s" % [site.where, site.function, site.operation,
            "需要静态路径" if site.kind == "staticOnly" else site.kind])
    sites.text = "\n".join(lines) if lines.size() else "未发现需要声明的动态调用。"
    body.add_child(sites)
    var search := LineEdit.new()
    search.placeholder_text = "筛选路径、字段或方法 · 已声明项锁定 · 右侧预览可复制"
    search.clear_button_enabled = true
    body.add_child(search)
    var split := HSplitContainer.new()
    split.size_flags_vertical = Control.SIZE_EXPAND_FILL
    body.add_child(split)
    choices.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    choices.hide_root = true
    split.add_child(choices)
    preview.editable = false
    preview.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    split.add_child(preview)
    var root := choices.create_item()
    for option in info.candidates:
        var row := choices.create_item(root)
        row.set_cell_mode(0, TreeItem.CELL_MODE_CHECK)
        row.set_metadata(0, option)
        var label := "%s   %s%s   %s" % [option.kind, str(option.path) + "  " if option.has("path") else "",
            str(option.value), option.reason]
        row.set_text(0, label)
        row.set_tooltip_text(0, label)
        var locked := _contains(info.existing, option)
        row.set_checked(0, locked or (info.draft is Dictionary and _contains(info.draft, option)))
        row.set_editable(0, not locked)
    search.text_changed.connect(func(query: String):
        for row in root.get_children():
            row.visible = row.get_text(0).to_lower().contains(query.to_lower()))
    note.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
    body.add_child(note)
    choices.item_edited.connect(_refresh)
    confirmed.connect(func():
        apply_requested.emit({"path":report.path,"revision":report.revision,"draft":draft})
        queue_free())
    canceled.connect(queue_free)
    _refresh()

func _contains(scope: Dictionary, option: Dictionary) -> bool:
    var field = scope.get(option.kind, [])
    if field is Dictionary:
        return option.value in field.get(option.path, [])
    if field is Array:
        return option.value in field
    return field == option.value

func _refresh():
    draft = report.existing.duplicate(true)
    draft.version = 1
    for row in choices.get_root().get_children():
        if not row.is_checked(0):
            continue
        var option: Dictionary = row.get_metadata(0)
        if _contains(draft, option):
            continue
        var key: String = option.kind
        if key == "scriptMetadata":
            draft.scriptMetadata = true
        elif key == "dynamicProperties" and draft.get(key, {}) is Dictionary:
            draft.get_or_add(key, {}).get_or_add(option.path, []).append(option.value)
        else:
            draft.get_or_add(key, []).append(option.value)
    if draft.has("dynamicClasses"):
        draft.scriptMetadata = true
    if draft.get("scriptMetadata", false):
        draft.get_or_add("dynamicMethods", [])
        draft.get_or_add("dynamicProperties", {})
    preview.text = JSON.stringify(draft, "  ")
    var unchanged := draft.size() == 1 or JSON.stringify(report.existing) == JSON.stringify(draft)
    get_ok_button().disabled = unchanged
    note.text = "勾选实际运行时需要的目标。预检通过仍需验证游戏中的动态路径。"
    if draft.has("dynamicMethods") and draft.dynamicMethods.is_empty():
        note.text = "注意：空方法列表会禁用动态调用并可能裁剪函数。请核对方法选择。"
    if draft.get("dynamicProperties") is Array:
        note.text += " 现有字段列表对全部脚本生效。"
