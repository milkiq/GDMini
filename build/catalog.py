"""Build-time codecs for typed resources. Only SDK-owned modules are importable."""
from importlib import import_module
from source import check

# Resource and node codecs may share validations but never instantiate a game.
UI_NODES=('Label','RichTextLabel','TextureRect','Button','TextureButton','Panel','PanelContainer',
          'HBoxContainer','VBoxContainer','MarginContainer','CenterContainer','GridContainer',
          'SplitContainer','HSplitContainer','VSplitContainer','FoldableContainer','ReferenceRect',
          'AspectRatioContainer','FlowContainer','HFlowContainer','VFlowContainer','HSeparator','VSeparator',
          'HSlider','VSlider','ProgressBar','CheckBox','CheckButton','LineEdit','TextEdit',
          'ScrollContainer','HScrollBar','VScrollBar','TabBar','TabContainer','OptionButton','ItemList',
          'MenuButton','PopupMenu','AcceptDialog','ConfirmationDialog','Tree','ColorPicker','ColorPickerButton','LinkButton','SpinBox')
RESOURCE_CODECS={'AtlasTexture':'sprites','SpriteFrames':'sprites','TileSet':'tiles','CircleShape2D':'physics'}
RESOURCE_CODECS['TileMapPattern']='tiles'
RESOURCE_CODECS.update(dict.fromkeys(('AnimatedTexture','PlaceholderTexture2D'),'sprites'))
RESOURCE_CODECS['TileSetScenesCollectionSource']='tiles'
RESOURCE_CODECS['BitMap']='bitmap'
RESOURCE_CODECS['SceneReplicationConfig']='rpc_bindings'
RESOURCE_CODECS['ButtonGroup']='ui'
RESOURCE_CODECS['FoldableGroup']='ui'
RESOURCE_CODECS['Shortcut']='shortcuts'
RESOURCE_CODECS.update(dict.fromkeys(('StyleBoxEmpty','StyleBoxFlat','StyleBoxLine','StyleBoxTexture'),'ui_stylebox'))
RESOURCE_CODECS['Theme']='ui_theme'
RESOURCE_CODECS['LabelSettings']='ui_label_settings'
RESOURCE_CODECS.update(dict.fromkeys(('Animation','AnimationLibrary'),'animations'))
RESOURCE_CODECS.update(dict.fromkeys(('AnimationNodeBlendTree','AnimationNodeAnimation','AnimationNodeStateMachine',
                                      'AnimationNodeStateMachineTransition','AnimationNodeBlendSpace1D','AnimationNodeBlendSpace2D'),'blend_tree'))
AUDIO_TYPES=('AudioStreamWAV','AudioStreamMP3','AudioStreamOggVorbis','AudioStreamInteractive',
             'AudioStreamGenerator','AudioStreamPolyphonic','AudioStreamRandomizer','AudioStreamSynchronized','AudioStreamPlaylist')
RESOURCE_CODECS.update(dict.fromkeys(AUDIO_TYPES,'audio'))
AUDIO_EFFECT_TYPES=('AudioEffectAmplify','AudioEffectPanner','AudioEffectFilter','AudioEffectLowPassFilter',
                    'AudioEffectHighPassFilter','AudioEffectBandPassFilter','AudioEffectNotchFilter',
                    'AudioEffectLowShelfFilter','AudioEffectHighShelfFilter','AudioEffectReverb',
                    'AudioEffectCapture','AudioEffectSpectrumAnalyzer')
RESOURCE_CODECS.update(dict.fromkeys(AUDIO_EFFECT_TYPES,'audio'))
RESOURCE_CODECS['AudioBusLayout']='audio'
RESOURCE_CODECS['CanvasItemMaterial']='materials'
RESOURCE_CODECS['OccluderPolygon2D']='lights'
RESOURCE_CODECS['SkeletonModificationStack2D']='skeleton_bindings'
RESOURCE_CODECS.update(dict.fromkeys(('ParticleProcessMaterial','CurveTexture','CurveXYZTexture'),'gpu_particles'))
RESOURCE_CODECS.update(dict.fromkeys(('Shader','ShaderMaterial'),'shaders'))
RESOURCE_CODECS['NavigationPolygon']='navigation'
RESOURCE_CODECS['NavigationMeshSourceGeometryData2D']='navigation_source'
RESOURCE_CODECS.update(dict.fromkeys(('PlaneMesh','QuadMesh','ArrayMesh','MultiMesh'),'mesh2d'))
RESOURCE_CODECS.update(dict.fromkeys(('Curve','Gradient','Curve2D'),'curves'))
RESOURCE_CODECS.update(dict.fromkeys(('CapsuleShape2D','SegmentShape2D','ConvexPolygonShape2D','ConcavePolygonShape2D',
                                      'WorldBoundaryShape2D','SeparationRayShape2D','PhysicsMaterial'),'physics'))
RESOURCE_CODECS['Resource']='scripted_resource'
RESOURCE_CODECS['FontFile']='custom_draw_bindings'
RESOURCE_CODECS['Translation']='translations'
NODE_CODECS={'Sprite2D':'sprites','AnimatedSprite2D':'sprites','TileMapLayer':'tiles','TileMap':'tilemap',
             'NavigationRegion2D':'navigation',
             'NavigationLink2D':'navigation',
             'NavigationAgent2D':'navigation',
             'NavigationObstacle2D':'navigation',
             'AudioStreamPlayer':'audio','AudioStreamPlayer2D':'audio',
             'CPUParticles2D':'particles',
             'GPUParticles2D':'gpu_particles',
             **dict.fromkeys((*UI_NODES,'NinePatchRect','TextureProgressBar'),'ui')}

def prepare(project,raw,reg,events=(),package_owners=None):
    types={n.get('type') for scene in raw['scenes'].values() for n in scene['nodes']}
    files={}
    if 'NavigationRegion2D' in types:
        import_module('navigation').prepare(raw,events)
    if any(s['kind'] in AUDIO_TYPES for s in raw.get('catalog',{}).values()):
        files.update(import_module('audio').prepare(project,raw,reg))
    from ui_text import constructor_sources
    if (any(t in reg.classes and t in types for t in UI_NODES) or constructor_sources(raw,events) or
            any(s['kind']=='FontFile' for s in raw.get('catalog',{}).values())):
        ui=import_module('ui')
        files.update(ui.prepare(project,raw,reg,events,**({'package_owners':package_owners} if package_owners is not None else {})))
    for key,data in files.items():
        check(key.startswith('assets/') and '..' not in key and '\\' not in key and
              isinstance(data,bytes),'CODEC_OUTPUT',key,'expected package-local bytes')
    return files

def validate_node(node,raw,*,canvas_repeat=False):
    key=NODE_CODECS.get(node['type'])
    if key:
        module=import_module(key)
        if key=='sprites':module.validate_node(node,raw,canvas_repeat=canvas_repeat)
        else:module.validate_node(node,raw)

def validate_resources(raw,reg):
    entries=raw.get('catalog',{})
    if not entries:return
    reg.feature('resources','typed resource graph')
    active=set()
    done=set()
    def visit(path):
        if path in done:return
        check(path not in active,'RESOURCE_CYCLE',path,'recursive factory dependency')
        check(path in reg.scene_types,'MISSING_RESOURCE',path,'catalog dependency')
        if path not in entries:return
        active.add(path)
        spec=entries[path]
        kind=spec['kind']
        check(kind in RESOURCE_CODECS,'RESOURCE_TYPE',path,kind)
        reg.use(kind,path)
        for dep in spec.get('dependencies',()):
            if dep not in raw['scripts']:visit(dep)
        import_module(RESOURCE_CODECS[kind]).validate(path,spec,raw,reg)
        active.remove(path)
        done.add(path)
    for path in sorted(entries):visit(path)

def factory(path,spec,imp,q):
    return import_module(RESOURCE_CODECS[spec['kind']]).factory(path,spec,imp,q)
