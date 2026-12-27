extends RefCounted

# ParticleProcessMaterial must be handled before the generic material reader.
func accepts(v):
    return v is ParticleProcessMaterial or v is CurveTexture or v is CurveXYZTexture

func encode(reader, v, loc):
    var path = v.resource_path
    if v.resource_local_to_scene or v.get_script() != null or not path.begins_with("res://"):
        reader.problem(loc, "expected a shared, unscripted particle resource")
        return null
    var ref = {"k":v.get_class(), "path":path}
    if reader.catalog.has(path):
        return ref
    if not path.contains("::"):
        reader.identity(path)
    var spec = {"kind":v.get_class(), "dependencies":[], "props":{}}
    reader.catalog[path] = spec
    var defaults
    var fields
    if v is CurveTexture:
        defaults = CurveTexture.new()
        fields = ["width","texture_mode","curve"]
    elif v is CurveXYZTexture:
        defaults = CurveXYZTexture.new()
        fields = ["width","curve_x","curve_y","curve_z"]
    else:
        if v.emission_shape in [ParticleProcessMaterial.EMISSION_SHAPE_POINTS,ParticleProcessMaterial.EMISSION_SHAPE_DIRECTED_POINTS]:
            reader.problem(path,"GPUParticles2D point emission textures are unavailable")
            return null
        if v.turbulence_enabled or v.collision_mode != 0 or v.sub_emitter_mode != 0:
            reader.problem(path,"GPUParticles2D requires turbulence, collisions and sub-emitters to be disabled")
            return null
        if v.use_rotation_3d or v.use_rotation_velocity_3d:
            reader.problem(path,"GPUParticles2D does not implement 3D rotation")
            return null
        defaults = ParticleProcessMaterial.new()
        fields = ["lifetime_randomness","particle_flag_align_y","particle_flag_rotate_y","particle_flag_disable_z",
                  "particle_flag_damping_as_friction","particle_flag_inherit_emitter_scale","particle_flag_preserve_color",
                  "emission_shape_offset","emission_shape_scale","emission_shape","emission_sphere_radius","emission_box_extents",
                  "emission_ring_axis","emission_ring_height","emission_ring_radius","emission_ring_inner_radius",
                  "emission_ring_cone_angle","direction","spread","flatness","gravity","inherit_velocity_ratio","velocity_pivot",
                  "color","color_ramp","color_initial_ramp","alpha_curve","emission_curve","velocity_limit_curve",
                  "use_scale_3d","scale_3d_min","scale_3d_max","initial_velocity"]
        for prefix in ["angular_velocity","orbit_velocity","linear_accel","radial_accel","tangential_accel",
                       "damping","angle","scale","hue_variation","anim_speed","anim_offset","radial_velocity",
                       "directional_velocity","scale_over_velocity"]:
            fields.append_array([prefix,prefix+"_curve"])
    for key in fields:
        var field = v.get(key)
        if field == defaults.get(key):
            continue
        var entry = reader.value(field, path+"."+key)
        spec.props[key] = entry
        if entry is Dictionary and entry.has("path") and entry.path not in spec.dependencies:
            spec.dependencies.append(entry.path)
    spec.dependencies.sort()
    return ref
