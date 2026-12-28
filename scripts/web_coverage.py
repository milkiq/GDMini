"""Derive a reproducible API inventory from the pinned Godot ClassDB and the real linker.

This is a list of registered names, not a claim of behavioral equivalence.
No user project, runtime introspection, external service or editor launch required.
"""
import argparse
import io
import json
from pathlib import Path
import re
import subprocess
import sys
import tarfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'build'))
import source
from registry import Registry
from spatial import NODES, TYPES, SINGLETONS
from toolchain import verify_file

# Explicit scope keeps unsupported desktop-only services, tools and editor
# plugins out of the queue. The raw JSON still lists every registered name.
GROUPS = {
    '资源、场景与节点': ('Object RefCounted Resource Node Node2D CanvasItem SceneTree SceneTreeTimer Timer PackedScene '
                  'ResourceLoader ResourceSaver Viewport SubViewport SubViewportContainer Window SceneState ResourceUID '
                  'ResourcePreloader ResourceFormatLoader Script GDScript ClassDB'),
    '输入与交互': ('Input InputMap Shortcut InputEvent InputEventFromWindow InputEventShortcut InputEventKey '
                  'InputEventAction InputEventMouse InputEventMouseButton InputEventMouseMotion InputEventScreenTouch '
                  'InputEventScreenDrag InputEventWithModifiers InputEventJoypadMotion InputEventJoypadButton '
                  'TouchScreenButton InputEventGesture InputEventPanGesture InputEventMagnifyGesture InputEventMIDI'),
    '存档与网络': 'FileAccess DirAccess ConfigFile JSON Marshalls ZIPReader ZIPPacker HTTPClient HTTPRequest TLSOptions PacketPeer WebSocketPeer WebSocketMultiplayerPeer MultiplayerAPI MultiplayerPeer SceneMultiplayer MultiplayerSynchronizer MultiplayerSpawner SceneReplicationConfig WebRTCPeerConnection WebRTCDataChannel WebRTCMultiplayerPeer',
    '宿主与语言': ('Engine OS Time ProjectSettings DisplayServer TranslationServer Translation RandomNumberGenerator '
                  'RegEx RegExMatch JavaScriptBridge JavaScriptObject Performance TranslationDomain'),
    '二维渲染': ('Camera2D RemoteTransform2D Parallax2D VisibleOnScreenNotifier2D VisibleOnScreenEnabler2D Sprite2D '
                  'AnimatedSprite2D SpriteFrames CanvasLayer Line2D Polygon2D Image ImageTexture Texture2D AtlasTexture '
                  'Gradient GradientTexture1D GradientTexture2D Material Shader ShaderMaterial GPUParticles2D '
                  'CPUParticles2D PointLight2D DirectionalLight2D LightOccluder2D FastNoiseLite Noise NoiseTexture2D '
                  'CanvasTexture Curve AnimatedTexture PlaceholderTexture2D PortableCompressedTexture2D CanvasGroup '
                  'CanvasModulate BackBufferCopy ParallaxLayer ParallaxBackground MeshInstance2D MultiMeshInstance2D '
                  'MultiMesh Skeleton2D Bone2D Light2D OccluderPolygon2D ParticleProcessMaterial'),
    '地图与运动': ('Geometry2D TileMap TileMapLayer TileSet TileSetAtlasSource TileMapPattern TileData Curve2D Path2D '
                  'PathFollow2D NavigationAgent2D NavigationObstacle2D NavigationPolygon NavigationPathQueryParameters2D '
                  'NavigationPathQueryResult2D NavigationRegion2D NavigationServer2D AStar2D AStarGrid2D TileSetSource '
                  'TileSetScenesCollectionSource NavigationLink2D NavigationMeshSourceGeometryData2D'),
    '二维物理': ('World2D CollisionObject2D CollisionShape2D Area2D CharacterBody2D RigidBody2D StaticBody2D '
                  'AnimatableBody2D RayCast2D ShapeCast2D Shape2D PhysicsServer2D PhysicsDirectSpaceState2D '
                  'CollisionPolygon2D Joint2D PinJoint2D GrooveJoint2D DampedSpringJoint2D PhysicsBody2D CircleShape2D '
                  'SegmentShape2D SeparationRayShape2D RectangleShape2D WorldBoundaryShape2D CapsuleShape2D '
                  'ConcavePolygonShape2D ConvexPolygonShape2D'),
    '动画图': 'AnimationNode AnimationRootNode AnimationNodeSync AnimationNodeAnimation AnimationNodeAdd2 AnimationNodeAdd3 AnimationNodeBlend2 AnimationNodeBlend3 AnimationNodeBlendSpace1D AnimationNodeBlendSpace2D AnimationNodeBlendTree AnimationNodeOneShot AnimationNodeStateMachine AnimationNodeStateMachinePlayback AnimationNodeStateMachineTransition AnimationNodeSub2 AnimationNodeTimeScale AnimationNodeTimeSeek AnimationNodeTransition',
    '动画与音频': ('Tween Tweener Animation AnimationPlayer AnimationLibrary AnimationTree AnimationMixer AudioStream '
                  'AudioStreamPlayer AudioStreamPlayer2D AudioServer AudioBusLayout AudioStreamGenerator '
                  'AudioStreamGeneratorPlayback AudioStreamWAV AudioStreamMP3 AudioStreamOggVorbis AudioEffect '
                  'AudioEffectReverb AudioStreamRandomizer AudioStreamInteractive AudioStreamPlaylist '
                  'AudioStreamSynchronized AudioStreamPolyphonic AudioStreamPlaybackPolyphonic AudioListener2D '
                  'VideoStreamPlayer VideoStreamTheora AudioEffectCapture AudioEffectSpectrumAnalyzer'),
    '界面与文本': ('Control Container GridContainer ScrollContainer TabContainer TabBar BoxContainer FlowContainer '
                  'CenterContainer MarginContainer Range Slider ScrollBar ProgressBar TextureProgressBar BaseButton '
                  'Button CheckBox CheckButton MenuButton OptionButton LineEdit TextEdit RichTextLabel Label TextureRect '
                  'NinePatchRect ColorRect Panel ColorPicker ColorPickerButton Popup PopupMenu PopupPanel ItemList Tree '
                  'TreeItem Theme Font TextServer FontFile FontVariation SystemFont StyleBox StyleBoxFlat StyleBoxEmpty '
                  'StyleBoxLine StyleBoxTexture LabelSettings ButtonGroup Separator HSeparator VSeparator TextureButton '
                  'LinkButton SpinBox AspectRatioContainer HBoxContainer VBoxContainer HFlowContainer VFlowContainer '
                  'SplitContainer VSplitContainer HSplitContainer PanelContainer FoldableContainer ReferenceRect '
                  'GraphEdit AcceptDialog ConfirmationDialog FileDialog HSlider VSlider HScrollBar VScrollBar'),
}
BUILTINS = ['Vector2', 'Vector2i', 'Vector3', 'Vector3i', 'Vector4', 'Vector4i', 'Rect2', 'Rect2i',
            'Transform2D', 'Transform3D', 'Basis', 'Plane', 'AABB', 'Projection', 'Quaternion',
            'Color', 'String', 'StringName', 'NodePath', 'Array', 'PackedByteArray', 'PackedInt32Array',
            'PackedInt64Array', 'PackedFloat32Array', 'PackedFloat64Array', 'PackedStringArray',
            'PackedVector2Array', 'PackedVector3Array', 'PackedColorArray', 'PackedVector4Array',
            'Dictionary', 'Callable', 'Signal']
CATEGORIES = ('methods', 'properties', 'signals', 'builtins', 'utilities')


def names(manifests):
    result = {key: set() for key in CATEGORIES}
    for entry in manifests:
        result['utilities'].update(entry.get('utilities', {}))
        result['builtins'].update(entry.get('builtins', {}))
        for owner, shape in entry.get('types', {}).items():
            for kind, fields in [('methods', ('methods', 'statics', 'virtuals')),
                                 ('properties', ('properties', 'readonly')), ('signals', ('signals',))]:
                for field in fields:
                    result[kind].update(owner + '.' + name for name in shape.get(field, '').split())
    return result


def original(revision):
    if not re.fullmatch('[0-9a-fA-F]{7,40}', revision):
        raise ValueError('Expected a commit SHA')
    archive = subprocess.check_output(['git', '-c', 'safe.directory=' + ROOT.as_posix(), 'archive',
                                       '--format=tar', revision, 'features'], cwd=ROOT)
    with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
        return names(json.load(tar.extractfile(item)) for item in tar if item.isfile() and
                     re.fullmatch(r'features/(?:p[56]/)?[^/]+\.json', item.name))


def declared(registry, current, owner):
    """Count only the names introduced here, without inherited aliases."""
    item = {'registered': owner in registry.classes}
    spec = registry.native[owner]
    for kind in CATEGORIES[:3]:
        available = {owner + '.' + m['name'] for m in spec.get(kind, ())
                     if not m['name'].startswith('_') or m.get('is_virtual')}
        item[kind] = dict(total=len(available), linked=len(available & current[kind]),
                          missing=sorted(available - current[kind]))
    return item


def inventory(revision=None, inspect=()):
    verify_file(source.API, source.PIN['api_sha256'], 'API_VERSION')
    api = source.read(source.API)
    registry = Registry(())
    current = names(registry.features.values())
    # Compare against the loaded registry. A forgotten file or a mismatched
    # ClassDB signature must never count as working just because JSON exists.
    registered = {
        'methods': {'.'.join(pair) for pair in registry.methods.keys() | registry.static_methods.keys()},
        'properties': {k + '.' + key for k, fields in registry.attributes.items() for key in fields},
        'signals': {k + '.' + key for k, fields in registry.signals.items() for key in fields},
        'builtins': set(registry.builtins), 'utilities': set(registry.utilities)}
    if registered != current:
        raise ValueError('Manifest inventory differs from the linked API')
    report = dict(godot=source.PIN['editor_version'], api_sha256=source.PIN['api_sha256'],
                  labels='registered_names_only', registered={k: sorted(v) for k, v in current.items()},
                  selected_2d={}, builtins={}, spatial=dict(nodes=sorted(NODES), types=sorted(TYPES - NODES),
                                                           singletons=sorted(SINGLETONS)))
    if revision:
        previous = original(revision)
        report['baseline'] = revision
        report['changes'] = {k: dict(before=len(previous[k]), after=len(v),
                                     added=sorted(v - previous[k]), removed=sorted(previous[k] - v))
                             for k, v in current.items()}
    for label, group in GROUPS.items():
        report['selected_2d'][label] = {owner: declared(registry, current, owner) for owner in group.split()}
    if inspect:
        result = report['details_2d'] = {}
        for owner in inspect:
            if owner not in registry.native:
                raise ValueError('Unknown Godot class: ' + owner)
            while owner and owner not in result:
                result[owner] = declared(registry, current, owner)
                owner = registry.native[owner].get('inherits')
    for cls in api['builtin_classes']:
        owner = cls['name']
        if owner not in BUILTINS and not owner.startswith('Packed'):
            continue
        keys = {owner + '.' + m['name'] for m in cls.get('methods', [])}
        report['builtins'][owner] = dict(total=len(keys), linked=len(keys & current['builtins']),
                                         missing=sorted(keys - current['builtins']))
    all_utils = {v['name'] for v in api['utility_functions']}
    report['utilities_missing'] = sorted(all_utils - current['utilities'])
    return report


def markdown(report):
    rows = ['# Web 与小游戏 API 清单', '',
            '脚本从 Godot ' + report['godot'] + ' 的 ClassDB 读取签名，并加载导出器实际使用的功能清单。'
            '统计单位是注册名称。同名重载只计一次，属性及其访问方法分别统计。'
            '部分参数、资源格式和运行阶段仍有限制，行为验证见[兼容范围与复测方法](web-compatibility.md)。', '']
    if report.get('baseline'):
        rows += ['## 相对 `' + report['baseline'] + '` 的 2D 注册变化', '',
                 '| 类别 | 原有 | 当前 | 新增 | 移除 |', '| --- | ---: | ---: | ---: | ---: |']
        for key, label in zip(CATEGORIES, ('类方法、静态方法与虚方法', '属性', '信号', '内建类型方法', '全局函数')):
            diff = report['changes'][key]
            rows.append(f"| {label} | {diff['before']} | {diff['after']} | {len(diff['added'])} | {len(diff['removed'])} |")
    rows += ['', '## 常用类抽查', '',
             '每格为已注册数 / 所选类直接声明的名称数。筛选范围由 `scripts/web_coverage.py` 中的 GROUPS 给出。'
             '这份范围包含待实现的常用类，也保留了所选类中 Web 可能无法提供的方法。'
             '方法与属性名称的数量不代表项目支持率。','',
             '| 分组 | 类 | 方法 | 属性 | 信号 |', '| --- | ---: | ---: | ---: | ---: |']
    for label, group in report['selected_2d'].items():
        stats = [f"{sum(s['registered'] for s in group.values())} / {len(group)}"]
        for kind in CATEGORIES[:3]:
            stats.append(f"{sum(s[kind]['linked'] for s in group.values())} / {sum(s[kind]['total'] for s in group.values())}")
        rows.append('| ' + label + ' | ' + ' | '.join(stats) + ' |')
    rows += ['', '### 抽查范围内尚未登记的类', '',
             '下面只列出整类缺失的条目。部分能力依赖浏览器或桌面平台，不能直接移植到小游戏。'
             '查看已登记类还缺哪些接口，可运行 `python scripts/web_coverage.py --class Node --class AnimationTree`，'
             '输出会依次列出指定类及其基类中缺少的方法、属性和信号。', '']
    for label, group in report['selected_2d'].items():
        missing = ['`' + name + '`' for name, spec in group.items() if not spec['registered']]
        if missing:
            rows.append('- **' + label + '**　' + '、'.join(sorted(missing)))
    rows += ['', '## 内建类型', '', '| 类型 | 已注册 / 全部 | 仍缺少的方法示例 |', '| --- | ---: | --- |']
    for name, item in report['builtins'].items():
        missing = '、'.join('`'+key.split('.')[1]+'`' for key in item['missing'][:4]) or '—'
        rows.append(f"| {name} | {item['linked']} / {item['total']} | {missing} |")
    rows += ['', '## 3D 导出器', '', '3D 编译器独立处理动态调用。这里只统计可进入导出流程的类型，具体方法以对应的回放测试和分项文档为准。']
    for kind, label in [('nodes', '场景节点'), ('types', '其他原生类型'), ('singletons', '单例')]:
        items = report['spatial'][kind]
        rows += ['', f'### {label}（{len(items)}）', '', '、'.join('`'+key+'`' for key in items)]
    return '\n'.join(rows) + '\n'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--baseline', help='Optional local Git commit SHA for before/after counts')
    parser.add_argument('--out', type=Path, default=ROOT / '.work/web-api.json')
    parser.add_argument('--markdown', type=Path)
    parser.add_argument('--class', dest='classes', action='append', default=[], metavar='NAME',
                        help='List unregistered 2D members on a native class and its ancestors. Repeatable.')
    args = parser.parse_args()
    try:
        report = inventory(args.baseline, args.classes)
    except ValueError as exc:
        parser.error(str(exc))
    for path, text in [(args.out, json.dumps(report, ensure_ascii=False, indent=2)+'\n'),
                       (args.markdown, markdown(report))]:
        if path:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding='utf8', newline='\n')
    for kind, members in report['registered'].items():
        print(kind, len(members))
    for owner, detail in report.get('details_2d', {}).items():
        print(owner, 'registered' if detail['registered'] else 'not registered')
        for kind in CATEGORIES[:3]:
            row = detail[kind]
            print(' ', kind, str(row['linked']) + '/' + str(row['total']), 'missing',
                  ', '.join(name.partition('.')[2] for name in row['missing']) or '-')


if __name__ == '__main__':
    main()
