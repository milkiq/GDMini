"""Read-only P5 event reference. Never records or promotes a baseline in CI."""
import sys
from PIL import Image, ImageChops
from suite import HOME, HERE, PIN, read, require, sha

ROOT=HERE/'p5_reference'
INDEX='49604f381fce2efffeb391a5a7f6d0ef202b80f55fb419426468bfbdab7ba426'


def bitmap(p,size):
    with Image.open(p) as im:
        require(list(im.size)==size,('wrong image dimensions',p))
        return im.convert('RGBA')


def delta(left,right):
    return max(b.getextrema()[1] for b in ImageChops.difference(left,right).split())


def verify(root=ROOT):
    index=root/'index.json'
    require(sha(index.read_bytes())==INDEX,'P5 reference metadata changed')
    data=read(index)
    require(data['format']==1 and data['godot']==PIN['commit'],'P5 editor mismatch')
    files=set()
    for name,suite in data['suites'].items():
        for rel,digest in suite['fixtures'].items():
            require(sha((HOME/rel).read_bytes())==digest,('P5 fixture changed',rel))
        states=root/(name+'.json')
        require(sha(states.read_bytes())==suite['states_sha256'],('P5 state reference changed',name))
        for i,row in enumerate(suite['frames']):
            key=row['reference']
            require(row['ordinal']==i and sha(bitmap(root/(key+'.png'),suite['size']).tobytes())==key,
                    ('P5 golden changed',name,i))
            files.add(key+'.png')
    require(files=={p.name for p in root.glob('*.png')},'unexpected reference images')
    return data['suites']


def inspect(name,folder,spec,root=ROOT):
    # A stale screenshot, re-ordered repeated event, missing renderer or a
    # changed native reference must fail independently of the summary file.
    expected=read(root/(name+'.json'))
    require(read(folder/'stock.json')==expected==read(folder/'js.json'),(name,'event states'))
    n=len(spec['frames'])
    require(n==len(expected)-(1 if name=='tween' else 0),(name,'missing event'))
    keys={f'event-{i:03d}.png' for i in range(n)}
    for host in ('godot','canvas2d','webgl2'):
        require({p.name for p in (folder/host).glob('*.png')}==keys,(name,host,'missing or extra image'))
    rows=read(folder/'pixels.json')
    require(len(rows)==2*n,(name,'incomplete comparisons'))
    peak=0
    for i,step in enumerate(spec['frames']):
        fn=f'event-{i:03d}.png'
        reference=bitmap(root/(step['reference']+'.png'),spec['size'])
        stock=bitmap(folder/'godot'/fn,spec['size'])
        require(delta(reference,stock)<=1 and step['event']==expected[i]['label'],(name,i,'changed official image'))
        for j,renderer in enumerate(('canvas2d','webgl2')):
            actual=bitmap(folder/renderer/fn,spec['size'])
            peak=max(peak,delta(reference,actual))
            require(peak<=1,(name,i,renderer,'reference mismatch'))
            diff=ImageChops.difference(stock,actual)
            distance=max(b.getextrema()[1] for b in diff.split())
            require(distance<=1 and rows[j*n+i]==dict(renderer=renderer,ordinal=i,event=step['event'],
                reference=sha(stock.tobytes()),actual=sha(actual.tobytes()),max_delta=distance,
                changed=sum(any(p) for p in diff.getdata())),(name,i,renderer,'wrong event or pixels'))
    return dict(states=len(expected),visual_events=n,comparisons=n*2,peak=peak)


if __name__=='__main__':
    data=verify()
    for key,spec in data.items():
        print(key,inspect(key,HOME/sys.argv[1]/key,spec))
