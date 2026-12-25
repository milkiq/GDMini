"""Exercise the native input dispatcher, generated scripts and point picking."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'build'))
import source
from source import HOME, STOCK, PIN, Unsupported, invoke, stage, read, save, sha
from link import link
from cli import build_payload

TESTS = HOME/'tests'
PROJECT = TESTS/'p6_space_input'
STEPS = TESTS/'p6_space_input_steps.json'


def require(ok,*details):
    if not ok:
        raise AssertionError(details)


def export(out):
    old = source.CACHE
    try:
        source.CACHE = out
        raw, events, issues = source.extract(PROJECT)
    finally:
        source.CACHE = old
    require(not issues,issues)
    ir,files,issues = link(PROJECT,raw,events)
    require(not issues,issues)
    ids = [f['id'] for f in ir['features']]
    require({'actions','picking','mouse_input','viewports','collision_polygon','segment_shapes'}<=set(ids),ids)
    require('event_actions' in ids and set(ir['actions'])=={'ui_accept','pointer_click','all_clicks'},ir['actions'])
    require({e['logical'] for e in ir['actions']['ui_accept']['events'] if e['kind']=='key'}=={32,4194309,4194310})
    for name in ('picking','mouse_input','viewports','event_actions'):
        try:
            _,_,issues = link(PROJECT,raw,events,(name,))
        except Unsupported as ex:
            issues = [ex.issue]
        require(any(i['code']=='MODULE_DISABLED' for i in issues),name,issues)
    hashes = {}
    for target in ('module','browser','douyin'):
        dest = out/target
        dest.mkdir()
        build_payload(dest,target,ir,files)
        require('dist/picking.js' in read(dest/'report/modules.json'),target)
        hashes[target] = sha((dest/'report/generated.mjs').read_bytes())
    require(len(set(hashes.values()))==1,hashes)
    return {'features':ids,'generated':hashes}


def native(work,out):
    # Godot's dummy display updates Input state, but does not dispatch OS
    # pointer events into a Window. Exercise the full default display driver.
    src,profile = work/'src',work/'profile'
    stage(PROJECT,src)
    shutil.copyfile(TESTS/'p6_space_input_oracle.gd',src/'oracle.gd')
    shutil.copyfile(STEPS,src/'steps.json')
    invoke(STOCK,src,work/'import',['--editor','--import'])
    profile.mkdir()
    args = [STOCK,'--path',src,'--script','res://oracle.gd','--log-file',profile/'input.log',
            '--rendering-method','gl_compatibility','--audio-driver','Dummy','--verbose','--disable-vsync',
            '--position','-12000,-12000','--resolution','160x120','--fixed-fps','60','--quit-after','90']
    env = dict(os.environ,APPDATA=str(profile),LOCALAPPDATA=str(profile),GDMINI_TRACE_FILE='')
    proc = subprocess.run(args,cwd=src,env=env,capture_output=True,timeout=90,
                          creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    text = (proc.stdout+proc.stderr).decode('utf8','replace')
    (out/'native.log').write_text(text,'utf8')
    errors = [s.strip() for s in text.splitlines() if 'ERROR:' in s or 'Parse Error' in s]
    if 'platform/windows/os_windows.cpp:' in text and 'Loaded builtin CA certificates' in text:
        errors = [s for s in errors if s!='ERROR: Failed to read the root certificate store.']
    require(proc.returncode==0 and 'Godot Engine v'+PIN['editor_version'] in text and not errors,errors,text[-500:])
    shutil.copyfile(src/'.godot/input.json',out/'native.json')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path)
    out = parser.parse_args().output.resolve()
    require(not out.is_relative_to(PROJECT),out)
    out.mkdir(parents=True)
    report = {'godot':PIN['editor_version'],'export':export(out)}
    with tempfile.TemporaryDirectory(dir=out,prefix='input-') as temp:
        native(Path(temp),out)
    subprocess.run(['node',TESTS/'p6_space_input_replay.mjs',out/'module/payload/game.mjs',STEPS,out/'js.json'],
                   cwd=HOME,check=True,timeout=45)
    gold,got = read(out/'native.json'),read(out/'js.json')
    require([r['id'] for r in gold]==[r['id'] for r in read(STEPS)]==[r['id'] for r in got])
    for a,b in zip(gold,got):
        require(a==b,a,b)
    rows = {r['id']:r for r in gold}
    require(rows['tap']['clicks']==1 and rows['tap']['touches']==1)
    require(rows['extra']['clicks']==1 and rows['drag']['shape']==2 and rows['panel']['shape']==3)
    require(rows['circle']['events'][0]==['Orb','enter'] and rows['rim']['events'][0]==['Orb','exit'])
    for label in ('blocked','ignored','unpickable','mask-zero','paused','unhandled','unhandled-up'):
        require(not rows[label]['events'],label)
    require(rows['unhandled']['unhandled']==rows['resume']['unhandled']+1)
    require(rows['blocked']['unhandled']==rows['ignored']['unhandled']==rows['off']['unhandled'])
    require(rows['unsubscribed']['unhandled']==rows['unhandled-up']['unhandled']==rows['listening']['unhandled']-1)
    require(rows['physical']['held'] and rows['physical']['logical'] and rows['accept']['accept'])
    require(rows['tap']['pointer_actions']==[0,1] and rows['other-during-accept']['accept'])
    require(rows['accept']['keys']==rows['other-during-accept']['keys']==[1,1,1,0,0,1])
    require(rows['repeat']['keys']==[1,2,1,0,1,2] and rows['shift-release']['keys']==[2,3,1,2,1,3])
    report.update(status='passed',slices=len(gold),events=sum(len(r['events']) for r in gold),clicks=gold[-1]['clicks'])
    save(out/'summary.json',report)
    print(f"{report['slices']} exact input slices, {report['events']} shape events and {report['clicks']} accepted clicks")


if __name__=='__main__':
    main()
