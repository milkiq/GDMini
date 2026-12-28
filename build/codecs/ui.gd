extends RefCounted

# Static overrides are compilation inputs. Scripts which access style boxes
# retain their resource identity. A source font never enters the catalog.
const BUTTON_SLOTS = ["font", "font_size", "font_color", "font_pressed_color", "font_disabled_color",
    "font_hover_color", "font_focus_color", "font_hover_pressed_color", "font_outline_color",
    "icon_normal_color","icon_focus_color","icon_hover_color","icon_pressed_color","icon_hover_pressed_color",
    "icon_disabled_color","outline_size", "normal", "pressed", "disabled", "hover", "hover_pressed",
    "focus", "h_separation", "icon_max_width"]
const SLIDER_SLOTS = ["slider", "grabber_area", "grabber_area_highlight", "center_grabber",
    "grabber_offset", "tick_offset"]
const SCROLLBAR_SLOTS = ["scroll","scroll_focus","grabber","grabber_highlight","grabber_pressed"]
const SPLIT_SLOTS = ["separation","minimum_grab_thickness","autohide","split_bar_background",
    "touch_dragger_color","touch_dragger_hover_color","touch_dragger_pressed_color"]
const TAB_SLOTS = ["font","font_size","font_selected_color","font_hovered_color","font_unselected_color",
    "font_disabled_color","font_outline_color","outline_size","tab_selected","tab_unselected",
    "tab_disabled","tab_hovered","h_separation","tab_separation","icon_max_width"]
const SUPPORTED = {
    "Label": ["font", "font_size", "font_color", "line_spacing", "paragraph_spacing", "normal", "focus",
        "font_outline_color", "outline_size", "font_shadow_color",
        "shadow_offset_x", "shadow_offset_y", "shadow_outline_size"],
    "RichTextLabel": ["normal_font", "normal_font_size", "default_color", "line_separation", "normal", "focus",
        "bold_font", "italics_font", "bold_italics_font", "mono_font",
        "bold_font_size", "italics_font_size", "bold_italics_font_size", "mono_font_size",
        "paragraph_separation", "underline_alpha", "strikethrough_alpha",
        "font_outline_color", "outline_size", "font_shadow_color",
        "shadow_offset_x", "shadow_offset_y", "shadow_outline_size",
        "text_highlight_h_padding", "text_highlight_v_padding"],
    "Button": BUTTON_SLOTS,
    "ColorPickerButton": BUTTON_SLOTS,
    "ColorPicker": ["margin","sv_width","sv_height","h_width","label_width","center_slider_grabbers","separation"],
    "OptionButton": BUTTON_SLOTS,
    "MenuButton": BUTTON_SLOTS,
    "LinkButton": ["font","font_size","font_color","font_hover_color","font_pressed_color",
        "font_focus_color","font_disabled_color","font_outline_color","outline_size","underline_spacing","focus"],
    "SpinBox": ["buttons_vertical_separation","field_and_buttons_separation","buttons_width",
        "set_min_buttons_width_from_icons","up_background","up_background_hovered","up_background_pressed",
        "up_background_disabled","down_background","down_background_hovered","down_background_pressed",
        "down_background_disabled","field_and_buttons_separator","up_down_buttons_separator",
        "up_icon_modulate","up_hover_icon_modulate","up_pressed_icon_modulate","up_disabled_icon_modulate",
        "down_icon_modulate","down_hover_icon_modulate","down_pressed_icon_modulate","down_disabled_icon_modulate"],
    "PopupMenu": ["font","font_size","font_color","font_disabled_color","font_hover_color","panel","hover"],
    "Tree": ["font","font_size","font_color","font_selected_color","font_hovered_color",
        "font_hovered_selected_color","font_disabled_color","guide_color","title_button_color",
        "h_separation","v_separation","item_margin","icon_h_separation","check_h_separation","button_margin",
        "panel","focus","hovered","selected","selected_focus","hovered_selected","hovered_selected_focus",
        "cursor","cursor_unfocused","title_button_normal","title_button_pressed","title_button_hover"],
    "ItemList": ["font","font_size","font_color","font_selected_color","font_hovered_color",
        "font_hovered_selected_color","font_disabled_color","font_disabled_hovered_color",
        "font_outline_color","outline_size","guide_color","h_separation","v_separation",
        "icon_margin","line_separation","scrollbar_h_separation","panel","focus","cursor","cursor_unfocused",
        "selected","selected_focus","hovered","hovered_selected","hovered_selected_focus","disabled","disabled_hovered"],
    "TabBar": TAB_SLOTS,
    "TabContainer": TAB_SLOTS + ["panel","side_margin"],
    "CheckBox": BUTTON_SLOTS + ["check_v_offset", "checkbox_checked_color", "checkbox_unchecked_color"],
    "CheckButton": BUTTON_SLOTS + ["check_v_offset", "button_checked_color", "button_unchecked_color"],
    "ProgressBar": ["background","fill","font","font_size","font_color","font_outline_color","outline_size"],
    "LineEdit": ["normal","read_only","focus","font","font_size","font_color","font_uneditable_color",
        "font_selected_color","font_placeholder_color","font_outline_color","outline_size",
        "caret_width","caret_color","minimum_character_width","selection_color",
        "clear_button_color","clear_button_color_pressed"],
    "TextEdit": ["normal","read_only","focus","font","font_size","font_color","font_readonly_color",
        "font_selected_color","font_placeholder_color","font_outline_color","outline_size",
        "caret_width","caret_color","selection_color","line_spacing","current_line_color"],
    "HSlider": SLIDER_SLOTS,
    "VSlider": SLIDER_SLOTS,
    "HScrollBar": SCROLLBAR_SLOTS,
    "VScrollBar": SCROLLBAR_SLOTS,
    "ScrollContainer": ["panel","focus","scrollbar_h_separation","scrollbar_v_separation"],
    "Panel": ["panel"],
    "PanelContainer": ["panel"],
    "HBoxContainer": ["separation"],
    "GridContainer": ["h_separation","v_separation"],
    "SplitContainer": SPLIT_SLOTS,
    "HSplitContainer": SPLIT_SLOTS,
    "VSplitContainer": SPLIT_SLOTS,
    "FoldableContainer": ["font","font_size","font_color","hover_font_color","collapsed_font_color",
        "font_outline_color","outline_size","h_separation","icon_max_width","panel","title_panel",
        "title_hover_panel","title_collapsed_panel","title_collapsed_hover_panel","focus"],
    "FlowContainer": ["h_separation","v_separation"],
    "HFlowContainer": ["h_separation","v_separation"],
    "VFlowContainer": ["h_separation","v_separation"],
    "HSeparator": ["separation","separator"],
    "VSeparator": ["separation","separator"],
    "MarginContainer": ["margin_left","margin_top","margin_right","margin_bottom"],
    "VBoxContainer": ["separation"]
}
const RICH_NAMES={"normal_font":"font","normal_font_size":"font_size",
    "default_color":"font_color","line_separation":"line_spacing","paragraph_separation":"paragraph_spacing"}
var themes={}

func _color(c):
    return [c.r, c.g, c.b, c.a]

func _style_spec(reader,value,loc,report=true):
    if not (value is StyleBoxFlat or value is StyleBoxEmpty or value is StyleBoxLine or value is StyleBoxTexture) or value.get_script():
        if report: reader.problem(loc,"expected a native flat, empty, line or texture style box")
        return {}
    var style={"content":[]}
    var spec={"kind":value.get_class(),"dependencies":[],"local":value.resource_local_to_scene,"style":style}
    for side in 4:
        style.content.append(value.get_content_margin(side))
    if value is StyleBoxEmpty:
        return spec
    if value is StyleBoxLine:
        style.color=_color(value.color)
        style.vertical=value.vertical
        style.thickness=value.thickness
        style.begin=value.grow_begin
        style.end=value.grow_end
        return spec
    if value is StyleBoxTexture:
        spec.texture=null
        if value.texture!=null:
            var texture=reader.value(value.texture,loc+".texture")
            if texture==null or not texture.has("path"):
                if report: reader.problem(loc,"expected a linked texture")
                return {}
            spec.texture=texture
            spec.dependencies.append(texture.path)
        var region=value.region_rect
        style.region=[region.position.x,region.position.y,region.size.x,region.size.y]
        style.center=value.draw_center
        style.tint=_color(value.modulate_color)
        style.horizontal=value.axis_stretch_horizontal
        style.vertical=value.axis_stretch_vertical
        style.slice=[]
        style.expand=[]
        for side in 4:
            style.slice.append(value.get_texture_margin(side))
            style.expand.append(value.get_expand_margin(side))
        return spec
    if value.skew != Vector2.ZERO or value.shadow_size != 0 or value.anti_aliasing_size != 1.0 or value.border_blend:
        if report: reader.problem(loc,"unsupported StyleBoxFlat shadow, skew, border blend or antialiasing width")
        return {}
    style.fill=_color(value.bg_color)
    style.edge=_color(value.border_color)
    style.center=value.draw_center
    style.detail=value.corner_detail
    style.smooth=value.anti_aliasing
    style.corners=[]
    style.widths=[]
    style.expand=[]
    for side in 4:
        style.corners.append(value.get_corner_radius(side))
        style.widths.append(value.get_border_width(side))
        style.expand.append(value.get_expand_margin(side))
    if style.corners.max()>1024 or style.widths.max()>1024 or style.corners.min()<0 or style.widths.min()<0:
        if report: reader.problem(loc,"StyleBoxFlat corner radius and border width must be in 0..1024")
        return {}
    return spec

func _box(reader,item,value,loc,name,inherited):
    var spec=_style_spec(reader,value,loc)
    if spec.is_empty():
        return {}
    # Preserve authored identity for the optional mutable style resource pass.
    # Static-only games keep the compact margins/paint record below.
    if not item.has("styleBoxes"):
        item.styleBoxes={}
    if not item.styleBoxes.has(name):
        item.styleBoxes[name]={}
    var layer="inherited" if inherited else "local"
    if not item.styleBoxes[name].has(layer):
        item.styleBoxes[name][layer]={"path":value.resource_path,"spec":spec}
    var result={"margins":[]}
    for side in 4:
        result.margins.append(value.get_margin(side))
    if value is StyleBoxEmpty or value is StyleBoxLine or value is StyleBoxTexture:
        return result
    var style=spec.style
    if style.widths.max()>0:
        if style.widths.min()==style.widths.max():
            result.border=style.widths[0]
        else:
            result.widths=style.widths
        result.edge=style.edge
    if style.expand.count(0.0)!=4:
        result.expand=style.expand
    if style.center:
        result.color=style.fill
    if style.center or style.widths.max()>0:
        if style.corners.min()==style.corners.max():
            result.radius=style.corners[0]
        else:
            result.corners=style.corners
        if style.corners.max() and style.detail!=8:
            result.detail=style.detail
        result.smooth=style.smooth
    return result

func _font(reader, value, loc):
    if not (value is FontFile) or value.get_script() or value.resource_local_to_scene or not value.fallbacks.is_empty():
        reader.problem(loc,"expected a project-local FontFile without scripts or fallback chains")
        return {}
    var path = value.resource_path
    if not path.begins_with("res://") or path.get_extension().to_lower() not in ["ttf","otf","woff","woff2"]:
        reader.problem(loc,"expected res:// TTF, OTF, WOFF or WOFF2")
        return {}
    if value.fixed_size or value.multichannel_signed_distance_field or value.generate_mipmaps or value.oversampling not in [0.0,1.0] or value.antialiasing == TextServer.FONT_ANTIALIASING_LCD or not value.opentype_feature_overrides.is_empty():
        reader.problem(loc,"fixed, MSDF, mipmapped, oversampled, LCD or customized OpenType font")
        return {}
    return {"path":path, "settings":{
        "antialiasing":value.antialiasing, "hinting":value.hinting,
        "force_autohinter":value.force_autohinter, "subpixel_positioning":value.subpixel_positioning,
        "keep_rounding_remainders":value.keep_rounding_remainders,
        "disable_embedded_bitmaps":value.disable_embedded_bitmaps
    }}

func _inherit(reader,item,kind,theme,loc):
    for key in SUPPORTED[kind]:
        var slot=RICH_NAMES.get(key,key) if kind=="RichTextLabel" else key
        var values=item.get("ui",{})
        if values.has(slot) and values.get("themeBase",{}).has(slot):
            continue
        var group=Theme.DATA_TYPE_CONSTANT
        var category="constants"
        if slot=="font" or slot.ends_with("_font"):
            group=Theme.DATA_TYPE_FONT
            category="fonts"
        elif slot=="font_size" or slot.ends_with("_font_size"):
            group=Theme.DATA_TYPE_FONT_SIZE
            category="font_sizes"
        elif slot.ends_with("_color") or slot.ends_with("_icon_modulate"):
            group=Theme.DATA_TYPE_COLOR
            category="colors"
        elif slot in ["panel","normal","pressed","disabled","hover","hover_pressed","focus","separator",
                "slider","grabber_area","grabber_area_highlight","background","fill","read_only",
                "tab_selected","tab_unselected","tab_disabled","tab_hovered","cursor","cursor_unfocused",
                "selected","selected_focus","hovered","hovered_selected","hovered_selected_focus","disabled_hovered",
                "title_button_normal","title_button_pressed","title_button_hover","up_background",
                "up_background_hovered","up_background_pressed","up_background_disabled","down_background",
                "down_background_hovered","down_background_pressed","down_background_disabled",
                "field_and_buttons_separator","up_down_buttons_separator","split_bar_background",
                "title_panel","title_hover_panel","title_collapsed_panel","title_collapsed_hover_panel"] or slot in SCROLLBAR_SLOTS:
            group=Theme.DATA_TYPE_STYLEBOX
            category="styles"
        var setting
        if theme.has_theme_item(group,key,kind):
            setting=theme.get_theme_item(group,key,kind)
        elif slot=="font_size" and theme.default_font_size>0:
            setting=theme.default_font_size
        elif slot=="font" and theme.default_font!=null:
            setting=theme.default_font
        else:
            continue
        if not values.has(slot):
            property(reader,item,"theme_override_"+category+"/"+key,setting,loc,true)
            if not item.has("inheritedThemeSlots"):
                item.inheritedThemeSlots=[]
            item.inheritedThemeSlots.append(slot)
        elif category=="styles" and setting is StyleBox and not item.get("styleBoxes",{}).get(slot,{}).has("inherited"):
            _box(reader,item,setting,loc+".theme/"+key,slot,true)
        # Keep the nearest inherited scalar even under an authored override.
        # remove_theme_*_override() must be able to reveal it later.
        if category in ["colors","font_sizes","constants"] and item.has("ui"):
            if not item.ui.has("themeBase"):
                item.ui.themeBase={}
            item.ui.themeBase[slot]=_color(setting) if typeof(setting)==TYPE_COLOR else setting

func finish_read(reader):
    if not themes.is_empty():
        for path in reader.scenes:
            var parents={}
            for item in reader.scenes[path].nodes:
                var loc=path+"#"+item.path
                var chain=parents.get(item.path.get_base_dir(),[])
                if themes.has(loc):
                    chain=[themes[loc]]+chain
                parents[item.path]=chain
                var kind=reader.effective_node_type(item,loc)
                if kind in SUPPORTED:
                    for theme in chain:
                        _inherit(reader,item,kind,theme,loc)
    var path = ProjectSettings.get_setting("gui/theme/custom_font","")
    if path == "" or path == null:
        return
    if not str(path).begins_with("res://") and not str(path).begins_with("uid://"):
        reader.problem("gui/theme/custom_font","expected a project font path or UID")
        return
    var font = _font(reader,load(path),"gui/theme/custom_font")
    reader.ui_default_font = font
    for scene in reader.scenes.values():
        for node in scene.nodes:
            if node.type not in ["Label","Button","RichTextLabel","ProgressBar","CheckBox","CheckButton","LineEdit",
                    "TabBar","TabContainer","OptionButton","ItemList","TextEdit","MenuButton","PopupMenu","Tree","LinkButton","SpinBox",
                    "ColorPicker","ColorPickerButton","FoldableContainer","AcceptDialog","ConfirmationDialog"]:
                continue
            if not node.has("ui"):
                node.ui = {}
            if not node.ui.has("font"):
                node.ui.font = font

func _theme_source(reader,value,loc):
    if value.get_script()!=null or value.resource_local_to_scene:
        return {"problem":"runtime themes must be shared native resources"}
    if value.default_font!=null:
        return {"problem":"runtime themes do not support custom font resources"}
    for group in [Theme.DATA_TYPE_FONT,Theme.DATA_TYPE_ICON,Theme.DATA_TYPE_SOUND]:
        for kind in value.get_theme_item_type_list(group):
            if not value.get_theme_item_list(group,kind).is_empty():
                return {"problem":"runtime themes support colors, constants, font sizes and native style boxes"}
    var spec={"kind":"Theme","local":false,"dependencies":[],"entries":[],"variations":[],
        "scale":value.default_base_scale,"size":value.default_font_size}
    var boxes={}
    for kind in value.get_type_list():
        var base=value.get_type_variation_base(kind)
        if not base.is_empty():
            spec.variations.append([kind,base])
    for group in [Theme.DATA_TYPE_COLOR,Theme.DATA_TYPE_CONSTANT,Theme.DATA_TYPE_FONT_SIZE,Theme.DATA_TYPE_STYLEBOX]:
        for kind in value.get_theme_item_type_list(group):
            for name in value.get_theme_item_list(group,kind):
                var item=value.get_theme_item(group,name,kind)
                if group==Theme.DATA_TYPE_COLOR:
                    item=_color(item)
                elif group==Theme.DATA_TYPE_STYLEBOX:
                    var box=_style_spec(reader,item,loc,false)
                    if box.is_empty() or box.local or not item.resource_path.begins_with("res://"):
                        return {"problem":"unsupported runtime theme style "+kind+"/"+name}
                    boxes[item.resource_path]=box
                    item=item.resource_path
                spec.entries.append([group,kind,name,item])
    spec.dependencies=boxes.keys()
    return {"path":value.resource_path,"spec":spec,"boxes":boxes}

func accepts(value):
    return value is Shortcut or value is ButtonGroup or value is FoldableGroup or value is StyleBox or value is Theme or value is LabelSettings

func _label_settings(reader,settings: LabelSettings,loc):
    var spec={"kind":"LabelSettings","dependencies":[],"local":settings.resource_local_to_scene}
    if settings.font:
        var font=reader.value(settings.font,loc+".font")
        if font==null:
            return null
        spec.dependencies.append(font.path)
    var offset=settings.shadow_offset
    var data={"line_spacing":settings.line_spacing,"paragraph_spacing":settings.paragraph_spacing,
        "font_size":settings.font_size,"font_color":_color(settings.font_color),
        "outline_size":settings.outline_size,"outline_color":_color(settings.outline_color),
        "shadow_size":settings.shadow_size,"shadow_color":_color(settings.shadow_color),
        "shadow_offset":[offset.x,offset.y],"outlines":[],"shadows":[]}
    for i in settings.stacked_outline_count:
        data.outlines.append({"size":settings.get_stacked_outline_size(i),"color":_color(settings.get_stacked_outline_color(i))})
    for i in settings.stacked_shadow_count:
        offset=settings.get_stacked_shadow_offset(i)
        data.shadows.append({"size":settings.get_stacked_shadow_outline_size(i),
            "color":_color(settings.get_stacked_shadow_color(i)),"offset":[offset.x,offset.y]})
    spec.settings=data
    return spec

func encode(reader,group,loc):
    var path=group.resource_path
    if group.get_script()!=null or not path.begins_with("res://") or (not path.contains("::") and not path.ends_with(".tres")):
        reader.problem(loc,"expected a native project-local or embedded "+group.get_class())
        return null
    if group is FoldableGroup:
        if not reader.catalog.has(path):
            if not path.contains("::"):
                reader.identity(path)
            reader.catalog[path]={"kind":"FoldableGroup","dependencies":[],"local":group.resource_local_to_scene,
                "allow_folding_all":group.allow_folding_all}
        return {"k":"FoldableGroup","path":path}
    if group is Shortcut:
        if not reader.catalog.has(path):
            var bindings=[]
            for event in group.events:
                if event!=null and event.get_script()!=null:
                    reader.problem(loc,"scripted shortcut event")
                    return null
                bindings.append(reader.encode_input_event(event) if event!=null else null)
            if not path.contains("::"):
                reader.identity(path)
            reader.catalog[path]={"kind":"Shortcut","dependencies":[],"local":group.resource_local_to_scene,
                "events":bindings,"name":group.resource_name}
        return {"k":"Shortcut","path":path}
    if group is LabelSettings:
        if not reader.catalog.has(path):
            var data=_label_settings(reader,group,loc)
            if data==null:
                return null
            if not path.contains("::"):
                reader.identity(path)
            reader.catalog[path]=data
        return {"k":"LabelSettings","path":path}
    if group is Theme:
        if not reader.catalog.has(path):
            var source=_theme_source(reader,group,loc)
            if source.has("problem"):
                reader.problem(loc,source.problem)
                return null
            if not path.contains("::"):
                reader.identity(path)
            for dependency in source.boxes:
                if not dependency.contains("::"):
                    reader.identity(dependency)
                reader.catalog[dependency]=source.boxes[dependency]
            reader.catalog[path]=source.spec
        return {"k":"Theme","path":path}
    if group is StyleBox:
        if not reader.catalog.has(path):
            if not path.contains("::"):
                reader.identity(path)
            var data=_style_spec(reader,group,loc)
            if data.is_empty():
                return null
            reader.catalog[path]=data
        return {"k":group.get_class(),"path":path}
    if not reader.catalog.has(path):
        if not path.contains("::"):
            reader.identity(path)
        reader.catalog[path]={"kind":"ButtonGroup","dependencies":[],"local":group.resource_local_to_scene,
            "allow_unpress":group.allow_unpress}
    return {"k":"ButtonGroup","path":path}

func property(reader,item,key,value,loc,inherited=false):
    if key=="theme" and value is Theme:
        if value.get_script()!=null or value.resource_local_to_scene or not ClassDB.is_parent_class(reader.effective_node_type(item,loc),"Control"):
            reader.problem(loc,"expected a shared native Control theme")
        else:
            themes[loc]=value
            item.themeSource=_theme_source(reader,value,loc)
        return true
    if item.type.is_empty() and (value is ButtonGroup or value is FoldableGroup or value is LabelSettings or value is Shortcut) and value.resource_local_to_scene:
        var ref=encode(reader,value,loc+"."+key)
        if ref!=null:
            ref.override_scene=loc.trim_suffix("#"+item.path)
            item.props.append([key,ref])
        return true
    if not key.begins_with("theme_override_"):
        return false
    var kind=reader.effective_node_type(item,loc)
    if not SUPPORTED.has(kind):
        return false
    var name = key.get_slice("/",1)
    if not name in SUPPORTED[kind]:
        reader.problem(loc+"."+key,"unsupported theme override")
        return true
    if kind == "RichTextLabel":
        name = RICH_NAMES.get(name, name)
    if not item.has("ui"):
        item.ui = {}
    var field = loc+"."+key
    if not inherited:
        var kind_name={"theme_override_colors":"color","theme_override_font_sizes":"size","theme_override_constants":"constant"}.get(key.get_slice("/",0))
        if kind_name:
            if not item.ui.has("themeKeys"):
                item.ui.themeKeys=[]
            item.ui.themeKeys.append(kind_name+":"+key.get_slice("/",1))
    match key.get_slice("/",0):
        "theme_override_fonts":
            item.ui[name] = _font(reader,value,field)
        "theme_override_font_sizes", "theme_override_constants":
            if typeof(value) != TYPE_INT:
                reader.problem(field,"integer theme setting expected")
            else:
                item.ui[name] = value
        "theme_override_colors":
            if typeof(value) != TYPE_COLOR:
                reader.problem(field,"Color expected")
            else:
                item.ui[name] = _color(value)
        "theme_override_styles":
            item.ui[name] = _box(reader,item,value,field,name,inherited)
        _:
            reader.problem(field,"unsupported category")
    return true
