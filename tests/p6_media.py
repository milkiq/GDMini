"""P6 resource, UI, animation and media test entry point. Run after npm run build."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import time

HOME=Path(__file__).resolve().parents[1]


def commands(target,native_window):
    python=[sys.executable,'-B','-X','utf8']
    cases=[
        ('package-layout',[*python,'tests/p6_packages.py']),
        ('package-runtime',['node','--test','tests/p6_packages.mjs','tests/p6_packages_host.mjs']),
        ('audio',[*python,'tests/p6_audio.py']),
        ('audio-clock',[*python,'tests/p6_audio_clock.py']),
        ('audio-optimize',[*python,'tests/p6_audio_optimize.py',*(['--native-window'] if native_window else [])]),
        ('wav-import',[*python,'tests/p6_wav.py']),
        ('images',[*python,'tests/p6_images.py']),
        ('image-delivery',[*python,'tests/p6_image_optimize.py']),
        ('gradient',[*python,'tests/p6_gradient.py',*(['--native-window'] if native_window else [])]),
        ('ui',[*python,'tests/p6_ui.py']),
        ('theme',[*python,'tests/p6_theme.py']),
        ('serialized-text',[*python,'tests/p6_text.py']),
        ('focus',[*python,'tests/p6_focus.py']),
        ('duplicate',[*python,'tests/p6_duplicate.py']),
        ('buttons',[*python,'tests/p6_buttons.py']),
        ('color-math',[*python,'tests/p6_colors.py']),
        ('animation',[*python,'tests/p6_animation.py']),
        ('animation-tree',[*python,'tests/p6_blend.py']),
    ]
    if native_window:cases.append(('particles',[*python,'tests/p6_particles.py',str(target/'particles')]))
    return cases


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('out',type=Path)
    parser.add_argument('--native-window',action='store_true',
                        help='also compare native Compatibility images against Canvas2D and WebGL2')
    args=parser.parse_args()
    target=args.out.resolve()
    target.mkdir(parents=True,exist_ok=True)
    if any(target.iterdir()):parser.error('output directory must be empty')
    env=dict(os.environ)
    # Godot puts two hashes in editor cache filenames. Each case uses a private
    # TemporaryDirectory, so keep it and the scanner out of the nested report path.
    scratch=Path(env.get('GDMINI_TEMP') or HOME/'.work').resolve()
    env['GDMINI_TEMP']=str(scratch)
    for key in ('AUDIO','IMAGES','MOTION','UI'):
        env['GDMINI_'+key+'_WORK']=str(scratch)
    cases=commands(target,args.native_window)
    results={'schema':1,'native_window':args.native_window,'status':'running','cases':[]}
    for name,cmd in cases:
        start=time.monotonic()
        print('Running',name,flush=True)
        log=target/(name+'.log')
        try:
            with log.open('wb') as stream:
                rc=subprocess.run(cmd,cwd=HOME,env=env,timeout=360,stdout=stream,stderr=subprocess.STDOUT).returncode
        except (OSError,subprocess.TimeoutExpired) as exc:
            with log.open('ab') as stream:stream.write(str(exc).encode('utf8'))
            rc=-1
        case={'name':name,'status':'pass' if rc==0 else 'fail','exit':rc,
              'elapsed_seconds':round(time.monotonic()-start,3),'log':log.name}
        results['cases'].append(case)
        print(case['status'],name,log,flush=True)
        if rc:print(log.read_text('utf8',errors='replace')[-2400:],flush=True)
        if len(results['cases'])==len(cases):
            results['status']='pass' if all(c['status']=='pass' for c in results['cases']) else 'fail'
        (target/'report.json').write_text(json.dumps(results,indent=2,ensure_ascii=False)+'\n','utf8')
    return int(results['status']!='pass')


if __name__=='__main__':
    sys.exit(main())
