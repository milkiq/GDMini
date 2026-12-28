"""ClassDB/read-only script metadata and user signals in actual game bundles."""
import os
import tempfile

from p5_shared import HOME, Path, compare, oracle, replay
from cli import project_build
from source import toolcheck
from web_input import PROJECT, SCENE
from web_key_input import PROBE, REPLAY

SCRIPT = '''extends Node

signal scored(points: int, player)
var calls := []

func record(value: int, title: String = "none") -> void:
    calls.append([value, title])

func method_args(label: String) -> int:
    return get_method_argument_count(label)

func describe() -> Array:
    var results := []
    for desc in get_signal_list():
        var arguments := []
        for arg in desc.args:
            arguments.append([arg.name, arg.type, arg.class_name, arg.usage])
        results.append([desc.name, arguments, desc.flags, desc.hash, desc.id])
    return results

func exercise(label: String) -> Array:
    var out := [has_user_signal(label), has_signal(label), has_signal("scored"), has_signal("ready")]
    add_user_signal(label, [{"name":"value", "type":TYPE_INT}, {"name":"title", "type":TYPE_STRING}])
    out.append([has_signal(label), has_user_signal(label), has_user_signal("scored")])
    out.append(describe())
    out.append(connect(label, record))
    out.append([is_connected(label, record), has_connections(label)])
    out.append(emit_signal(label, 42, "gem"))
    set_block_signals(true)
    out.append(emit_signal(label, 50, "muted"))
    set_block_signals(false)
    disconnect(label, record)
    out.append(has_connections(label))
    connect(label, record, CONNECT_ONE_SHOT)
    emit_signal(label, 17, "apple")
    emit_signal(label, 18, "ignored")
    out.append([has_connections(label), calls])
    connect(label, record)
    remove_user_signal(label)
    out.append([has_user_signal(label), has_signal(label), get_incoming_connections().size()])
    return out

func removed(label: String) -> Array:
    return [emit_signal(label, 99, "removed"), connect(label, record), is_connected(label, record),
        has_connections(label), get_signal_connection_list(label).size()]

func samples() -> Array:
    var result := [get_method_argument_count("record"),get_method_argument_count("get_node"),
        get_method_argument_count("add_child"),method_args("record"),method_args("get_signal_list"),
        method_args("missing"),has_signal("missing"),has_signal("constructor")]
    result.append(exercise("bonus"))
    add_user_signal("complete")
    result.append([has_user_signal("complete"),get_signal_list().size()])
    remove_user_signal("complete")
    result.append(describe())
    return result
'''


def verify(work, script=SCRIPT, renderers=('webgl2', 'webgl3d')):
    project = work / 'project'
    project.mkdir(parents=True)
    for name, content in [('project.godot', PROJECT), ('main.tscn', SCENE), ('main.gd', script)]:
        (project / name).write_text(content, 'utf8')
    # The negative calls deliberately ask Godot to report a missing signal.
    probe = PROBE.replace('var rows = n.samples()', '''var rows = n.samples()
    Engine.print_error_messages = false
    rows.append(n.removed("bonus"))
    Engine.print_error_messages = true''')
    expected = oracle(project, probe)
    assert expected[-1] == [2, 31, False, False, 0], expected[-1]
    assert expected[:6] == [2, 1, 3, 2, 0, 0], expected[:6]
    for renderer in renderers:
        dest = work / renderer
        result = project_build(project, dest, 'module', renderer=renderer, single_package=True)
        assert result['status'] == 'built', result.get('issues', result)
        rows = replay(dest / 'payload/game.mjs', REPLAY.replace('n.samples()', '[...n.samples(),n.removed("bonus")]'))
        compare(rows, expected, renderer)
        print('PASS', renderer, len(expected[-2]), 'signal descriptors and user signal lifecycle')
    return expected


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='member-info-', dir=HOME / '.work') as tmp:
        os.environ['GDMINI_TEMP'] = tmp
        verify(Path(tmp))
