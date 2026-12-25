"""Compile a new recorder from an unpacked, pinned upstream Windows release.
Writes a candidate tool directory. The SDK only accepts binaries that have passed its pin review.
"""
import sys,json,os,hashlib,shutil,subprocess
from pathlib import Path
home=Path(__file__).resolve().parent
if len(sys.argv)!=3:raise SystemExit("build_tool.py <upstream-source> <new-candidate-dir>")
src=Path(sys.argv[1]).resolve(strict=True);dest=Path(sys.argv[2]).resolve()
pin=json.loads((home.parent/'toolchain.json').read_text('utf8'))
for option in ('module_tilemap_enabled=yes','module_navigation_2d_enabled=yes','module_interactive_music_enabled=yes'):
    if option not in pin['options']:pin['options'].append(option)
if not shutil.which('scons') or not shutil.which('g++'):raise SystemExit("Requires SCons and MinGW-w64")
try:
    import zstandard
except ImportError:
    raise SystemExit('Install zstandard==' + pin['python_zstandard'] + ' for the SCons interpreter')
if zstandard.__version__!=pin['python_zstandard']:raise SystemExit('Check the pinned zstandard version')
if (src/'.git/HEAD').read_text('utf8').strip()!=pin['commit']:raise SystemExit("Use the 4.8 release tarball with its own .git/HEAD")
if ',' in str(home):raise ValueError('SCons module path cannot contain a comma')
dest.mkdir(parents=True,exist_ok=False)
subprocess.run([sys.executable,home/'build/generate.py',src],check=True)
with (dest/'build.log').open('w',encoding='utf8') as f:
    subprocess.run([shutil.which('scons'),*pin['options'],'custom_modules='+(home/'overlay').as_posix(),'-j6'],
                   cwd=src,check=True,stdout=f,stderr=subprocess.STDOUT)
for name in pin['binaries']:shutil.copyfile(src/'bin'/name,dest/name)
version=subprocess.check_output([dest/'godot.windows.template_debug.x86_64.console.exe','--version'],text=True).strip()
if version!=pin['version']:raise SystemExit(version)
pin['protocol']=6
pin['recorder_dir']='recorders/4.8-p6-v6-accessors'
pin['binaries']={name:hashlib.sha256((dest/name).read_bytes()).hexdigest() for name in pin['binaries']}
(dest/'candidate.json').write_text(json.dumps(pin,indent=2)+'\n','utf8',newline='\n')
print('Candidate only. Review tool changes and run the compatibility suite in a separate SDK copy.')
