// Both released builds and instrumented WebGL probes must see the same capabilities.
const fs=require('node:fs')
const path=require('node:path')
module.exports=function defines(work,plan,target,renderer,physics='planck'){
  const ids=new Set(plan.features.map(f=>f.id))
  const has=(...names)=>JSON.stringify(names.some(n=>ids.has(n)))
  const embedded=path.join(work,'report/image-urls.json')
  return {
    GDMINI_SPATIAL:JSON.stringify(renderer==='webgl3d'),
    GDMINI_IMAGES:target==='browser'&&fs.existsSync(embedded)?fs.readFileSync(embedded,'utf8'):'null',
    GDMINI_WEBGL2:JSON.stringify(renderer==='webgl2'),
    GDMINI_RAPIER:JSON.stringify(physics==='rapier'),
    GDMINI_MATERIALS:has('materials'),
    GDMINI_GRADIENT_TEXTURE:has('gradient_texture'),
    GDMINI_VISIBILITY:has('visibility'),
    GDMINI_CUSTOM_DRAW:has('custom_draw'),
    GDMINI_TRANSLATION:has('translation'),
    GDMINI_GUI_FOCUS:has('gui_focus'),
    // A module can be driven by JS after export. For fixed games retain the
    // router for all touch consumers and every observer of GUI interception.
    GDMINI_GUI_ROUTER:target==='module'?'true':has('gui_router','touch','mouse_input','event_actions','picking',
      'gui_focus','ui_button','viewports','subviewports'),
    GDMINI_UI_COLORS:target==='module'?'true':has('ui_colors'),
    GDMINI_SHADERS:has('shaders'),
    GDMINI_COLLISION_POLYGON:has('collision_polygon'),
    GDMINI_PHYSICS:has('physics'),
    GDMINI_PACKAGES:has('packages'),
    GDMINI_SCRIPT_CLASSES:has('scripts'),
    GDMINI_SCRIPT_SERVICES:has('script_services'),
    GDMINI_SCENE_TIMERS:has('scene_timers'),
    GDMINI_TWEEN_METHOD:has('tween_method'),
    GDMINI_NODE_GROUPS:has('node_groups'),
    GDMINI_NODE_DUPLICATE:has('node_duplicate'),
    GDMINI_SEGMENT_SHAPES:has('segment_shapes'),
    GDMINI_INTERPOLATION:has('physics_interpolation'),
    GDMINI_TRANSFORM_2D:has('transform_2d'),
    GDMINI_VIEWPORTS:has('viewports'),
    GDMINI_PARTICLE_MOTION:has('particle_motion'),
    GDMINI_SUBVIEWPORTS:has('subviewports','canvas_groups'),
    GDMINI_CANVAS_GROUPS:has('canvas_groups'),
    GDMINI_LINES:has('lines'),
    GDMINI_Y_SORT:has('y_sort'),
    GDMINI_MASKS:has('masks'),
    GDMINI_SCENE_BINDINGS:has('scene_bindings'),
    GDMINI_MOUSE_INPUT:has('mouse_input'),
    GDMINI_EVENT_ACTIONS:has('event_actions'),
    GDMINI_PICKING:has('picking'),
    GDMINI_AUDIO:has('audio'),
    GDMINI_USER_STORAGE:has('user_storage'),
    GDMINI_HANDHELD:JSON.stringify(Object.keys(plan.bindings??{}).some(name=>
      /^(DisplayServer\.(get_display_safe_area|screen_get_dpi)|Input\.vibrate_handheld)@/.test(name))),
    GDMINI_FONTS:has('fonts'),
    GDMINI_FILTER:has('sprite_sheet','atlas','animated','tiles','ui_texture','fonts','particle_motion'),
    GDMINI_STATIC_PROFILE:JSON.stringify(target!=='module'),
    GDMINI_ZONES:has('zones'),
    GDMINI_TOUCH_CONTROLS:has('touch_controls'),
    GDMINI_TINT:has('tint'),
    GDMINI_GAMEPAD:JSON.stringify(Object.values(plan.actions).some(a=>a.events.some(e=>['axis','pad'].includes(e.kind)))),
    GDMINI_TOUCH:has('touch'),
    GDMINI_ACTIONS:has('actions')
  }
}
