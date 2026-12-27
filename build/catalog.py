"""Build-time codecs for typed resources. Only SDK-owned modules are importable."""
from importlib import import_module
from source import check

# Resource and node codecs may share validations but never instantiate a game.
UI_NODES=('Label','RichTextLabel','TextureRect','Button','TextureButton','Panel','PanelContainer',
          'HBoxContainer','VBoxContainer','MarginContainer')
RESOURCE_CODECS={'AtlasTexture':'sprites','SpriteFrames':'sprites','TileSet':'tiles','CircleShape2D':'physics'}
RESOURCE_CODECS.update(dict.fromkeys(('Animation','AnimationLibrary'),'animations'))
RESOURCE_CODECS['AnimationNodeBlendTree']='blend_tree'
AUDIO_TYPES=('AudioStreamWAV','AudioStreamMP3','AudioStreamOggVorbis','AudioStreamInteractive')
RESOURCE_CODECS.update(dict.fromkeys(AUDIO_TYPES,'audio'))
RESOURCE_CODECS['CanvasItemMaterial']='materials'
RESOURCE_CODECS.update(dict.fromkeys(('Shader','ShaderMaterial'),'shaders'))
RESOURCE_CODECS['NavigationPolygon']='navigation'
RESOURCE_CODECS.update(dict.fromkeys(('Curve','Gradient','Curve2D'),'curves'))
RESOURCE_CODECS.update(dict.fromkeys(('CapsuleShape2D','SegmentShape2D'),'physics'))
RESOURCE_CODECS['Resource']='scripted_resource'
RESOURCE_CODECS['FontFile']='custom_draw_bindings'
RESOURCE_CODECS['Translation']='translations'
NODE_CODECS={'Sprite2D':'sprites','AnimatedSprite2D':'sprites','TileMapLayer':'tiles',
             'NavigationRegion2D':'navigation',
             'AudioStreamPlayer':'audio','AudioStreamPlayer2D':'audio',
             'CPUParticles2D':'particles',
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

def validate_node(node,raw):
    key=NODE_CODECS.get(node['type'])
    if key:
        module=import_module(key)
        module.validate_node(node,raw)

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
