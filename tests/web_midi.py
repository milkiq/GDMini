"""MIDI events, input phases, optional Web MIDI host and mini-game stripping."""
import argparse
from pathlib import Path
import os
import shutil
import subprocess
import tempfile

from p5_shared import HOME, TESTS, compare, oracle, replay
from cli import project_build
from source import toolcheck
from web_gestures import PROBE as NATIVE, DRIVER
from web_sensors import SCENE

SCRIPT = '''extends Node
var rows := []
var source: InputEventMIDI

func _ready():
    if OS.has_feature("web"):
        OS.open_midi_inputs()

func sample(label: String, ev: InputEventMIDI):
    rows.append([label, source == ev, ev.get_class(), ev.device, ev.channel, ev.message, ev.pitch,
        ev.velocity, ev.instrument, ev.pressure, ev.controller_number, ev.controller_value,
        ev.is_pressed(), ev.is_released(), ev.is_echo(), ev.is_action_type(), ev.as_text()])

func _input(event: InputEvent):
    if event is InputEventMIDI:
        var midi := event as InputEventMIDI
        sample("input", midi)
        if midi.device == 1 and midi.message == MIDI_MESSAGE_CONTROL_CHANGE and midi.channel == 5:
            if midi.controller_number == 71 and midi.controller_value == 49:
                var names := OS.get_connected_midi_inputs()
                if names.size() == 2 and names[1] == "Controller":
                    OS.close_midi_inputs()

func _unhandled_input(event: InputEvent):
    if event is InputEventMIDI:
        sample("unhandled", event as InputEventMIDI)

func exercise():
    Input.use_accumulated_input = true
    source = InputEventMIDI.new()
    sample("default", source)
    source.set_channel(7)
    source.set_device(4)
    source.set_message(MIDI_MESSAGE_PITCH_BEND)
    source.set_pitch(12345)
    source.set_velocity(111)
    source.set_pressure(90)
    source.set_controller_number(9)
    source.set_controller_value(51)
    source.set_instrument(45)
    rows.append([source.get_channel(), source.get_device(), source.get_message(), source.get_pitch(),
        source.get_velocity(), source.get_pressure(), source.get_controller_number(),
        source.get_controller_value(), source.get_instrument(), source.is_match(source), source.accumulate(source)])
    sample("local", source.xformed_by(Transform2D.IDENTITY) as InputEventMIDI)
    get_viewport().push_input(source, true)
    source.channel = 0
    source.message = MIDI_MESSAGE_TIMING_CLOCK
    Input.parse_input_event(source)
    Input.flush_buffered_events()
    return rows
'''


def fixture(project):
    project.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot',project)
    (project / 'main.tscn').write_text(SCENE,'utf8')
    (project / 'main.gd').write_text(SCRIPT,'utf8')


def run(work,chrome):
    project=work/'source'
    fixture(project)
    expected=oracle(project,NATIVE)
    for phase in ('input','unhandled'):
        assert sum(row[0]==phase for row in expected)==2,expected
    for renderer in ('webgl2','webgl3d'):
        for target in ('module','browser','wechat'):
            dest=work/(renderer+'-'+target)
            result=project_build(project,dest,target,renderer=renderer,single_package=True)
            assert result['status']=='built',result.get('issues',result)
            assert {'midi_input','midi_devices'}<=set(result['features']),result['features']
            assert ('hosts/midi.mjs' in result['modules'])==(target=='browser'),result['modules']
            if target=='module':
                compare(replay(dest/'payload/game.mjs',DRIVER),expected,renderer)
            if target=='wechat':
                scripts=list((dest/'payload').rglob('*.js'))
                assert scripts and all(b'requestMIDIAccess' not in file.read_bytes() for file in scripts)
        print('PASS',renderer,len(expected),'MIDI rows, input phases, module/browser/mini selection')
    if chrome:
        subprocess.run(['node',TESTS/'web-midi-browser.cjs',work],cwd=HOME,check=True,timeout=55)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--chrome',action='store_true')
    args=parser.parse_args()
    toolcheck()
    (HOME/'.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=HOME/'.work',prefix='web-midi-') as folder:
        os.environ['GDMINI_TEMP']=folder
        run(Path(folder),args.chrome)
