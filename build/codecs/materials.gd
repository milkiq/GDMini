extends RefCounted

func accepts(v) -> bool:
    return v is Material

func encode(reader, v, loc):
    if not (v is CanvasItemMaterial):
        reader.problem(loc, "unsupported material " + v.get_class())
        return null
    var path = v.resource_path
    if v.resource_local_to_scene or v.get_script() != null or not path.begins_with("res://") or (not path.contains("::") and not path.ends_with(".tres")):
        reader.problem(loc, "expected a shared, unscripted, project-local .tres or embedded CanvasItemMaterial")
        return null
    if v.blend_mode not in [CanvasItemMaterial.BLEND_MODE_MIX, CanvasItemMaterial.BLEND_MODE_ADD]:
        reader.problem(loc, "CanvasItemMaterial.blend_mode requires MIX or ADD")
        return null
    if v.light_mode not in [CanvasItemMaterial.LIGHT_MODE_NORMAL,CanvasItemMaterial.LIGHT_MODE_UNSHADED,CanvasItemMaterial.LIGHT_MODE_LIGHT_ONLY] or v.next_pass != null or v.render_priority != 0:
        reader.problem(loc, "CanvasItemMaterial requires a valid light mode, no next pass or priority")
        return null
    if v.particles_animation and (v.particles_anim_h_frames < 1 or v.particles_anim_v_frames < 1):
        reader.problem(loc, "CanvasItemMaterial requires positive particle frame counts")
        return null
    if not reader.catalog.has(path):
        if not path.contains("::"):
            reader.identity(path)
        reader.catalog[path] = {"kind":"CanvasItemMaterial", "dependencies":[], "blend_mode":v.blend_mode}
        if v.light_mode != 0:
            reader.catalog[path].light_mode = v.light_mode
        if v.particles_animation:
            reader.catalog[path].sheet = [v.particles_anim_h_frames,v.particles_anim_v_frames,v.particles_anim_loop]
    return {"k":"CanvasItemMaterial", "path":path}
