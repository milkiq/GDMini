"""Generate an offline event inspector from accepted PNGs and observed state.
The HTML embeds the original PNG bytes, never a re-rendering of a test project.
"""
from pathlib import Path
import base64,json,sys
from PIL import Image
from deliver import HOME,read,require,sha

NAMES=dict(raise_='左板上移',hold='松开上移',lower='左板下移',neutral='松开下移',
           opponent='右板移动',stop='挡板停止',racket='首次碰板',clear='离开挡板',
           reflect='撞到顶边',fall='向下反弹',score='右侧越界',reset='重置后离开边界',
           second='第二次碰板',depart='再次离开',lift='移开左板',out='左侧越界',
           restart='重置后离开边界',first='操作前',contact='首次接触',**{'pass':'离开触发区'},
           finish='到达终点',before='发射前',first_hit='左灯点亮',second_hit='右灯点亮',
           win='通关',clean='重新开始',shift='单端绘制偏移')
NAMES['raise']=NAMES.pop('raise_')
BALL=['x','y','dx','dy','speed','left','right']
GATE=['x','y','stage','entries','exits','inside','lit']
LIGHT=['left','center','right','steps','won','busy','banner','x','y','focus']


def payload(suite,interaction,held,inline=False):
    summary=read(suite/'summary.json')
    extra=read(interaction/'interaction.json')
    yard=read(held/'holdout.json')
    require(summary['passed'] and extra['status']=='passed' and yard['passed'] and
            summary['sdk']==extra['sdk']==yard['sdk'],'inconsistent evidence')
    images={}
    pages=[]
    def trace(path,number,label):
        frame,tick,values=read(path/'frames.json')[number-1]
        require(frame==number,('frame',path,number))
        ms=read(path/'timeline.json')['present_ms'][number-1]
        png=path/f'frame-{number:04d}.png'
        buf=png.read_bytes()
        with Image.open(png) as im:
            require(im.mode=='RGBA' and im.format=='PNG','wrong source image')
            key=sha(im.tobytes())
            w,h=im.size
        images.setdefault(key,base64.b64encode(buf).decode('ascii'))
        return dict(label=label,frame=number,tick=tick,ms=round(ms,2),image=key,values=values,w=w,h=h)

    def add(label,default,fields,note,warning=False):
        item=dict(label=label,start=default,fields=fields,note=note,warning=warning,profiles=[])
        pages.append(item)
        return item

    def profile(page,label,root,anchors,keys,neighbors=False,fault=False,metrics=None):
        events=[]
        for name in keys:
            pair=anchors[name]
            views=[]
            for delta,suffix in ([(-1,'.before'),(0,''),(1,'.after')] if neighbors else [(0,'')]):
                a=trace(root/'official',pair['reference']+delta,'Godot 4.8')
                b=trace(root/('fault' if fault else 'js'),pair['actual']+delta,'JS · 注入故障' if fault else 'JS 运行时')
                record=metrics.get(name+suffix) if metrics else None
                if record:
                    require(a['image']==record['reference'] and b['image']==record['actual'],('PNG mismatch',name,delta))
                if neighbors:require(a['image']==b['image'],('unexpected pixel difference',label,name))
                values=[a,b]
                require(all(v['values'].keys()>=set(page['fields']) for v in values),'missing state')
                views.append(dict(delta=delta,sides=values,centroid=max(record.get('centroid_px',[0])) if record else 0))
            events.append(dict(id=name,name=NAMES[name],views=views))
        require(page['start'] in keys,'missing default event')
        page['profiles'].append(dict(label=label,events=events))

    cases=summary['cases']
    def base(name,kind='compatibility'):
        return cases[name][kind]
    def checkpoints(record):
        return [k for k in record['metrics'] if '.' not in k]
    for key,title,initial in [('pong','挡板反弹','racket'),('miss','挡板漏球','out')]:
        page=add(title,initial,BALL,
            '按输入和接触顺序分别定位。显示频率改变时，球在原版中的位置也会变化。每一档使用同频的官方参考。')
        record=base(key)
        keys=checkpoints(record)
        if inline:
            # Keep the contact series in the compact viewer. The standalone
            # review retains all keyboard milestones as well.
            keys=keys[keys.index(initial):]
        profile(page,'60 Hz',suite/'data'/key,record['anchors'],keys,True,metrics=record['metrics'])
        for speed in (30,120):
            tag=key+str(speed)
            sec=extra['rates']['configurations'][tag]
            lookup={v['event']:dict(reference=v['reference'],actual=v['js'])for v in sec['anchors']}
            profile(page,str(speed)+' Hz',interaction/'interaction-rates'/tag,lookup,keys,True)

    page=add('穿越触发区','contact',GATE,
        'Godot 参考使用 60 Hz。两侧按同一个动作或信号配对，分别显示各自的时间和物理步。')
    for key,title in [('vary','不等间隔'),('slow','30 Hz'),('fps60','60 Hz'),('fast','120 Hz')]:
        k='passage.'+key
        r=base(k)
        profile(page,title,suite/'data'/k,r['anchors'],checkpoints(r),metrics=r['metrics'])
    page=add('三灯联动','win',LIGHT,
        '原版与 JS 分别以 60 Hz 和 30 Hz 运行。两端都按 512 × 288 绘制。斜边抗锯齿有差异，重心容差为 0.5 个物理像素。')
    r=yard['compatibility']
    profile(page,'30 Hz',held/'yard',r['anchors'],checkpoints(r),metrics=r['metrics'])
    page=add('延迟一步','contact',GATE,
        '故意延迟一次物理通知。两端都已点亮指示灯，但 JS 触发时多走了 4 个逻辑单位。检查同时报出位置和图像差异。',True)
    r=base('passage.fps60','injection')
    require(r['passed'] and [q['kind']for q in r['errors']]==['state.x','image'],'missing delay control')
    profile(page,'60 Hz',suite/'data/passage.fps60',r['anchors'],['contact'],fault=True,metrics=r['metrics'])
    page=add('仅画面偏移','shift',['logicX','visibleX','x','y','stage'],
        '同一 JS 时钟的正常样本与故障样本。仅这张图的标记右移 1 个物理像素。测量区从 X = 16 开始，区内中心从 64 变为 65，整图从 80 变为 81。逻辑仍为 80。虚线标出放大时的正常中心。',True)
    err=base('passage.fast','injection')['errors'][0]
    require(err['kind']=='visual-state' and err['offset_px']==1,'missing offset control')
    sides=[]
    for folder,kind,label in [('js','compatibility','JS · 正常'),('fault','injection','JS · 注入故障')]:
        info=trace(suite/'data/passage.fast'/folder,err['frame'],label)
        path=base('passage.fast',kind)['tracks']['token']['actual']['path']
        pos=next(row for row in path if row['frame']==err['frame'])
        info['values'].update(logicX=pos['logic_px'][0],visibleX=pos['visible_px'][0])
        sides.append(info)
    page['profiles'].append(dict(label='120 Hz',events=[dict(id='shift',name=NAMES['shift'],views=[dict(delta=0,sides=sides,centroid=0)])]))
    return dict(pages=pages,images=images,inline=inline,sdk=summary['sdk'][:12])


def compose(suite,interaction,held,inline=False):
    data=payload(suite,interaction,held,inline)
    template=(HOME/'tests/p4_review.html').read_text('utf8')
    serialized=json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False).replace('<',r'\u003c')
    require(template.count('/*DATA*/')==1,'invalid template')
    return template.replace('/*DATA*/',serialized).replace('/*SHELL*/','' if inline else 'body{margin:24px auto;padding:0 20px 20px;max-width:1080px;background:light-dark(#f7f8fa,#13161b)}')


if __name__=='__main__':
    folder=HOME/'records/p4'
    out=Path(sys.argv[1]) if len(sys.argv)>1 else folder/'review.html'
    args=sys.argv[2:4]
    case=Path(args[0]) if args else folder/'ci/compat'
    interaction=Path(args[1]) if args else folder/'ci'
    doc=compose(case,interaction,folder/'holdout','--inline' in sys.argv[4:]).encode()
    out.write_bytes(doc)
    print(sha(doc),len(doc),out)
