"""Read local audio through the common codecs and select the spatial mixer."""
import math

from audio import bus_layout, prepare, validate, validate_node
from catalog import AUDIO_EFFECT_TYPES, AUDIO_TYPES
from source import check

PLAYERS = {'AudioStreamPlayer', 'AudioStreamPlayer3D'}
AUDIO_NODES = PLAYERS | {'AudioListener3D'}
AUDIO_RESOURCES = set(AUDIO_TYPES) | set(AUDIO_EFFECT_TYPES) | {'AudioBusLayout'}


def prepare_audio(project, raw):
    # prepare() consumes embedded bytes and validates imported PCM. Keep the
    # official scene record intact for the dependency graph and repeated builds.
    catalog = {path: dict(spec) if spec['kind'] in AUDIO_RESOURCES else spec
               for path, spec in raw.get('catalog', {}).items()}
    scene = dict(raw, catalog=catalog)
    files = prepare(project, scene, None)
    for path, spec in catalog.items():
        if spec['kind'] in AUDIO_RESOURCES:
            validate(path, spec, scene, None)
    return scene, files


def _validate_player(node, scene):
    props = dict(node['props'])
    if node['type'] == 'AudioStreamPlayer3D':
        for key, value in props.items():
            if key in ('max_distance', 'unit_size', 'max_db', 'emission_angle_degrees',
                       'emission_angle_filter_attenuation_db', 'attenuation_filter_cutoff_hz',
                       'attenuation_filter_db'):
                check(type(value) in (float, int) and math.isfinite(value), 'AUDIO_VALUE', node['source'], key)
        for key, valid in (('max_distance', props.get('max_distance', 0) >= 0),
                           ('unit_size', props.get('unit_size', 10) > 0),
                           ('attenuation_model', props.get('attenuation_model', 0) in range(4)),
                           ('doppler_tracking', props.get('doppler_tracking', 0) in range(3)),
                           ('emission_angle_degrees', 0 <= props.get('emission_angle_degrees', 45) <= 90),
                           ('attenuation_filter_cutoff_hz', props.get('attenuation_filter_cutoff_hz', 5000) > 0)):
            check(valid, 'AUDIO_VALUE', node['source'], key)
        # Zero is the 3D "unlimited" sentinel. 2D requires a positive radius.
        props.pop('max_distance', None)
    validate_node(dict(node, props=list(props.items())), scene)


def audio_features(scene, scenes, config, natives, compiler):
    for spec in scenes.values():
        for node in spec['nodes']:
            if node['type'] in PLAYERS:
                _validate_player(node, scene)
            if node['type'] == 'Area3D':
                check(not dict(node['props']).get('reverb_bus_enabled'), 'AUDIO_REVERB',
                      node['source'], 'Area3D reverb sends are not supported')
    features = []
    if compiler.bindings.intersection(('@GlobalScope.db_to_linear', '@GlobalScope.linear_to_db')):
        features.append('audio_levels')
    calls = {key.rpartition('.')[2] for key in compiler.bindings}
    calls.update(name for _, name in compiler.value_calls)
    # Look through recorded game calls only. Reader helpers also use
    # instantiate_playback/mix_audio to recover embedded QOA samples.
    streams = natives.intersection(AUDIO_TYPES)
    devices = natives.intersection(PLAYERS) or streams
    if devices:
        features.append('audio')
    if natives.intersection({'AudioStreamPlayer3D', 'AudioListener3D'}):
        features.append('audio3d')
        pan = config.get('panning_strength_3d', .5)
        check(type(pan) in (int, float) and math.isfinite(pan) and pan >= 0,
              'AUDIO_PAN', 'project.godot', 'audio/general/3d_panning_strength')
    else:
        config.pop('panning_strength_3d', None)
    if streams.intersection({'AudioStreamOggVorbis', 'AudioStreamMP3', 'AudioStreamInteractive'}):
        features.append('compressed_audio')
    for name, feature in (('AudioStreamGenerator', 'audio_generator'), ('AudioStreamPolyphonic', 'audio_polyphonic'),
                          ('AudioStreamSynchronized', 'audio_synchronized'), ('AudioStreamRandomizer', 'audio_randomizer'),
                          ('AudioStreamPlaylist', 'audio_playlist'),
                          ('AudioStreamInteractive', 'interactive_music'), ('AudioBusLayout', 'audio_layout')):
        if name in natives:
            features.append(feature)
    mix = calls.intersection({'mix_audio', 'begin_resample'})
    if devices and (mix or calls.intersection({'instantiate_playback', 'get_stream_playback'}) or
                    streams.difference({'AudioStreamWAV', 'AudioStreamMP3', 'AudioStreamOggVorbis'})):
        features.append('audio_playback')
    if devices and mix:
        features.append('audio_mix')
    if 'AudioServer' in compiler.singletons or devices or natives.intersection(AUDIO_RESOURCES):
        if scene.get('audioBuses'):
            config['audio_buses'] = bus_layout(scene['audioBuses'], 'audio/buses/default_bus_layout')
        effects = natives.intersection(AUDIO_EFFECT_TYPES)
        layouts = [config.get('audio_buses', ())]
        layouts.extend(resource.get('buses', ()) for resource in scene.get('catalog', {}).values())
        effects.update(slot['effect']['kind'] for layout in layouts for bus in layout for slot in bus.get('effects') or ())
        instances = 'get_bus_effect_instance' in calls or 'AudioEffectInstance' in natives
        if 'AudioEffectSpectrumAnalyzerInstance' in natives:
            effects.add('AudioEffectSpectrumAnalyzer')
        for name, feature in (('AudioEffectCapture', 'audio_capture'), ('AudioEffectReverb', 'audio_reverb'),
                              ('AudioEffectSpectrumAnalyzer', 'audio_spectrum')):
            if name in effects:
                features.append(feature)
                instances = True
        if instances:
            features.append('audio_effect_instances')
        if effects or instances:
            features.append('audio_effects')
        if ('AudioServer' in compiler.singletons or 'audio_buses' in config or
                'audio_effects' in features or 'audio_layout' in features):
            features.append('audio_server')
    return features
