"""Storage projection for Node.duplicate, pinned to the 4.8 ClassDB.

The extension API describes methods and properties but omits usage flags.
Use only reviewed STORAGE properties in native declaration order. In particular
owner, transforms in world space, button hover state and running timers are not
part of a duplicate's serialized state.
"""

_NATIVE={
    'Node':'unique_name_in_owner process_mode process_priority process_physics_priority physics_interpolation_mode',
    'Node2D':'position rotation scale skew',
    'CanvasItem':('visible modulate self_modulate show_behind_parent top_level clip_children '
                  'z_index z_as_relative y_sort_enabled texture_filter material use_parent_material'),
    'Control':('custom_minimum_size clip_contents layout_mode anchors_preset '
               'anchor_left anchor_top anchor_right anchor_bottom offset_left offset_top offset_right offset_bottom '
               'grow_horizontal grow_vertical rotation scale pivot_offset size_flags_horizontal size_flags_vertical '
               'size_flags_stretch_ratio focus_neighbor_left focus_neighbor_top focus_neighbor_right focus_neighbor_bottom '
               'focus_next focus_previous focus_mode mouse_filter'),
    'BaseButton':'disabled toggle_mode button_pressed action_mode',
    'Button':'text flat alignment',
    'TextureButton':'texture_normal texture_pressed texture_hover texture_disabled ignore_texture_size stretch_mode flip_h flip_v',
    'TextureRect':'texture expand_mode stretch_mode flip_h flip_v',
    'ColorRect':'color',
    'Label':'text horizontal_alignment vertical_alignment',
    'RichTextLabel':('bbcode_enabled text fit_content scroll_active autowrap_mode shortcut_keys_enabled '
                     'horizontal_alignment vertical_alignment meta_underlined hint_underlined '
                     'deselect_on_focus_loss_enabled visible_characters visible_characters_behavior visible_ratio'),
    'BoxContainer':'alignment reverse_sort',
    'Sprite2D':'texture centered offset flip_h flip_v hframes vframes frame region_enabled region_rect region_filter_clip_enabled',
    'Marker2D':'gizmo_extents',
    'Timer':'process_callback wait_time one_shot autostart',
    'Panel':'','Container':'','PanelContainer':'','MarginContainer':'','HBoxContainer':'','VBoxContainer':''
}
# Offline equivalents of fonts, style overrides, texture styles and masks.
_BAKED={'Control':['gdmini_ui'],'TextureButton':['gdmini_mask'],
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
