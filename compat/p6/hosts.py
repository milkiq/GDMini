"""Local platform checks. These operations never publish, log in or upload."""
from pathlib import Path
import json, os, subprocess
from evidence import HOME, need, read, save, sha


def inventory(root):
    return {p.relative_to(root).as_posix():dict(bytes=p.stat().st_size,sha256=sha(p.read_bytes()))
            for p in sorted(root.rglob('*')) if p.is_file()}


def review_douyin(game,output):
    config=read(output/'app-config.json')
    original=read(game/'payload/game.json')
    need(config['subPackages']==original['subpackages'] and
         config['deviceOrientation']==original['deviceOrientation'],'compiler changed routing')
    members=inventory(output)
    files=read(game/'report/packages.json')['files']
    for row in files.values():
        if 'notice' not in row['roles']:
            need(members.get(row['path'])=={'bytes':row['bytes'],'sha256':row['sha256']},
                 ('rspuck omitted or changed an asset',row['path']))
    for prefix in ['',*(item['root'] for item in config['subPackages'])]:
        need(members[prefix+'game.js']['bytes']>0,'missing compiler entry')
    return {'check':'ide-simulator','assets':len(files),
            'total':sum(row['bytes'] for row in members.values()),
            'main':sum(row['bytes'] for k,row in members.items() if not k.startswith('packs/')),
            'members':members}


def review_taptap(game,output):
    data=read(output/'taptap.json')
    info=data['data']
    need(data['ok'] is True and info['passed'] is True and info['project_kind']=='mini_app','SDK rejected project')
    members=inventory(game/'payload')
    need(info['file_count']==len(members) and info['total_bytes']==sum(r['bytes'] for r in members.values()),
         'TapTap file count or size mismatch')
    return dict(check='development build check --strict',files=len(members),total=info['total_bytes'])


def compile_douyin(rspuck,game,destination):
    result=subprocess.run(['node',str(Path(rspuck).resolve(strict=True)),'--compileType','minigame',
        '--scene','ide-simulator','--input',game/'payload','--output',destination,'--watch','false'],
        cwd=destination.parent,capture_output=True,timeout=180)
    need(result.returncode==0,(result.stdout+result.stderr).decode('utf8','replace')[:1100])


def check_taptap(taptap,game,out):
    result=subprocess.run([str(Path(taptap).resolve(strict=True)),'development','build','check',
        game/'payload','--strict'],cwd=HOME,capture_output=True,timeout=90)
    need(result.returncode==0,(result.stdout+result.stderr).decode('utf8','replace')[:1024])
    data=json.loads(result.stdout.decode('utf-8-sig'))
    data['data'].pop('root',None)
    save(out/'taptap.json',data)


def collect(matrix,out,rspuck=None,taptap=None):
    out.mkdir(parents=True,exist_ok=False)
    if rspuck:
        for variant in ['split','heavy']:
            compile_douyin(rspuck,matrix/variant/'douyin',out/variant)
    if taptap:check_taptap(taptap,matrix/'split/taptap',out)
    return review(matrix,out)


def review(matrix,out):
    report={'wechat':None,'taptap':None,'douyin':None,'physical_device':None}
    if (out/'split').exists():
        report['douyin']={v:review_douyin(matrix/v/'douyin',out/v) for v in ['split','heavy']}
        compiled=report['douyin']
        extra=compiled['heavy']['total']-compiled['split']['total']
        delta=compiled['heavy']['main']-compiled['split']['main']
        need(extra>1_900_000 and abs(delta)<8192,('compiler flattened subpackage',extra,delta))
    if (out/'taptap.json').is_file():report['taptap']=review_taptap(matrix/'split/taptap',out)
    return report


if __name__=='__main__':
    import sys
    report=collect(Path(sys.argv[1]).resolve(),Path(sys.argv[2]).resolve(),
                   os.getenv('GDMINI_RSPUCK'),os.getenv('GDMINI_TAPTAP'))
    save(Path(sys.argv[2])/'review.json',report)
    for name,data in report.items():
        print(name,'unchecked' if data is None else data if name!='douyin'
              else {k:(v['assets'],v['main'],v['total']) for k,v in data.items()})
