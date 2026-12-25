"""Capture external reference images using an untouched official Compatibility renderer."""
from pathlib import Path
import argparse
import os
import re
import shutil
import subprocess
import tempfile
import p6_application_motion as motion
from p6_application_motion import STOCK, PIN, TESTS, PLAN, PROBE, read, save, require, source

IMAGE_PROBE=TESTS/'p6_application_visual.gd'
NAMES=['menu','dialogue','tutorial','playing','shot','notice']
SITES={
    ('res://stage/test_stage.gd',33,'switch_clip'),
    ('res://stage/test_stage.gd',37,'switch_button_clip'),
    ('res://scene/bee/bees/common/bee.gd',84,'switch_clip'),
    ('res://scene/enemy/enemy.gd',121,'switch_clip'),
}


def capture(project,profile,out):
    out.mkdir(parents=True,exist_ok=False)
    require(not (project/'__images.gd').exists(),'image observer name collision')
    shutil.copyfile(IMAGE_PROBE,project/'__images.gd')
    args=[STOCK,'--path',project,'--verbose','--position','-12000,-12000',
          '--resolution','960x540','--rendering-method','gl_compatibility','--disable-vsync',
          '--audio-driver','Dummy','--max-fps','60','--script','res://__images.gd','--quit-after','5400']
    proc=subprocess.run(args,cwd=project,env=dict(os.environ,APPDATA=str(profile),LOCALAPPDATA=str(profile)),
                        capture_output=True,timeout=155,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    text=(proc.stdout+proc.stderr).decode('utf8','replace')
    (out/'capture.log').write_text(text,'utf8')
    result=motion.diagnostics(text)
    for issue in result['diagnostics']:
        require(issue['code']=='NULL_RECEIVER' and issue['member']=='switch_to_clip_by_name' and
                (issue['script'],issue['line'],issue['method']) in SITES,'new stock issue',issue)
    if re.search(r'ERROR: Child is not a child of this node\.\s+at: move_child \(scene/main/node.cpp:506\)'
                 r'\s+GDScript backtrace \(most recent call first\):\s+\[0\] execute '
                 r'\(res://ability/player_shoot_ability.gd:98\)',text.replace('\\','/')):
        result['unexpected'].remove('ERROR: Child is not a child of this node.')
        result['diagnostics'].append(dict(code='NODE_MOVE_CHILD',script='res://ability/player_shoot_ability.gd',
                                     method='execute',member='move_child',line=98))
    count=re.search(r'STOCK_DETACHED_TEXTURE_RECTS (\d+)',text)
    result['detached_texture_rects_after_capture']=int(count[1]) if count else None
    save(out/'diagnostics.json',result)
    require(proc.returncode==0 and 'Godot Engine v'+PIN['editor_version'] in text,'window capture failed',out)
    data=read(project/'.godot/images.json')
    require([d['name'] for d in data]==NAMES and all(d['window']==[960,540] for d in data),'incomplete window captures')
    for name in NAMES:
        shutil.copyfile(project/'.godot'/('probe-'+name+'.png'),out/(name+'.png'))
    save(out/'images.json',data)
    require(count and not result['unexpected'],result['unexpected'][:5])
    print('Stock compatibility images',NAMES,flush=True)


def run(original,out,import_settings=None):
    source.toolcheck()
    require(not out.is_relative_to(original),'output inside game')
    out.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        folder=Path(tmp)
        project=folder/'project'
        source.stage(original,project,True)
        try:source.import_assets(project,folder/'editor',import_settings)
        except source.Unsupported:
            log=folder/'editor/run.log'
            if log.is_file():shutil.copyfile(log,out.with_suffix('.import.log'))
            raise
        for file,alias in [(PROBE,'__motion.gd'),(PLAN,'__motion_plan.json')]:
            require(not (project/alias).exists(),'reserved probe path')
            shutil.copyfile(file,project/alias)
        profile=folder/'profile'
        profile.mkdir()
        capture(project,profile,out)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--project',type=Path,required=True)
    p.add_argument('--import-settings',type=Path)
    p.add_argument('out',type=Path)
    args=p.parse_args()
    run(args.project.resolve(),args.out.resolve(),args.import_settings)
