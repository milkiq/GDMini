"""Check unmodified upstream files against the release archive after an external build."""
from pathlib import Path
import hashlib,sys,tarfile,json
root=Path(__file__).resolve().parents[1]
pin=json.loads((root/'build/toolchain.json').read_text('utf8'))
archive=Path(sys.argv[1]).resolve()
src=Path(sys.argv[2]).resolve()
if hashlib.sha512(archive.read_bytes()).hexdigest()!=pin['releases'][archive.name]['sha512']:
    raise RuntimeError('Unexpected upstream archive')
count=0;fail=[]
with tarfile.open(archive,'r|xz') as files:
    for f in files:
        if not f.isfile():continue
        count+=1
        parts=Path(f.name).parts[1:]
        path=src.joinpath(*parts)
        if not path.resolve().is_relative_to(src):raise ValueError('outside original source')
        if not path.is_file() or path.read_bytes()!=files.extractfile(f).read():fail.append('/'.join(parts))
data={'upstream':archive.name,'commit':pin['commit'],'regular_files':count,'differing_or_missing':fail,
      'criteria':'Original regular files only. Build outputs are additional files.'}
print(data)
if fail:raise SystemExit(1)
(root/'records/upstream.json').write_text(json.dumps(data,indent=2)+'\n','utf8',newline='\n')
