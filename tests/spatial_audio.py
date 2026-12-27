"""Differential 3D audio test. Only synthetic, project-local PCM is used."""
import argparse
import json
import math
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory
import wave
import zipfile

TESTS = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS.parent / 'build'))
from cli import project_build
from source import HOME, STOCK, import_assets, invoke, toolcheck

WORK = HOME / '.work/spatial-audio'
PROJECT = '''config_version=5
[application]
config/name="Audio Lab"
run/main_scene="res://main.tscn"
config/features=PackedStringArray("4.8", "GL Compatibility")
[display]
window/size/viewport_width=256
window/size/viewport_height=128
[rendering]
renderer/rendering_method="gl_compatibility"
'''
LAYOUT = '''[gd_resource type="AudioBusLayout" format=3]
[resource]
bus/1/name = &"SFX"
bus/1/send = &"Master"
bus/2/name = &"Quiet"
bus/2/send = &"Master"
bus/2/volume_db = -6.0206
'''
SCENE = '''[gd_scene format=3]
[ext_resource type="Script" path="res://main.gd" id="1"]
[ext_resource type="AudioStream" path="res://tone.wav" id="2"]
[sub_resource type="AudioStreamWAV" id="Loop"]
format = 1
loop_mode = 1
loop_end = 4000
mix_rate = 44100
data = PackedByteArray({pcm})
[node name="Lab" type="Node3D"]
script = ExtResource("1")
[node name="Camera" type="Camera3D" parent="."]
current = true
[node name="Ear" type="AudioListener3D" parent="."]
scale = Vector3(2,3,4)
[node name="Mount" type="Node3D" parent="."]
position = Vector3(5,0,0)
[node name="Source" type="AudioStreamPlayer3D" parent="Mount"]
position = Vector3(5,0,0)
stream = SubResource("Loop")
bus = &"SFX"
attenuation_filter_db = 0.0
max_distance = 0.0
autoplay = true
[node name="Flat" type="AudioStreamPlayer" parent="."]
stream = ExtResource("2")
'''


def fixture(game):
    game.mkdir()
    (game / 'project.godot').write_text(PROJECT + '[audio]\ngeneral/3d_panning_strength=0.75\n', 'utf8')
    (game / 'default_bus_layout.tres').write_text(LAYOUT, 'utf8')
    pcm = b''.join(struct.pack('<h', round(8192 * math.sin(math.tau * i / 100))) for i in range(4000))
    with wave.open(str(game / 'tone.wav'), 'wb') as out:
        out.setparams((1, 2, 44100, 0, 'NONE', 'not compressed'))
        out.writeframes(pcm)
    # The imported file and embedded loop intentionally share byte-identical
    # WAV data, but not resource identity or loop metadata.
    (game / 'main.tscn').write_text(SCENE.format(pcm=','.join(map(str, pcm))), 'utf8')
    shutil.copyfile(TESTS / 'spatial_audio/main.gd', game / 'main.gd')


def reference(root, game):
    import_assets(game, root / 'profile')
    log = invoke(STOCK, game, root / 'profile', ['--script', str(TESTS / 'spatial_audio/oracle.gd'),
                                                 '--max-fps', '120', '--quit-after', '4000'])
    line = next((s for s in log.splitlines() if s.startswith('AUDIO_LAB=')), None)
    assert line, log[-2400:]
    data = json.loads(line.partition('=')[2])
    assert data[1][0][2] > .23 and data[1][1][1] > .23 and data[1][8][1] == 0, data
    (root / 'oracle.json').write_text(json.dumps(data), 'utf8')
    print('PASS Godot 4.8 AudioEffectCapture, 18 stereo peak pairs and playback state', flush=True)


def export(game, out, target, **kwargs):
    result = project_build(game, out, target, renderer='webgl3d', **kwargs)
    assert result['status'] == 'built', result['issues']
    with zipfile.ZipFile(out / 'export.zip') as package:
        assert not package.testzip()
        assert sorted(package.namelist()) == sorted(result['files'])
        assert not any(Path(f).suffix in ('.gd', '.tscn', '.tres', '.wasm') for f in package.namelist())
    return result


def run(root, chrome=False, mini=False):
    os.environ['GDMINI_TEMP'] = str(root)
    toolcheck()
    game = root / 'game'
    fixture(game)
    reference(root, game)
    for target in ['module', *(['browser'] if chrome else []), *(['wechat', 'douyin', 'taptap'] if mini else [])]:
        out = root / target
        result = export(game, out, target)
        assert {'audio', 'audio3d', 'audio_playback', 'audio_server'}.issubset(result['features']), result['features']
        modules = result['modules']
        assert not any(any(name in key for name in ('audio-mix', 'audio-generator', 'audio-streams',
                                                      'interactive-music', 'audio-effects')) for key in modules), modules
        assert len([f for f in result['files'] if f.endswith('.wav')]) == 1, result['files']
        linked = json.loads((out / 'report/linked.json').read_text('utf8'))
        assert 'embedded' not in json.dumps(linked['catalog'])
        assert linked['project']['panning_strength_3d'] == .75
        if target == 'module':
            subprocess.run(['node', TESTS / 'spatial_audio.mjs', out / 'payload/game.mjs', root / 'oracle.json'],
                           cwd=HOME, check=True)
        else:
            subprocess.run(['node', TESTS / 'spatial_audio_browser.cjs', out / 'payload', target, root / 'oracle.json'],
                           cwd=HOME, check=True, timeout=100)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--chrome', action='store_true')
    parser.add_argument('--mini', action='store_true')
    args = parser.parse_args()
    WORK.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=WORK) as folder:
        run(Path(folder), args.chrome, args.mini)
