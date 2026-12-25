"""Compare interactive clip completion and transitions on separate audio/render clocks."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

HOME=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HOME/'build'))
from source import STOCK,invoke


def compare(work):
    project=work/'project'
    project.mkdir()
    (project/'project.godot').write_text('config_version=5\n',encoding='utf8')
    shutil.copyfile(HOME/'tests/p6_audio_clock.gd',project/'clock.gd')
    invoke(STOCK,project,work/'profile',['--script','res://clock.gd','--quit-after','4500'])
    subprocess.run(['node',HOME/'tests/p6_audio_clock.mjs',project/'clock.json'],cwd=HOME,check=True,timeout=30)


if __name__=='__main__':
    base=Path(os.environ.get('GDMINI_AUDIO_WORK',HOME/'.work/p6-a')).resolve()
    base.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='audio-clock-',dir=base) as folder:
        compare(Path(folder))
