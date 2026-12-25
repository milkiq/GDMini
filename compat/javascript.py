"""Always export from the fixture. Test answers and probes never enter the linker."""
import subprocess, tempfile
from pathlib import Path
from suite import HERE, HOME, CACHE, save, sha, require, source_info, project, read
from cli import project_build, tree_hash


def compile_engine():
    subprocess.run(['node', HOME/'node_modules/typescript/lib/tsc.js','-p','tsconfig.json'],
                   cwd=HOME,timeout=65,check=True)
    return tree_hash()[0]


def run_group(cases, folder, sdk):
    items=list(cases.items())
    spec=items[0][1]
    project_dir=project(spec)
    before=source_info(spec)
    with tempfile.TemporaryDirectory(prefix='compat-js-',dir=CACHE) as d:
        work=Path(d)
        meta=project_build(project_dir,work,'browser',seed=spec['seed'] if spec.get('seeded') else None)
        require(meta['status']=='built' and meta['toolchain']==sdk, meta['issues'])
        require(not any('compat/' in k or 'tests/' in k for k in meta['modules']), 'Test code in exported game')
        require(before==source_info(spec), 'Source modified by build')
        jobs=[]
        for key,s in items:
            require(project(s)==project_dir, 'Mixed projects')
            dest=folder/key
            dest.mkdir(parents=True,exist_ok=True)
            jobs.append(dict(spec=s,dest=str(dest.resolve())))
            save(dest/'build.json',{k:meta[k] for k in ('archive','toolchain','features','modules','bindings','files')})
        save(work/'jobs.json',jobs)
        proc=subprocess.run(['node',HERE/'browser.cjs',work,work/'jobs.json'],cwd=HOME,
                            capture_output=True, timeout=45+30*len(jobs))
        for job in jobs:
            dest=Path(job['dest'])
            if proc.returncode and not (dest/'browser-error.txt').exists() and not (dest/'js/environment.json').exists():
                (dest/'browser-error.txt').write_text((proc.stdout+proc.stderr).decode('utf8','replace')[-3000:],'utf8')
        if proc.returncode and not any((folder/k/'browser-error.txt').is_file() for k,_ in items):
            raise RuntimeError((proc.stdout+proc.stderr).decode('utf8','replace')[-1600:])


def groups(cases):
    result={}
    for key,s in cases.items():
        result.setdefault((project(s),s['seed'] if s.get('seeded') else None),{})[key]=s
    return result.values()
