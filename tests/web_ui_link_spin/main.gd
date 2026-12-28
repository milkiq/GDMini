extends Control

var resets := 0

func reset_weight():
    var weight: SpinBox = $Weight
    weight.value = 12
    resets += 1

func status() -> Array:
    var link: LinkButton = $Reset
    var spin: SpinBox = $Weight
    var field := spin.get_line_edit()
    return [link.text, link.underline, link.uri, link.focus_mode, link.mouse_default_cursor_shape,
        link.get_cursor_shape(), link.get_theme_constant("underline_spacing"),
        link.get_minimum_size().x, link.get_minimum_size().y,
        spin.value, field.text, field.size.x, field.size.y, field.mouse_filter,
        spin.get_child_count(), spin.get_child_count(true), spin.get_minimum_size().x,
        spin.get_custom_arrow_step(), spin.is_custom_arrow_rounding(), spin.is_select_all_on_focus()]

func link_data() -> Array:
    var link := LinkButton.new()
    link.text = "Project notes"
    link.set_uri("https://example.invalid/notes")
    link.set_underline_mode(LinkButton.UNDERLINE_MODE_NEVER)
    link.set_ellipsis_char("!")
    link.set_language("en")
    link.set_structured_text_bidi_override_options(["test"])
    add_child(link)
    var result := [link.get_text(), link.get_uri(), link.get_underline_mode(), link.get_language(),
        link.get_text_direction(), link.get_structured_text_bidi_override(),
        link.get_structured_text_bidi_override_options(), link.get_ellipsis_char()]
    link.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
    link.disabled = true
    result.append([link.get_minimum_size().x, link.get_cursor_shape(), link.get_default_cursor_shape()])
    link.free()
    return result

func numbers() -> Array:
    var spin := SpinBox.new()
    add_child(spin)
    var field := spin.get_line_edit()
    spin.step = 0.25
    spin.prefix = "Cost"
    spin.suffix = "kg"
    var rows := [field == spin.get_line_edit(), spin.is_editable(), spin.get_update_on_text_changed(),
        spin.get_format_auto_translate_mode(), spin.get_prefix(), spin.get_suffix()]
    field.text = "3.125"
    spin.apply()
    rows.append([spin.value, field.text])
    field.text = "2+3*4"
    spin.apply()
    rows.append([spin.value, field.text])
    field.text = "bad"
    spin.apply()
    rows.append([spin.value, field.text])
    spin.set_format("Weight %s")
    rows.append(field.text)
    spin.set_format("%0.2f%%")
    rows.append(field.text)
    spin.set_format("invalid")
    rows.append(field.text)
    spin.set_horizontal_alignment(HORIZONTAL_ALIGNMENT_RIGHT)
    spin.set_editable(false)
    rows.append([spin.get_horizontal_alignment(), field.alignment, spin.is_editable(), field.editable])
    spin.free()
    return rows

func current() -> Array:
    var spin: SpinBox = $Weight
    var field := spin.get_line_edit()
    return [spin.value, field.text, field.has_focus(), field.is_editing(), resets]
