"""Validate the optional v2 layout against the exported scene graph."""
import math
from source import check

SPECIAL={4194305,4194306,4194308,4194309,4194310,4194312,4194317,4194318,
         4194319,4194320,4194321,4194322,4194323,4194324}


def valid(ok,reason):
    check(ok,'TOUCH_LAYOUT','--touch-layout',reason)


def fraction(n):
    return type(n) in (int,float) and 0<=n<=1 and math.isfinite(n)


def controls(layout,reg,scenes):
    valid(isinstance(layout,dict) and not (set(layout)-{'version','active_when','stick','buttons'})
          and type(layout.get('version')) is int and layout['version']==2,'expected version 2, stick and optional buttons')
    rectangles=[]

    def region(rect):
        valid(isinstance(rect,list) and len(rect)==4 and all(fraction(n) for n in rect),'expected normalized [x,y,width,height]')
        l,t,w,h=rect
        valid(w>0 and h>0 and l+w<=1 and t+h<=1,'control outside viewport')
        for x,y,a,b in rectangles:
            valid(l>=x+a or x>=l+w or t>=y+b or y>=t+h,'overlapping controls')
        rectangles.append(rect)

    def gate(config):
        if 'active_when' not in config:return
        conditions=config['active_when']
        valid(isinstance(conditions,dict) and conditions and not (set(conditions)-{'visible','hidden','on_screen'}),
              'active_when expects visible, hidden or on_screen')
        used=set()
        for condition,paths in conditions.items():
            valid(isinstance(paths,list) and 1<=len(paths)<=16,'expected a nonempty array of at most 16 scene paths')
            for path in paths:
                valid(isinstance(path,str) and len(path)<=512 and
                      all(n not in ('','.','..') and not any(c in n for c in '%:@\\') for n in path.split('/')),
                      'expected relative scene path')
                valid(path not in used,'duplicate or contradictory gate '+path)
                used.add(path)
                needed='Control' if condition=='on_screen' else 'CanvasItem'
                found={n['type'] for scene in scenes.values() for n in scene['nodes'] if n['path']=='./'+path}
                valid(found and all(needed in reg.lineage(kind) for kind in found),'expected '+needed+' at '+path)

    gate(layout)
    stick=layout.get('stick')
    valid(isinstance(stick,dict) and set(stick)=={'mode','rect','radius','deadzone','keys'},
          'stick requires mode, rect, radius, deadzone and keys')
    valid(stick['mode'] in ('fixed','floating'),'expected fixed or floating')
    region(stick['rect'])
    r=stick['radius']
    valid(fraction(r) and 0<r<=.5,'radius must be in (0,0.5] of the short side')
    valid(fraction(stick['deadzone']) and stick['deadzone']<1,'deadzone must be in [0,1)')
    keys=stick['keys']
    valid(isinstance(keys,dict) and set(keys)=={'left','right','up','down'},'stick requires four physical keys')
    valid(all(type(k) is int and (32<=k<=126 or k in SPECIAL) for k in keys.values()),'unsupported physical key')
    valid(len(set(keys.values()))==4,'stick physical keys must be distinct')
    buttons=layout.get('buttons',[])
    valid(isinstance(buttons,list) and len(buttons)<=3,'expected up to three mouse buttons')
    seen=set()
    for button in buttons:
        valid(isinstance(button,dict) and set(button)-{'active_when'}=={'rect','mouse_button'},
              'button requires rect and mouse_button')
        key=button['mouse_button']
        valid(type(key) is int and key in (1,2,3) and key not in seen,'invalid or duplicate mouse button')
        seen.add(key)
        region(button['rect'])
        gate(button)
    reg.feature('touch_controls','--touch-layout')
    return layout
