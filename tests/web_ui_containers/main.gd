extends Control

var events := ""
var extra: Control
var dynamic_split: SplitContainer

func _ready():
    var tools: FoldableContainer = $Tools
    extra = ColorRect.new()
    extra.custom_minimum_size = Vector2(26, 21)
    tools.add_title_bar_control(extra)
    tools.foldable_group.expanded.connect(group_expanded)

func start():
    events += "start "

func moved(offset: int):
    events += str(offset) + " "

func finish():
    events += "end "

func changed(folded: bool):
    events += "fold " if folded else "open "

func group_expanded(_member: FoldableContainer):
    events += "group "

func box(n: Control) -> Array:
    return [n.position.x, n.position.y, n.size.x, n.size.y, n.visible]

func divider(c: SplitContainer) -> Array:
    var handles := c.get_drag_area_controls()
    var area: Control = handles[0]
    var row := [c.is_vertical(), c.get_minimum_size().x, c.get_minimum_size().y,
        c.get_split_offset(), Array(c.get_split_offsets()), handles.size(), box(area),
        area.get_cursor_shape(), area.mouse_filter, area.get_child_count(true), c.get_child_count(true)]
    for child in c.get_children():
        row.append(box(child))
    return row

func status() -> Array:
    var c: HSplitContainer = $Columns
    var tools: FoldableContainer = $Tools
    var other: FoldableContainer = $Options
    var group := tools.get_foldable_group()
    var rect: ReferenceRect = $Outline
    return [events, divider(c), c.get_theme_constant("separation"), tools.title,
        tools.get_minimum_size().x, tools.get_minimum_size().y, tools.is_folded(),
        tools.get_title_bar_control_count(), tools.get_title_bar_control(0) == extra,
        box(extra), box($Tools/Body), other.folded, box($Options/Body),
        group == other.foldable_group, group.get_containers().size(),
        group.get_expanded_container() == tools, group.is_allow_folding_all(),
        rect.get_border_width(), rect.get_editor_only(), rect.get_border_color().a]

func change_layout(stage: int):
    var c: HSplitContainer = $Columns
    var tools: FoldableContainer = $Tools
    var rect: ReferenceRect = $Outline
    if stage == 0:
        $Columns/B.hide()
        tools.foldable_group.set_allow_folding_all(true)
        tools.fold()
        tools.fold()
        rect.set_border_width(-2.0)
    elif stage == 1:
        $Columns/B.show()
        tools.set_folded(false)
        tools.set_title_position(FoldableContainer.POSITION_BOTTOM)
        tools.set_title_text_overrun_behavior(TextServer.OVERRUN_TRIM_ELLIPSIS)
        tools.set_title_alignment(HORIZONTAL_ALIGNMENT_RIGHT)
        tools.set_title("Panel")
        rect.set_editor_only(true)
    elif stage == 2:
        c.set_split_offsets(PackedInt32Array([400, 190]))
        c.clamp_split_offset(1)
        c.set_drag_area_offset(8)
        c.set_touch_dragger_enabled(true)
        c.set_drag_nested_intersections(true)
        tools.expand()
    elif stage == 3:
        c.set_dragger_visibility(SplitContainer.DRAGGER_HIDDEN_COLLAPSED)
        c.set_dragging_enabled(false)
        extra.hide()
    elif stage == 4:
        c.set_collapsed(true)
        c.set_dragging_enabled(true)
        tools.fold()
    elif stage == 5:
        c.set_collapsed(false)
        c.set_dragger_visibility(SplitContainer.DRAGGER_VISIBLE)
        c.set_touch_dragger_enabled(false)
        c.move_child($Columns/B, 2)
        extra.show()

func build_dynamic():
    dynamic_split = SplitContainer.new()
    dynamic_split.size = Vector2(373, 185)
    var left := Control.new()
    var right := Control.new()
    left.custom_minimum_size = Vector2(30, 18)
    right.custom_minimum_size = Vector2(40, 25)
    left.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    right.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    right.size_flags_stretch_ratio = 2.0
    dynamic_split.add_child(left)
    dynamic_split.add_child(right)
    add_child(dynamic_split)

func rotate_split() -> Array:
    var rows := [divider(dynamic_split)]
    dynamic_split.set_split_offset(52)
    dynamic_split.set_vertical(true)
    rows.append(divider(dynamic_split))
    var column := VSplitContainer.new()
    var temp := FoldableContainer.new()
    var group := FoldableGroup.new()
    temp.set_foldable_group(group)
    temp.fold()
    rows.append([column.is_vertical(), temp.is_folded(), temp.get_minimum_size().x, temp.get_minimum_size().y,
        group.get_expanded_container() == temp])
    column.free()
    temp.free()
    rows.append(group.get_containers().size())
    return rows
