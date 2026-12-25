"""Shape, range and resource checks for the CPUParticles2D profiles."""
import math
from source import check


def number(x):
    return type(x) in (int,float) and math.isfinite(x)


def validate_node(node,raw):
    where=node['source']
    props=dict(node['props'])
    for field in ('emitting','one_shot','use_fixed_seed','fract_delta','local_coords'):
        check(field not in props or type(props[field]) is bool,'PARTICLE_VALUE',where,field)
    for field,lo,hi in (('amount',1,2147483647),('fixed_fps',0,2147483647),
                        ('draw_order',0,1),('seed',0,4294967295),('emission_shape',0,3)):
        check(field not in props or (type(props[field]) is int and lo<=props[field]<=hi),
              'PARTICLE_VALUE',where,field)
    for field in ('lifetime','preprocess','speed_scale','spread','explosiveness','randomness',
                  'lifetime_randomness','initial_velocity_min','initial_velocity_max',
                  'scale_amount_min','scale_amount_max','emission_sphere_radius','angle_min','angle_max',
                  'angular_velocity_min','angular_velocity_max','orbit_velocity_min','orbit_velocity_max',
                  'anim_speed_min','anim_speed_max','anim_offset_min','anim_offset_max',
                  'tangential_accel_min','tangential_accel_max'):
        if field not in props:
            continue
        v=props[field]
        valid=number(v)
        if valid and field=='lifetime':
            valid=v>0
        if valid and field in ('preprocess','speed_scale','emission_sphere_radius'):
            valid=v>=0
        if valid and field in ('randomness','explosiveness','lifetime_randomness'):
            valid=0<=v<=1
        check(valid,'PARTICLE_VALUE',where,field)
    for field,kind,n in (('direction','Vector2',2),('gravity','Vector2',2),('color','Color',4),('emission_rect_extents','Vector2',2)):
        if field not in props:
            continue
        v=props[field]
        check(isinstance(v,dict) and v.get('k')==kind and len(v.get('v',()))==n and
              all(number(x) and (field!='color' or 0<=x<=1) for x in v['v']),
              'PARTICLE_VALUE',where,field)
    curve=props.get('scale_amount_curve')
    if curve is not None:
        check(isinstance(curve,dict) and curve.get('k')=='Curve' and
              raw.get('catalog',{}).get(curve.get('path'),{}).get('kind')=='Curve',
              'PARTICLE_CURVE',where,'linked scale curve required')
    texture=props.get('texture')
    if texture is not None:
        check(isinstance(texture,dict) and texture.get('k')=='Texture2D' and
              texture.get('path') in raw['textures'],'PARTICLE_TEXTURE',where,'static texture')
