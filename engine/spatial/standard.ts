import type {Material} from './resources.js'
import {shaderSource,type ShaderSource} from './shader.js'

const variants=new Map<string,ShaderSource>()
const blend=['blend_mix','blend_add','blend_sub','blend_mul','blend_premul_alpha']
const depth=['depth_draw_opaque','depth_draw_always','depth_draw_never']
const diffuse=['diffuse_burley','diffuse_lambert','diffuse_lambert_wrap','diffuse_toon']
const specular=['specular_schlick_ggx','specular_toon','specular_disabled']
const filters=['filter_nearest','filter_linear','filter_nearest_mipmap','filter_linear_mipmap',
  'filter_nearest_mipmap_anisotropic','filter_linear_mipmap_anisotropic']
function channel(source:string,slot:number){
  return slot===4?'dot('+source+'.rgb,vec3(0.33333333))':source+'.'+('rgba'[slot]??'r')
}
// Keep continuous inputs in uniforms. Editing roughness or animating UVs
// must not create a new program every frame.
export function standard(m:Material|null,sprite:boolean,shaded:boolean){
  const unlit=sprite?!shaded:m?.shading_mode===0
  const alpha=sprite?1:m?.transparency??0
  const vertex=sprite||!!m?.vertex_color_use_as_albedo
  const orm=m?.$kind==='ORMMaterial3D'&&!!m.orm_texture
  const key=[unlit,alpha,vertex,orm,m?.vertex_color_is_srgb,m?.blend_mode,m?.depth_draw_mode,m?.depth_test,
    m?.diffuse_mode,m?.specular_mode,m?.disable_ambient_light,m?.disable_fog,m?.disable_receive_shadows,
    m?.texture_filter,m?.texture_repeat,m?.emission_enabled,m?.emission_operator,m?.emission_on_uv2,
    m?.normal_enabled,!!m?.normal_texture,m?.ao_enabled,m?.ao_on_uv2,m?.ao_texture_channel,
    !!m?.roughness_texture,m?.roughness_texture_channel,!!m?.metallic_texture,m?.metallic_texture_channel,
    m?.rim_enabled,m?.backlight_enabled,m?.clearcoat_enabled,m?.cull_mode,m?.grow,m?.use_point_size,
    m?.billboard_mode,m?.billboard_keep_scale,m?.particles_anim_loop,m?.fixed_size].join()
  const old=variants.get(key)
  if(old)return old
  const modes=[blend[m?.blend_mode??0],depth[m?.depth_draw_mode??0],
    diffuse[m?.diffuse_mode??0],specular[m?.specular_mode??0]]
  if(unlit)modes.push('unshaded')
  if(m?.depth_test===1)modes.push('depth_test_inverted')
  if(m?.disable_ambient_light)modes.push('ambient_light_disabled')
  if(m?.disable_receive_shadows)modes.push('shadows_disabled')
  if(m?.disable_fog)modes.push('fog_disabled')
  if(alpha===4)modes.push('depth_prepass_alpha')
  const sampling=(filters[m?.texture_filter??3]??filters[3])+(m?.texture_repeat?',repeat_enable':'')
  let uniforms=`
    uniform vec4 albedo_color : source_color = vec4(1.0);
    uniform vec3 uv1_scale=vec3(1.0);
    uniform vec3 uv1_offset;
    uniform vec3 uv2_scale=vec3(1.0);
    uniform vec3 uv2_offset;
    uniform float metallic;
    uniform float roughness=1.0;
    uniform float metallic_specular=.5;
  `
  function texture(name:string,uv='UV',hints=''){
    uniforms+='uniform sampler2D '+name+' : '+sampling+hints+';\n'
    return 'texture('+name+','+uv+')'
  }
  let vert='UV=UV*uv1_scale.xy+uv1_offset.xy;UV2=UV2*uv2_scale.xy+uv2_offset.xy;\n'
  if(m?.grow){uniforms+='uniform float grow_amount;';vert+='VERTEX+=NORMAL*grow_amount;'}
  if(m?.use_point_size){uniforms+='uniform float point_size;';vert+='POINT_SIZE=point_size;'}
  if(m?.billboard_mode){
    const particles=m.billboard_mode===3
    if(particles){
      uniforms+='uniform int particles_anim_h_frames=1;uniform int particles_anim_v_frames=1;'
      vert+=`vec2 atlas=max(vec2(1.0),vec2(float(particles_anim_h_frames),float(particles_anim_v_frames)));
        float count=atlas.x*atlas.y;
        float frame=floor(INSTANCE_CUSTOM.z*count);
        frame=${m.particles_anim_loop?'mod(frame,count)':'clamp(frame,0.0,count-1.0)'};
        UV=(UV+vec2(mod(frame,atlas.x),floor(frame/atlas.x)))/atlas;`
    }
    vert+=`mat4 face=MAIN_CAM_INV_VIEW_MATRIX;
      face[3]=MODEL_MATRIX[3];
      ${m.billboard_mode===2?`
        vec3 up_axis=vec3(0.0,1.0,0.0);
        face[0]=vec4(normalize(cross(up_axis,MAIN_CAM_INV_VIEW_MATRIX[2].xyz)),0.0);
        face[1]=vec4(up_axis,0.0);
        face[2]=vec4(normalize(cross(MAIN_CAM_INV_VIEW_MATRIX[0].xyz,up_axis)),0.0);`:''}
      ${particles?`float c=cos(INSTANCE_CUSTOM.x),s=sin(INSTANCE_CUSTOM.x);
        vec4 x=face[0],y=face[1];face[0]=c*x+s*y;face[1]=c*y-s*x;`:''}
      ${m.billboard_keep_scale||particles?'for(int i=0;i<3;i++)face[i]*=length(MODEL_MATRIX[i].xyz);':''}
      MODELVIEW_MATRIX=VIEW_MATRIX*face;`
  }
  if(m?.fixed_size)vert+=`
    float scale=PROJECTION_MATRIX[3].w==0.0?-MODELVIEW_MATRIX[3].z:abs(1.0/PROJECTION_MATRIX[1].y);
    for(int i=0;i<3;i++)MODELVIEW_MATRIX[i]*=scale;`
  let body='vec4 base_color=albedo_color*'+texture('albedo_texture',m?.use_point_size?'POINT_COORD':'UV',',source_color')+';\n'
  if(vertex)body+=m?.vertex_color_is_srgb?
    'base_color*=vec4(pow(max(COLOR.rgb,vec3(0.0)),vec3(2.2)),COLOR.a);':'base_color*=COLOR;'
  body+='ALBEDO=base_color.rgb;'
  if(alpha)body+='ALPHA=base_color.a;'
  if(alpha===2){
    uniforms+='uniform float alpha_scissor_threshold=.5;'
    body+='ALPHA_SCISSOR_THRESHOLD=alpha_scissor_threshold;'
  }else if(alpha===3){
    uniforms+='uniform float alpha_hash_scale=1.0;'
    body+='ALPHA_HASH_SCALE=alpha_hash_scale;'
  }
  if(m?.emission_enabled){
    uniforms+='uniform vec4 emission : source_color;uniform float emission_energy_multiplier;'
    const map=texture('emission_texture',m.emission_on_uv2?'UV2':'UV',',source_color,hint_default_black')
    body+='EMISSION=(emission.rgb'+(m.emission_operator?'*':'+')+map+'.rgb)*emission_energy_multiplier;'
  }
  if(!unlit){
    if(m?.cull_mode===2)body+='if(!FRONT_FACING){NORMAL=-NORMAL;BINORMAL=-BINORMAL;TANGENT=-TANGENT;}'
    if(orm)body+='vec3 orm='+texture('orm_texture')+'.rgb;ROUGHNESS=orm.g;METALLIC=orm.b;'
    else{
      const metal=m?.metallic_texture?channel(texture('metallic_texture'),m.metallic_texture_channel):'1.0'
      const rough=m?.roughness_texture?channel(texture('roughness_texture'),m.roughness_texture_channel):'1.0'
      body+='METALLIC=metallic*'+metal+';ROUGHNESS=roughness*'+rough+';SPECULAR=metallic_specular;'
    }
    if(m?.normal_enabled&&m.normal_texture){
      uniforms+='uniform float normal_scale;'
      body+='NORMAL_MAP='+texture('normal_texture')+'.rgb;NORMAL_MAP_DEPTH=normal_scale;'
    }
    if(m?.ao_enabled){
      uniforms+='uniform float ao_light_affect;'
      const ao=orm?'orm.r':channel(texture('ao_texture',m.ao_on_uv2?'UV2':'UV'),m.ao_texture_channel)
      body+='AO='+ao+';AO_LIGHT_AFFECT=ao_light_affect;'
    }
    if(m?.rim_enabled){
      uniforms+='uniform float rim;uniform float rim_tint;'
      body+='vec2 edge='+texture('rim_texture')+'.rg;RIM=rim*edge.x;RIM_TINT=rim_tint*edge.y;'
    }
    if(m?.backlight_enabled){
      uniforms+='uniform vec4 backlight : source_color;'
      body+='BACKLIGHT=backlight.rgb+'+texture('backlight_texture','UV',',source_color,hint_default_black')+'.rgb;'
    }
    if(m?.clearcoat_enabled){
      uniforms+='uniform float clearcoat;uniform float clearcoat_roughness;'
      body+='vec2 coat='+texture('clearcoat_texture')+'.rg;CLEARCOAT=clearcoat*coat.x;CLEARCOAT_ROUGHNESS=clearcoat_roughness*coat.y;'
    }
  }
  const shader=shaderSource(`shader_type spatial;
    render_mode ${modes.join(',')};
    ${uniforms}
    void vertex(){${vert}}
    void fragment(){${body}}`)
  variants.set(key,shader)
  return shader
}
