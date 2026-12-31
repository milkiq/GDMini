"""Exercise packaging diagnostics, including the retained Recorder compatibility path."""
import os
import shutil
import tempfile

from p5_shared import HOME, TESTS, Path
from cli import project_build
import source
from variant_bindings import FLAGS, check_data_call


def rejected(project, dest, renderer, code, feature=None):
    report = project_build(project, dest, 'module', renderer=renderer, single_package=True, only_check=True)
    assert any(issue['code'] == code and (feature is None or issue['feature'] == feature)
               for issue in report['issues']), report.get('issues')
    assert not (dest / 'payload/game.mjs').exists()
    print('PASS', renderer, code)


def main(work):
    for owner, methods in FLAGS.items():
        for key, index in methods.items():
            args = [None] * index
            check_data_call(owner, key, args, 'fixture')
            for allowed in ('false', dict(kind='literal', value=False)):
                check_data_call(owner, key, [*args, allowed], 'fixture')
            for bad in ('true', 'v0', dict(kind='arg', name='flag'), dict(kind='literal', value=True)):
                try:
                    check_data_call(owner, key, [*args, bad], 'fixture')
                except source.Unsupported as error:
                    assert error.issue['code'] == 'VARIANT_OBJECTS'
                else:
                    raise AssertionError((owner, key, bad))
    project = work / 'project'
    shutil.copytree(TESTS / 'web_services', project)
    script = project / 'main.gd'
    script.write_text('extends Node\nfunc unpack(value: PackedByteArray):\n    return value.decode_var(0, true)\n', 'utf8')
    for renderer in ['webgl2', 'webgl3d']:
        rejected(project, work / renderer, renderer, 'VARIANT_OBJECTS')
    previous = source.PIN.get('legacy_recorder')
    if not previous:
        print('SKIP optional old Recorder diagnostic, no previous Recorder for this host')
        return
    legacy = source.CACHE / previous['recorder_dir']
    if not legacy.is_dir():
        print('SKIP optional old Recorder diagnostic, previous toolchain absent')
        return
    script.write_text('extends Node\nvar peer := WebSocketPeer.new()\n', 'utf8')
    source.configure_tools(recorder=legacy)
    source.toolcheck()
    rejected(project, work / 'old', 'webgl2', 'RECORDER_WEBSOCKET')
    script.write_text('extends Node\nvar archive := ZIPReader.new()\n', 'utf8')
    rejected(project, work / 'old-zip', 'webgl2', 'RECORDER_MODULE', 'ZIPReader')
    # All codecs are parsed even when a project has no multiplayer nodes.
    plain = project_build(TESTS / 'switch', work / 'old-plain', 'douyin')
    assert plain['status'] == 'built', plain.get('issues')
    spatial = work / 'spatial'
    spatial.mkdir()
    (spatial / 'project.godot').write_text(
        'config_version=5\n[application]\nrun/main_scene="res://main.tscn"\n', 'utf8')
    world = '[gd_scene format=3]\n[node name="World" type="Node3D"]\n[node name="Eye" type="Camera3D" parent="."]\n'
    scene = spatial / 'main.tscn'
    scene.write_text(world, 'utf8')
    plain3d = project_build(spatial, work / 'old-plain-3d', 'module', renderer='webgl3d')
    assert plain3d['status'] == 'built', plain3d.get('issues')
    print('PASS ordinary 2D and 3D projects on the legacy Recorder')
    scene.write_text(world + '[node name="Box" type="CSGBox3D" parent="."]\n', 'utf8')
    rejected(spatial, work / 'old-csg', 'webgl3d', 'RECORDER_MODULE', 'CSGBox3D')
    scene.write_text('[gd_scene format=3]\n[sub_resource type="SceneReplicationConfig" id="Config"]\n'
                     '[node name="Root" type="Node"]\n[node name="Sync" type="MultiplayerSynchronizer" parent="."]\n'
                     'replication_config = SubResource("Config")\n', 'utf8')
    for renderer in ('webgl2', 'webgl3d'):
        rejected(spatial, work / ('old-sync-' + renderer), renderer, 'RECORDER_MODULE', 'SceneReplicationConfig')
    for kind in ('SceneReplicationConfig', 'MultiplayerSpawner', 'MultiplayerSynchronizer'):
        script.write_text(f'extends Node\nvar item := {kind}.new()\n', 'utf8')
        rejected(project, work / ('old-' + kind), 'webgl2', 'RECORDER_MODULE', kind)


if __name__ == '__main__':
    source.toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-guards-', dir=HOME / '.work') as folder:
        os.environ['GDMINI_TEMP'] = folder
        main(Path(folder))
