extends RefCounted

# Theme overrides are compilation inputs. They never become first-class
# resource factories or place a source font in the runtime catalog.
const SUPPORTED = {
    "Label": ["font", "font_size", "font_color", "line_spacing", "paragraph_spacing",
        "font_outline_color", "outline_size", "font_shadow_color",
        "shadow_offset_x", "shadow_offset_y", "shadow_outline_size"],
    "RichTextLabel": ["normal_font", "normal_font_size", "default_color", "line_separation",
        "font_outline_color", "outline_size", "font_shadow_color",
        "shadow_offset_x", "shadow_offset_y", "shadow_outline_size",
        "text_highlight_h_padding", "text_highlight_v_padding"],
    "Button": ["font", "font_size", "font_color", "font_pressed_color", "font_disabled_color",
        "font_hover_color", "font_outline_color", "outline_size", "normal", "pressed", "disabled", "hover", "focus"],
    "Panel": ["panel"],
    "PanelContainer": ["panel"],
    "HBoxContainer": ["separation"],
    "MarginContainer": ["margin_left","margin_top","margin_right","margin_bottom"],
    "VBoxContainer": ["separation"]
}
const RICH_NAMES={"normal_font":"font","normal_font_size":"font_size",
    "default_color":"font_color","line_separation":"line_spacing"}
var themes={}

func _color(c):
    return [c.r, c.g, c.b, c.a]

func _box(reader, value, loc):
    if not (value is StyleBoxFlat or value is StyleBoxEmpty) or value.get_script() or value.resource_local_to_scene:
        reader.problem(loc,"expected an unmodified StyleBoxEmpty or StyleBoxFlat")
        return {}
    var result = {"margins":[]}
    for side in [SIDE_LEFT,SIDE_TOP,SIDE_RIGHT,SIDE_BOTTOM]:
        result.margins.append(value.get_margin(side))
    if value is StyleBoxEmpty:
        return result
    var radius = value.get_corner_radius(CORNER_TOP_LEFT)
    var border = value.get_border_width(SIDE_LEFT)
    for side in [SIDE_LEFT,SIDE_TOP,SIDE_RIGHT,SIDE_BOTTOM]:
        if value.get_border_width(side) != border or value.get_expand_margin(side) != 0.0 or value.get_corner_radius(side) != radius:
            reader.problem(loc,"unequal corners, unequal borders or expanded StyleBoxFlat")
            return {}
    if value.skew != Vector2.ZERO or value.shadow_size != 0 or radius > 32 or (radius and value.anti_aliasing_size != 1.0):
        reader.problem(loc,"unsupported StyleBoxFlat shadow, skew, corner or antialiasing")
        return {}
    if border:
        if value.border_blend or border > 256:
            reader.problem(loc,"blended or oversized StyleBoxFlat border")
            return {}
        result.border = border
        result.edge = _color(value.border_color)
    if value.draw_center:
        result.color = _color(value.bg_color)
    if value.draw_center or border:
        result.radius = radius
        if radius and value.corner_detail != 8:result.detail = value.corner_detail
        result.smooth = value.anti_aliasing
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

func _nine_patch(reader, item, value, loc):
    if value.get_script() or value.resource_local_to_scene or value.texture == null:
        reader.problem(loc,"expected a shared StyleBoxTexture with a texture")
        return {}
    if value.axis_stretch_horizontal != StyleBoxTexture.AXIS_STRETCH_MODE_STRETCH or value.axis_stretch_vertical != StyleBoxTexture.AXIS_STRETCH_MODE_STRETCH:
        reader.problem(loc,"StyleBoxTexture requires stretched axes")
        return {}
    var texture = reader.value(value.texture,loc+".texture")
    if texture == null:
        return {}
    var region = value.region_rect
    if not region.has_area():
        region = Rect2(Vector2.ZERO,value.texture.get_size())
    var result = {"margins":[], "slice":[], "region":[region.position.x,region.position.y,region.size.x,region.size.y],
        "center":value.draw_center, "tint":_color(value.modulate_color)}
    for side in [SIDE_LEFT,SIDE_TOP,SIDE_RIGHT,SIDE_BOTTOM]:
        if value.get_expand_margin(side) != 0.0:
            reader.problem(loc,"expanded StyleBoxTexture")
        result.margins.append(value.get_margin(side))
        result.slice.append(value.get_texture_margin(side))
    item.props.append(["gdmini_panel_texture",texture])
    return result

func _inherit(reader,item,kind,theme,loc):
    for key in SUPPORTED[kind]:
        var slot=RICH_NAMES.get(key,key) if kind=="RichTextLabel" else key
        if item.get("ui",{}).has(slot):
            continue
        var group=Theme.DATA_TYPE_CONSTANT
        var category="constants"
        if slot=="font":
            group=Theme.DATA_TYPE_FONT
            category="fonts"
        elif slot=="font_size":
            group=Theme.DATA_TYPE_FONT_SIZE
            category="font_sizes"
        elif slot.ends_with("_color"):
            group=Theme.DATA_TYPE_COLOR
            category="colors"
        elif slot in ["panel","normal","pressed","disabled","hover","focus"]:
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
        property(reader,item,"theme_override_"+category+"/"+key,setting,loc)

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
            if node.type not in ["Label","Button","RichTextLabel"]:
                continue
            if not node.has("ui"):
                node.ui = {}
            if not node.ui.has("font"):
                node.ui.font = font

func property(reader,item,key,value,loc):
    if key=="theme" and value is Theme:
        if value.get_script()!=null or value.resource_local_to_scene or not ClassDB.is_parent_class(reader.effective_node_type(item,loc),"Control"):
            reader.problem(loc,"expected a shared native Control theme")
        else:
            themes[loc]=value
        return true
    if item.type == "TextureButton" and key == "texture_click_mask" and value != null:
        if not value is BitMap or value.get_script() or value.resource_local_to_scene:
            reader.problem(loc,"expected a static BitMap")
        else:
            var size = value.get_size()
            item.props.append(["gdmini_mask",{"k":"Data","v":[size.x,size.y,value.get("data").data.hex_encode()]}])
        return true
    if not key.begins_with("theme_override_"):
        return false
    var kind=reader.effective_node_type(item,loc)
    if not SUPPORTED.has(kind):
        return false
    var name = key.get_slice("/",1)
    # No bold/italic/mono runs exist in the accepted RichText markup. These
    # inactive role sizes must not replace the normal font or create atlases.
    if kind=="RichTextLabel" and key.begins_with("theme_override_font_sizes/") and name in [
        "bold_italics_font_size","italics_font_size","bold_font_size","mono_font_size"]:
        return true
    if not name in SUPPORTED[kind]:
        reader.problem(loc+"."+key,"unsupported theme override")
        return true
    if kind == "RichTextLabel":
        name = RICH_NAMES.get(name, name)
    if not item.has("ui"):
        item.ui = {}
    var field = loc+"."+key
    match key.get_slice("/",0):
        "theme_override_fonts":
            item.ui.font = _font(reader,value,field)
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
            if value is StyleBoxTexture and name == "panel":
                item.ui[name] = _nine_patch(reader,item,value,field)
            else:
                item.ui[name] = _box(reader,value,field)
        _:
            reader.problem(field,"unsupported category")
    return true
