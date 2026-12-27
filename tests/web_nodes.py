"""Dynamically created nodes, their default properties and runtime APIs, against Godot."""
import os
import tempfile
from web_values import Probes, HOME, Path, toolcheck

DEFAULTS = {
    'Node': 'name process_priority process_physics_priority process_mode is_inside_tree() is_node_ready()',
    'Node2D': 'position rotation skew scale visible modulate self_modulate',
    'Timer': 'wait_time process_callback one_shot autostart paused ignore_time_scale time_left is_stopped()',
    'Marker2D': 'gizmo_extents',
    'Camera2D': ('enabled anchor_mode zoom offset ignore_rotation limit_enabled limit_left limit_top limit_right '
                 'limit_bottom process_callback editor_draw_limits position_smoothing_enabled position_smoothing_speed '
                 'rotation_smoothing_enabled rotation_smoothing_speed limit_smoothed'),
    'Sprite2D': ('centered offset flip_h flip_v hframes vframes frame frame_coords region_enabled region_rect '
                 'region_filter_clip_enabled get_rect()'),
    'AnimatedSprite2D': ('animation autoplay frame frame_progress speed_scale centered offset flip_h flip_v '
                        'get_playing_speed() is_playing()'),
    'AnimationPlayer': ('autoplay assigned_animation current_animation speed_scale active root_node '
                        'callback_mode_process callback_mode_method is_playing() get_animation_list()'),
    'AnimationTree': 'active root_node callback_mode_process callback_mode_method anim_player',
    'AudioStreamPlayer2D': ('volume_db volume_linear pitch_scale playing autoplay stream_paused max_polyphony bus '
                            'max_distance attenuation panning_strength'),
    'SubViewport': 'size render_target_update_mode render_target_clear_mode physics_object_picking',
}


def nodes(p):
    for ty, fields in DEFAULTS.items():
        code = f'var obj := {ty}.new()\nvar snapshot := [' + ','.join('obj.'+f for f in fields.split()) + ']\nobj.free()'
        p.case('fresh_'+ty, [], code, ['snapshot'])
    p.case('sprite_sheet', [], '''var node := Sprite2D.new()
node.hframes = 4
node.vframes = 3
node.frame_coords = Vector2i(2, 1)
var result := [node.frame, node.frame_coords]
node.free()''', ['result'])
    p.case('dynamic_frames', [], '''var clips := SpriteFrames.new()
var sprite := AnimatedSprite2D.new()
clips.add_animation("turn")
clips.set_animation_speed("turn", 8.5)
clips.add_frame("turn", null, 0.75)
clips.add_frame("turn", null, 1.25)
sprite.sprite_frames = clips
sprite.play("turn")
sprite.set_frame_and_progress(1,0.5)
var result := [clips.get_animation_names(),clips.get_frame_count("turn"),clips.get_frame_duration("turn",1),sprite.frame,sprite.frame_progress,sprite.is_playing(),sprite.animation]
sprite.free()''', ['result'])


if __name__ == '__main__':
    toolcheck()
    probes = Probes()
    nodes(probes)
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-nodes-', dir=HOME / '.work') as tmp:
        os.environ['GDMINI_TEMP'] = tmp
        probes.run(Path(tmp), ('webgl2',))
