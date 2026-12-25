"""Re-check a recorded Douyin CLI Route Lab interaction. No running IDE required.

This checks the actual observed host window at its recorded size. It does not
replace the stock Godot event traces, headless controls or terminal screenshot.
"""
from pathlib import Path
from PIL import Image
import hashlib,json,sys,zipfile


def validate(folder,archive):
    def read(key):
        return json.loads((folder/(key+'.json')).read_text('utf-8-sig'))
    def digest(data):
        return hashlib.sha256(data).hexdigest()
    def pixels(im):
        return im.get_flattened_data() if hasattr(im,'get_flattened_data') else im.getdata()
    result={}
    names=('ready','wall','right','auto','delivered','reset')
    for name in names:
        info=read(name)
        file=folder/(name+'.png')
        with Image.open(file) as image:
            assert image.size==(1065,491) and info['imageSize']==dict(width=1065,height=491)
            image=image.convert('RGB')
        assert info['errors']==0 and info['viewport']['clientWidth']==852 and info['viewport']['clientHeight']==393
        board=image.crop((119,106,645,455))
        mask=[(i%board.width+119,i//board.width+106) for i,(r,g,b) in enumerate(pixels(board))
              if r<170 and g>190 and b>150]
        assert len(mask)>80,(name,'missing robot')
        x,y=[round(sum(axis)/len(axis)) for axis in zip(*mask)]
        battery=sum(r>220 and g>140 and b<150 for r,g,b in pixels(image.crop((340,367,380,410))))
        result[name]=dict(turquoise_center=[x,y],gold_pixels=battery,errors=info['errors'],
            text_region=digest(image.crop((330,34,694,74)).tobytes()),screenshot=digest(file.read_bytes()))
    assert not read('ready')['events'] and read('auto')['events']==read('delivered')['events']
    for start,end in (('ready','wall'),('wall','right'),('right','auto'),('delivered','reset')):
        tap=read(end+'.tap')
        assert (tap['before'],tap['after'])==(start,end) and tap['ok'] and tap['result']['success']
        a,b=read(start),read(end)
        point=[round(u/a['scale'][k]) for u,k in zip(tap['source'],('x','y'))]
        assert point==tap['css']==[tap['result']['x'],tap['result']['y']]
        events=tap['newEvents']
        assert a['events']+events==b['events'] and len(events)>=2
        assert events[-1]['kind']=='end' and all(e['kind']=='start' for e in events[:-1])
        assert all([e['x'],e['y']]==point and e['id']==events[0]['id'] for e in events)
        result[end]['input']=dict(css=point,raw_starts=len(events)-1,raw_ends=1)
    for key,expected in [('ready',185),('wall',185),('right',229),('delivered',580),('reset',185)]:
        x,y=result[key]['turquoise_center']
        assert abs(x-expected)<=2 and abs(y-169)<=4,(key,x,y)
        assert result[key]['gold_pixels']==0 if key=='delivered' else result[key]['gold_pixels']>300
    assert result['ready']['text_region']==result['right']['text_region']==result['reset']['text_region']
    assert len({result[k]['text_region'] for k in ('ready','wall','delivered')})==3
    with zipfile.ZipFile(archive) as z:
        assert not any(k.endswith(('.wasm','.pck')) for k in z.namelist())
        js=digest(z.read('game.js'))
    return dict(scope='Local Douyin IDE simulator and passive platform touch probe. No phone or server.',
        archive_sha256=digest(archive.read_bytes()),game_js=js,states=result)


if __name__=='__main__':
    folder=Path(sys.argv[1])
    summary=validate(folder,Path(sys.argv[2]))
    print(json.dumps(summary,indent=2))
