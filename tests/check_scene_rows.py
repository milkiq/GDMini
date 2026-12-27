"""Stock Godot oracle and module replay for numeric scenes."""
import json
import math
from pathlib import Path
import subprocess
import sys

TESTS = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS.parent / 'build'))
import source
from cli import build_payload
from link import link


def native(project, folder, steps=0):
    scene = folder / 'native'
    source.stage(project, scene)
    script = scene / 'main.gd'
    condition = f'\n    if tick == {steps}:' if steps else ''
    indent = '        ' if steps else '    '
    script.write_text(script.read_text('utf8') + condition +
        f'\n{indent}print("ORACLE ", JSON.stringify(reports))\n{indent}get_tree().quit()\n', 'utf8')
    log = source.invoke(source.STOCK, scene, folder / 'profile', ['--fixed-fps', '60', '--quit-after', str(steps+3)])
    rows = [json.loads(line[7:]) for line in log.splitlines() if line.startswith('ORACLE ')]
    assert len(rows) == 1, log[-1200:]
    return rows[0]


def replay(folder, steps=0):
    result = subprocess.run(['node', '--input-type=module', '-e', """
        import {pathToFileURL} from 'node:url'
        import {readFileSync} from 'node:fs'
        const path=pathToFileURL(process.argv[1])
        const api=await import(path)
        if(api.initRapier){
          const bytes=readFileSync(new URL('rapier_wasm2d_bg.wasm',path))
          await api.initRapier(async imports=>(await WebAssembly.instantiate(bytes,imports)).instance.exports)
        }
        const stage=api.instantiateScene()
        const game=api.createGame(stage)
        for(let i=0;i<Number(process.argv[2]);i++)game.tree.physicsStep()
        console.log(JSON.stringify(api.entryNode(stage).reports))
    """, folder / 'payload/game.mjs', str(steps)], capture_output=True, timeout=45)
    assert result.returncode == 0, result.stderr.decode('utf8', 'replace')[-1400:]
    return json.loads(result.stdout)


def compare(actual, expected, tolerance):
    assert len(actual) == len(expected), (len(actual), len(expected), actual[:3], expected[:3])
    count = 0
    for i, (row, reference) in enumerate(zip(actual, expected)):
        assert len(row) == len(reference), (i, row, reference)
        for a, b in zip(row, reference):
            if isinstance(b, bool):
                assert a is b, (i, row, reference)
            elif isinstance(b, (float, int)):
                assert type(a) in (int, float) and math.isclose(a, b, abs_tol=tolerance), (i, row, reference)
            else:
                assert a == b, (i, row, reference)
            count += 1
    return count


def check_scene(project, folder, tolerance=1e-5):
    expected = native(project, folder)
    raw, trace, issues = source.extract(project)
    assert not issues, issues
    ir, files, issues = link(project, raw, trace)
    assert not issues, issues
    output = folder / 'build'
    output.mkdir()
    build_payload(output, 'module', ir, files)
    actual = replay(output)
    count = compare(actual, expected, tolerance)
    return count, expected, raw, trace, ir
