"""Stock Camera2D and interpolated local transforms, with optional live framebuffer checks."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'build'))
import source
from source import HOME, PIN, STOCK, Unsupported, invoke, stage, read, save, sha
from link import link
from cli import build_payload

TESTS = HOME/'tests'
PROJECT = TESTS/'p6_space_view'
STEPS = TESTS/'p6_space_view_steps.json'


def require(value, *detail):
    if not value:
        raise AssertionError(detail)


def export(folder):
    old = source.CACHE
    try:
        source.CACHE = folder
        raw, events, issues = source.extract(PROJECT)
    finally:
        source.CACHE = old
    require(not issues, issues)
    ir, files, issues = link(PROJECT, raw, events)
    require(not issues, issues)
    features = [f['id'] for f in ir['features']]
    require({'camera', 'transform_2d', 'physics_interpolation'} <= set(features), features)
    for name in ['physics_interpolation','transform_2d']:
        try:
            _, _, issues = link(PROJECT, raw, events, (name,))
        except Unsupported as ex:
            issues = [ex.issue]
        require(any(i['code']=='MODULE_DISABLED' for i in issues), name, issues)
    hashes = {}
    for target in ('module','browser','douyin'):
        out = folder/target
        out.mkdir()
        build_payload(out, target, ir, files)
        hashes[target] = sha((out/'report/generated.mjs').read_bytes())
    require(len(set(hashes.values())) == 1, hashes)
    return {'features':features, 'generated':hashes}


def compare(a, b, path=''):
    if isinstance(a,dict):
        require(a.keys()==b.keys(),path,a.keys(),b.keys())
        return max(compare(x,b[k],path+'/'+k) for k,x in a.items())
    if isinstance(a,list):
        require(len(a)==len(b),path,len(a),len(b))
        return max(compare(x,y,path+'/'+str(i)) for i,(x,y) in enumerate(zip(a,b)))
    if type(a) in (float,int):
        err = abs(a-b)
        require(err < 4e-5,path,a,b)
        return err
    require(a==b,path,a,b)
    return 0


def play(work, output, fps):
    src = work/'src'
    evidence = src/'.godot/observation.json'
    if evidence.exists():
        evidence.unlink()
    invoke(STOCK,src,work/'user',['--script','res://oracle.gd','--fixed-fps',str(fps),'--quit-after','180'])
    native, js = (output/f'{tag}-{fps}.json' for tag in ('native','js'))
    shutil.copyfile(evidence,native)
    subprocess.run(['node', TESTS/'p6_space_view_replay.mjs',output/'module/payload/game.mjs',STEPS,str(fps),js],
                   cwd=HOME,check=True,timeout=45)
    gold, actual = read(native), read(js)
    peak = compare(gold,actual)
    require(gold[-1]['event']=='settled',fps,gold[-1]['event'])
    if fps==24:
        sample = {r['event']:r for r in gold if r['alpha']==.5}
        require(sample['follow']['render'][0][4]==88 and sample['follow']['world'][0][4]==96, sample['follow'])
        require(sample['teleport']['render']==sample['teleport']['screen'],sample['teleport'])
        require(not sample['stop-local']['sampled'] and sample['resume-local']['sampled'])
        require(sample['paused']['paused'] and not sample['resume']['paused'])
    return {'slices':len(gold),'peak':peak,'native':sha(native.read_bytes()),'js':sha(js.read_bytes())}


def compare_image(file, row):
    # No JS camera or interpolation math in this probe. Invert the actual
    # emitted draw commands and test all pixel centers against the three
    # local squares. Ignore only exact primitive-boundary rasterization ties.
    from PIL import Image
    with Image.open(file) as image:
        require(image.size==(240,160),image.size)
        rgb = image.convert('RGB')
        pixels = rgb.get_flattened_data() if hasattr(rgb,'get_flattened_data') else list(rgb.getdata())
    count, ties = 0, 0
    for matrix, channel in zip(row['render'],[1,0,2]):
        a,b,c,d,x,y = matrix
        det = a*d-b*c
        hits = 0
        for i,pixel in enumerate(pixels):
            dx, dy = i%240+.5-x, i//240+.5-y
            metric = max(abs((d*dx-c*dy)/det),abs((a*dy-b*dx)/det))
            seen = pixel[channel] > 200 and sum(pixel)-pixel[channel] < 50
            if seen:
                hits += 1
            if abs(metric-4) < .001:
                ties += 1
                continue
            count += 1
            require(seen==(metric<4),file.name,row['event'],i%240,i//240,channel,metric,pixel,matrix)
        require(hits>0,file.name,channel)
    return {'image':sha(file.read_bytes()),'assertions':count,'edgeTies':ties}


def capture(work, output):
    src, profile = work/'src',work/'display'
    profile.mkdir()
    command = [STOCK,'--path',src,'--script','res://oracle.gd','--log-file',profile/'render.log',
               '--rendering-method','gl_compatibility','--audio-driver','Dummy','--verbose','--disable-vsync',
               '--position','-12000,-12000','--resolution','240x160','--fixed-fps','24','--quit-after','180','--','draw']
    env = dict(os.environ,APPDATA=str(profile),LOCALAPPDATA=str(profile),GDMINI_TRACE_FILE='')
    proc = subprocess.run(command,cwd=src,env=env,capture_output=True,timeout=90,
                          creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    text = (proc.stdout+proc.stderr).decode('utf8','replace')
    (output/'render.log').write_text(text,'utf8')
    problems = [s.strip() for s in text.splitlines() if 'ERROR:' in s or 'Parse Error' in s]
    if 'platform/windows/os_windows.cpp:' in text and 'Loaded builtin CA certificates' in text:
        problems = [s for s in problems if s!='ERROR: Failed to read the root certificate store.']
    require(proc.returncode==0 and 'Godot Engine v'+PIN['editor_version'] in text and not problems,problems,text[-500:])
    native = output/'native-images'
    native.mkdir()
    for image in (src/'.godot').glob('event-*.png'):
        shutil.copyfile(image,native/image.name)
    rows = read(output/'js-24.json')
    compare(read(src/'.godot/observation.json'),rows)
    files = sorted(native.glob('*.png'))
    require(len(files)==len(rows),len(files),len(rows))
    return [compare_image(file,row) for file,row in zip(files,rows)]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path)
    parser.add_argument('--visual',action='store_true')
    args = parser.parse_args()
    out = args.output.resolve()
    require(not out.is_relative_to(PROJECT),out)
    out.mkdir(parents=True)
    report = {'godot':PIN['editor_version'],'export':export(out),'rates':{}}
    with tempfile.TemporaryDirectory(dir=out,prefix='view-') as temp:
        work = Path(temp)
        stage(PROJECT, work/'src')
        shutil.copyfile(TESTS/'p6_space_view_oracle.gd',work/'src/oracle.gd')
        shutil.copyfile(STEPS,work/'src/steps.json')
        invoke(STOCK,work/'src',work/'import',['--editor','--import'])
        for fps in (6,12,24,48):
            result = play(work,out,fps)
            report['rates'][fps] = result
            print(f"{fps} Hz, {result['slices']} presentations, peak error {result['peak']}",flush=True)
        if args.visual:
            report['framebuffer'] = capture(work,out)
            print('Checked',len(report['framebuffer']),'stock Godot frames against JS draw transforms')
    report['status']='passed'
    save(out/'summary.json',report)


if __name__=='__main__':
    main()
