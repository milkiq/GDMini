"""Storage projection for Node.duplicate, pinned to the 4.8 ClassDB.

The extension API describes methods and properties but omits usage flags.
Use only reviewed STORAGE properties in native declaration order. In particular
owner, transforms in world space, button hover state and running timers are not
part of a duplicate's serialized state.
"""

_NATIVE={
    'Node':'unique_name_in_owner process_mode process_priority process_physics_priority physics_interpolation_mode auto_translate_mode',
    'Node2D':'position rotation scale skew',
    'Camera2D':('offset anchor_mode ignore_rotation enabled zoom process_callback limit_enabled '
                'limit_left limit_top limit_right limit_bottom limit_smoothed position_smoothing_enabled '
                'position_smoothing_speed rotation_smoothing_enabled rotation_smoothing_speed '
                'drag_horizontal_enabled drag_vertical_enabled drag_horizontal_offset drag_vertical_offset '
                'drag_left_margin drag_top_margin drag_right_margin drag_bottom_margin editor_draw_limits'),
    'CanvasLayer':'layer visible offset rotation scale follow_viewport_enabled follow_viewport_scale',
    'ParallaxBackground':('scroll_offset scroll_base_offset scroll_base_scale scroll_limit_begin '
                          'scroll_limit_end scroll_ignore_camera_zoom'),
    'ParallaxLayer':'motion_scale motion_offset motion_mirroring',
    'MeshInstance2D':'mesh texture',
    'MultiMeshInstance2D':'multimesh texture',
    'Parallax2D':('scroll_scale scroll_offset repeat_size autoscroll repeat_times limit_begin limit_end '
                  'follow_viewport ignore_camera_scroll screen_offset'),
    'TouchScreenButton':'texture_normal texture_pressed bitmask shape shape_centered shape_visible passby_press action visibility_mode',
    'CanvasItem':('visible modulate self_modulate show_behind_parent top_level clip_children '
                  'light_mask visibility_layer z_index z_as_relative y_sort_enabled texture_filter texture_repeat material use_parent_material'),
    'Control':('custom_minimum_size custom_maximum_size clip_contents layout_mode anchors_preset '
               'anchor_left anchor_top anchor_right anchor_bottom offset_left offset_top offset_right offset_bottom '
               'grow_horizontal grow_vertical rotation scale pivot_offset pivot_offset_ratio size_flags_horizontal size_flags_vertical '
               'size_flags_stretch_ratio focus_neighbor_left focus_neighbor_top focus_neighbor_right focus_neighbor_bottom '
               'focus_next focus_previous focus_mode focus_behavior_recursive mouse_filter mouse_behavior_recursive '
               'mouse_force_pass_scroll_events mouse_default_cursor_shape shortcut_context theme theme_type_variation'),
    'BaseButton':'disabled toggle_mode button_pressed action_mode button_mask keep_pressed_outside button_group shortcut shortcut_feedback',
    'Button':'text icon flat alignment icon_alignment vertical_icon_alignment expand_icon',
    'CheckButton':'','CheckBox':'',
    'OptionButton':'selected fit_to_longest_item allow_reselect item_count',
    'MenuButton':'switch_on_hover item_count',
    'LinkButton':('text underline uri text_overrun_behavior ellipsis_char text_direction language '
                  'structured_text_bidi_override structured_text_bidi_override_options'),
    'SpinBox':('alignment editable update_on_text_changed custom_arrow_step custom_arrow_round '
               'select_all_on_focus format plural_format format_auto_translate_mode prefix suffix'),
    'PopupMenu':('hide_on_item_selection hide_on_checkable_item_selection hide_on_state_item_selection '
                 'submenu_popup_delay allow_search shrink_height shrink_width item_count'),
    'Tree':('columns column_titles_visible allow_reselect allow_rmb_select allow_search hide_folding '
            'enable_recursive_folding hide_root drop_mode_flags select_mode auto_tooltip scroll_horizontal_enabled scroll_vertical_enabled'),
    'ItemList':'select_mode allow_reselect allow_rmb_select allow_search auto_width auto_height wraparound_items item_count max_columns same_column_width fixed_column_width icon_mode icon_scale fixed_icon_size',
    'TabContainer':'tab_alignment tab_sizing current_tab tabs_position clip_tabs tabs_visible use_hidden_tabs_for_min_size tab_focus_mode deselect_enabled',
    'TabBar':'current_tab tab_alignment tab_sizing clip_tabs close_with_middle_mouse tab_close_display_policy max_tab_width scrolling_enabled scroll_to_selected select_with_rmb deselect_enabled tab_count',
    'LineEdit':('text placeholder_text alignment max_length editable keep_editing_on_text_submit '
                'expand_to_text_length clear_button_enabled shortcut_keys_enabled selecting_enabled '
                'deselect_on_focus_loss_enabled flat select_all_on_focus virtual_keyboard_enabled '
                'virtual_keyboard_show_on_focus virtual_keyboard_type caret_blink caret_blink_interval '
                'caret_force_displayed secret secret_character'),
    'TextEdit':('text placeholder_text editable shortcut_keys_enabled selecting_enabled deselect_on_focus_loss_enabled '
                'wrap_mode autowrap_mode tab_input_mode virtual_keyboard_enabled virtual_keyboard_show_on_focus '
                'scroll_past_end_of_file scroll_vertical scroll_horizontal scroll_fit_content_height scroll_fit_content_width '
                'caret_type caret_blink caret_blink_interval caret_draw_when_editable_disabled caret_move_on_right_click '
                'highlight_current_line'),
    'Range':'min_value max_value step page value exp_edit rounded allow_greater allow_lesser',
    'ProgressBar':'fill_mode show_percentage indeterminate editor_preview_indeterminate',
    'Slider':'editable scrollable tick_count ticks_on_borders ticks_position',
    'HSlider':'','VSlider':'',
    'ScrollBar':'custom_step','HScrollBar':'','VScrollBar':'',
    'ScrollContainer':'follow_focus draw_focus_border scroll_horizontal scroll_vertical scroll_horizontal_custom_step scroll_vertical_custom_step horizontal_scroll_mode vertical_scroll_mode scroll_horizontal_by_default scroll_deadzone',
    'TextureButton':'texture_normal texture_pressed texture_hover texture_disabled texture_focused texture_click_mask ignore_texture_size stretch_mode flip_h flip_v',
    'TextureRect':'texture expand_mode stretch_mode flip_h flip_v',
    'ColorRect':'color',
    'ColorPicker':('color edit_alpha edit_intensity color_mode deferred_mode picker_shape can_add_swatches '
                   'sampler_visible color_modes_visible sliders_visible hex_visible presets_visible'),
    'ColorPickerButton':'color edit_alpha edit_intensity',
    'Label':('text label_settings horizontal_alignment vertical_alignment autowrap_mode autowrap_trim_flags '
             'clip_text text_overrun_behavior ellipsis_char uppercase lines_skipped max_lines_visible '
             'visible_characters visible_characters_behavior visible_ratio'),
    'RichTextLabel':('bbcode_enabled text fit_content scroll_active autowrap_mode shortcut_keys_enabled '
                     'horizontal_alignment vertical_alignment meta_underlined hint_underlined '
                     'deselect_on_focus_loss_enabled visible_characters visible_characters_behavior visible_ratio'),
    'BoxContainer':'alignment reverse_sort',
    'GridContainer':'columns',
    'CenterContainer':'use_top_left',
    'SplitContainer':('split_offsets collapsed dragging_enabled dragger_visibility vertical touch_dragger_enabled '
                      'drag_nested_intersections drag_area_margin_begin drag_area_margin_end drag_area_offset'),
    'HSplitContainer':'','VSplitContainer':'',
    'FoldableContainer':('folded title title_alignment title_position title_text_overrun_behavior '
                         'foldable_group title_text_direction language'),
    'ReferenceRect':'border_color border_width editor_only',
    'AspectRatioContainer':'ratio stretch_mode alignment_horizontal alignment_vertical',
    'FlowContainer':'alignment last_wrap_alignment vertical reverse_fill',
    'HFlowContainer':'','VFlowContainer':'','HSeparator':'','VSeparator':'',
    'Sprite2D':'texture centered offset flip_h flip_v hframes vframes frame region_enabled region_rect region_filter_clip_enabled',
    'Marker2D':'gizmo_extents',
    'RemoteTransform2D':'remote_path use_global_coordinates update_position update_rotation update_scale',
    'MultiplayerSpawner':'spawn_path spawn_limit',
    'ResourcePreloader':'resources',
    'Timer':'process_callback wait_time one_shot autostart ignore_time_scale',
    'Panel':'','Container':'','PanelContainer':'','MarginContainer':'','HBoxContainer':'','VBoxContainer':''
}
# Offline equivalents of fonts, style overrides, texture styles and masks.
_BAKED={'MultiplayerSpawner':['gdmini_spawnables'],
        'Control':['gdmini_ui','gdmini_styleboxes'],
        'MenuButton':['gdmini_items'],'PopupMenu':['position','gdmini_ui','gdmini_items'],
        'TabBar':['gdmini_items'],'TabContainer':['gdmini_items'],'OptionButton':['gdmini_items'],'ItemList':['gdmini_items'],
        'Panel':['gdmini_panel_texture'],'PanelContainer':['gdmini_panel_texture']}


def supported(native):
    return native in _NATIVE


def storage(reg,raw,scenes):
    nodes=[n for scene in scenes.values() for n in scene['nodes'] if supported(n['type'])]
    types={}
    for native in sorted({n['type'] for n in nodes}):
        keys=[]
        for owner in reversed(list(reg.lineage(native))):
            keys.extend(k for k in _NATIVE.get(owner,'').split() if k in reg.attributes[owner]
                        and (not (module:=reg.member_modules.get(owner+'.'+k)) or module in reg.needed))
            keys.extend(_BAKED.get(owner,()))
        # Parallax2D::_validate_property removes the inherited position from
        # storage. Its viewport recomputes the local origin on entering tree.
        if native=='Parallax2D' and 'position' in keys:keys.remove('position')
        # Each indexed property table is expanded in Godot's duplicate path.
        # Assign the selected item after restoring its row and count, as for
        # authored scene properties in ui_items.collect_items.
        if native in ('OptionButton','TabBar','TabContainer'):
            selection='selected' if native=='OptionButton' else 'current_tab'
            if selection in keys:
                keys.remove(selection)
                keys.append(selection)
        types[native]=keys
    scripts={};node_arrays={}
    for path in sorted({n['script'] for n in nodes if n.get('script')}):
        fields=[]
        for base in reversed(list(reg.parents(path))):
            fields.extend(raw['scripts'][base]['exports'])
            if names:=raw['scripts'][base].get('node_arrays'):
                node_arrays.setdefault(path,set()).update(names)
        if fields:scripts[path]=list(dict.fromkeys(fields))
    result={'native':types,'scripts':scripts}
    if node_arrays:result['node_arrays']={p:sorted(names) for p,names in node_arrays.items()}
    return result
