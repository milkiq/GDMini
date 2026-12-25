"""Red controls run against independent copies, never mutate the oracle."""
from pathlib import Path
import copy,shutil,tempfile
from evidence import need,read,save,golden,verify_images,verify_esm,verify_archive
from web import readback,elapsed


def run(matrix,web):
    ref=golden()
    checks=[]
    def rejects(label,fn):
        try:fn()
        except (AssertionError,KeyError,ValueError,FileNotFoundError):
            checks.append(label)
        else:raise AssertionError('Accepted tampered evidence '+label)
    # Verify pristine data first. A broken reader is not a working red test.
    offline=web/'douyin-offline'
    verify_images(offline,ref,True)
    spec=read(offline/'replay.json')
    game=matrix/'split/douyin'
    readback(game,spec,True,False)
    verify_esm(matrix/'split/states.json',ref)
    verify_archive(game)
    perf=read(web/'timing/heavy/0/replay.json')
    readback(matrix/'heavy/browser',perf,False,True)
    elapsed(perf)
    edited=copy.deepcopy(spec)
    next(r for r in edited['requests'] if r['key'].startswith('packs/'))['state']='boot'
    rejects('second room read during first room',lambda:readback(game,edited,True,False))
    for key,value in [('failures',[]),('mode','physical device')]:
        rejects(key,lambda:readback(game,dict(spec,**{key:value}),True,False))
    edited=copy.deepcopy(perf)
    edited['observed']['marks']['feedback']=0
    rejects('feedback before input',lambda:elapsed(edited))
    edited=copy.deepcopy(perf)
    edited['observed']['completed'].pop()
    rejects('missing receipt',lambda:readback(matrix/'heavy/browser',edited,False,True))
    with tempfile.TemporaryDirectory(dir=matrix.parent) as tmp:
        root=Path(tmp)
        for key in ['events','after','faults']:
            rows=read(matrix/'split/states.json')
            if key=='events':rows[-1][key].pop()
            elif key=='after':rows[0][key]['reef']['users']=1
            else:rows[-1][key][-1]['error']='unrelated failure'
            save(root/'states.json',rows)
            rejects('invalid '+key,lambda:verify_esm(root/'states.json',ref))
        files=root/'browser'
        shutil.copytree(offline,files)
        first=files/'port-ready.png'
        first.rename(files/'extra.png')
        rejects('missing PNG',lambda:verify_images(files,ref,True))
        (files/'extra.png').rename(first)
        shutil.copyfile(files/'offline.png',files/'continued.png')
        rejects('input dead during offline',lambda:verify_images(files,ref,True))
        shutil.copyfile(offline/'continued.png',files/'continued.png')
        shutil.copyfile(files/'home-again.png',files/'reef-hop.png')
        rejects('wrong screenshot',lambda:verify_images(files,ref,True))
        archive=root/'archive'
        shutil.copytree(game,archive)
        payload=archive/'payload/game.js'
        payload.write_bytes(payload.read_bytes()+b' ')
        rejects('archive member drift',lambda:verify_archive(archive))
        shutil.copyfile(game/'payload/game.js',payload)
        meta=read(archive/'report/packages.json')
        meta['main_bytes']+=1
        save(archive/'report/packages.json',meta)
        rejects('incorrect size',lambda:verify_archive(archive))
    return checks

if __name__=='__main__':
    import sys
    checks=run(Path(sys.argv[1]),Path(sys.argv[2]))
    save(Path(sys.argv[3]),checks)
    print(len(checks),'invalid controls rejected')
