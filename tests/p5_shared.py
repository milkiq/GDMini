"""Isolated probes for P5. Projects and trusted drivers never enter an export together."""
from pathlib import Path
import json, subprocess, sys, tempfile
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
from source import HOME, STOCK, invoke, stage, read, save, extract
from link import link
from cli import build_payload

TESTS = HOME / 'tests'


def oracle(project, driver, args=()):
    with tempfile.TemporaryDirectory(dir=HOME / '.work') as d:
        wd = Path(d)
        src = wd / 'source'
        stage(project, src)
        invoke(STOCK, src, wd / 'editor', ['--editor', '--import'])
        (src / '__probe.gd').write_text(driver, 'utf8')
        invoke(STOCK, src, wd / 'profile', ['--script', 'res://__probe.gd', '--quit-after', '600', '--', *map(str, args)])
        return read(src / '.godot' / 'probe.json')


def replay(module, driver, args=()):
    proc = subprocess.run(['node', '--input-type=module', '-e',
        'import * as pkg from '+json.dumps(module.resolve().as_uri())+';\n'+driver, *map(str,args)],
        cwd=HOME, capture_output=True, timeout=40)
    if proc.returncode:
        raise AssertionError(proc.stderr.decode('utf8', 'replace')[-1800:])
    return json.loads(proc.stdout)


def compare(got, expected, at='$', *, tolerance=0.0):
    if isinstance(expected, dict):
        assert isinstance(got, dict) and got.keys()==expected.keys(), (at, got, expected)
        for k in expected:compare(got[k], expected[k], at+'.'+k, tolerance=tolerance)
    elif isinstance(expected, list):
        assert isinstance(got,list) and len(got)==len(expected), (at, len(got),len(expected))
        for i,(a,b) in enumerate(zip(got,expected)):compare(a,b,at+'['+str(i)+']',tolerance=tolerance)
    elif type(expected) in (int,float):
        assert type(got) in (int,float) and abs(got-expected)<=tolerance,(at,got,expected)
    else:
        assert type(got) is type(expected) and got==expected, (at, got, expected)


def compile_case(project, dest):
    dest.mkdir(parents=True, exist_ok=False)
    raw, events, issues = extract(project)
    assert not issues, issues
    save(dest/'trace.json', [raw,events])
    ir, files, issues = link(project, raw, events)
    assert not issues, issues
    build_payload(dest, 'module', ir, files)
    return dest/'payload/game.mjs', ir, raw, events
