"""Shared package evidence. Every test operates on read-only sources or disposable copies."""
from source import HOME, read, sha, stage
from cli import project_build

CASES=HOME/'compat/cases'


def digest(root):
    return {p.relative_to(root).as_posix():sha(p.read_bytes()) for p in root.rglob('*') if p.is_file()}


def check(value,label):
    if not value:raise AssertionError(label)


def contract(tmp,report):
    pin=report['sdk']
    def build(name,src,target='module',expected=None,disabled=(),**options):
        before=digest(src)
        dest=tmp/name
        info=project_build(src,dest,target,disabled,**options)
        check(digest(src)==before,('input project modified',name))
        check(info['toolchain']==pin,'SDK changed during export')
        if expected:
            check(info['status']=='blocked' and any(i['code']==expected for i in info['issues']),[name,info])
            check(not any((dest/f).exists() for f in ('payload','export.zip','report/generated.mjs')),name)
            report['blocked'][name]=info['issues']
            print('BLOCK',name,expected,flush=True)
            return
        check(info['status']=='built' and not info['issues'],(name,info['issues']))
        if target=='douyin':
            check('package.json' in info['files'] and
                  read(dest/'payload/package.json').get('sideEffects') is True,
                  (name,'Douyin package must isolate external assets from parent tree shaking'))
        else:
            check('package.json' not in info['files'],(name,'unexpected Douyin package metadata'))
        check(not any(k.startswith('compat/') or 'probe' in k or k.endswith(('.wasm','.gd','.tscn','.py')) for k in info['files']),name)
        generated=(dest/'report/generated.mjs').read_text('utf8')
        check(not any(k in generated for k in ('compat/','probe.mjs',str(tmp),'eval(')),name)
        result={k:info[k] for k in ('features','archive','modules','files','bindings')}
        result.update(ir=sha((dest/'report/linked.json').read_bytes()),generated=sha(generated.encode()),
                      zip_bytes=(dest/'export.zip').stat().st_size)
        report['builds'][name]=result
        print('BUILD',name,result['zip_bytes'],flush=True)
        return result

    def staged(case,label):
        src=tmp/'fixtures'/label
        stage((CASES/case/'project').resolve(),src)
        return src

    return build,staged
