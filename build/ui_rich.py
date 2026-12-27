"""Collect rich text font roles while the source strings are still available."""
import re
from source import check

ROLES=('bold','italics','bold_italics','mono')
_COLOR=r"""(?:#?(?:[\da-fA-F]{3,4}|[\da-fA-F]{6}|[\da-fA-F]{8})|[A-Za-z][A-Za-z_.' -]*)"""
_TAG=re.compile(r'\[([^\[\]]+)\]')
_SIZE=re.compile(r'(?:font_size=|font size=)(\d{1,4})')
_COLOR_TAG=re.compile(r'(?:(?:bg)?color=|[us] color=)(?:'+_COLOR+'|"'+_COLOR+r'")')
_PARAGRAPH=re.compile(r'p(?: align=(?:left|center|right|fill))?')
_PLAIN={'u','s','center','left','right','fill'}


def segments(text,enabled,where,effects=(),probe=False):
    """Run boundaries also keep kerning and ligatures local to their style."""
    if not enabled:
        yield text,'normal',None
        return
    role,size='normal',None
    stack=[]
    start=0
    for tag in _TAG.finditer(text):
        if tag.start()>start:
            yield text[start:tag.start()],role,size
        start=tag.end()
        token=tag[1].strip()
        if token in ('lb','rb','br'):
            yield {'lb':'[','rb':']','br':''}[token],role,size
            continue
        if token.startswith('/'):
            if stack and stack[-1][0]==token[1:]:
                _,role,size=stack.pop()
            elif not probe:
                # Stock displays a mismatched closer literally.
                yield tag[0],role,size
            continue
        name=re.split('[ =]',token,1)[0]
        stack.append((name,role,size))
        if token=='b':
            role='bold_italics' if role in ('italics','bold_italics') else 'bold'
        elif token=='i':
            role='bold_italics' if role in ('bold','bold_italics') else 'italics'
        elif token=='code':
            role='mono'
        elif match:=_SIZE.fullmatch(token):
            value=int(match[1])
            if not probe:
                check(1<=value<=128,'FONT_SIZE',where,token)
            if 1<=value<=128:
                size=value
        elif (token in _PLAIN or _PARAGRAPH.fullmatch(token) or _COLOR_TAG.fullmatch(token)
              or name in effects or token=='wave' or token.startswith('wave ')):
            continue
        elif not probe:
            check(False,'UI_BBCODE',where,token,'unsupported rich text tag or attributes')
        # Empty content still selects a role for an appended or translated run.
        if probe:
            yield '',role,size
    if start<len(text):
        yield text[start:],role,size


def hints(events,owners,project):
    """Use recorded string literals and pushes, never unrelated source code."""
    result={}
    def scan(target,text):
        if '[' in text:
            target.update((role,size) for _,role,size in segments(text,True,'',probe=True)
                          if role!='normal' or size)
    for row in events:
        target=result.setdefault(owners.get(row.get('path'),'main'),set())
        constants={}
        for event in row['events']:
            if event['op']=='add_or_get_constant':
                c=event['constant']
                if c['t']=='String' and isinstance(c.get('v'),str):
                    scan(target,c['v'])
                elif c['t']=='int' and 'out' in event:
                    constants[event['out']]=int(c['v'])
            method=event.get('method')
            if not isinstance(method,dict) or method.get('class')!='RichTextLabel':
                continue
            name=method.get('name','')
            if name.startswith('push_') and name[5:] in ROLES:
                target.add((name[5:],None))
            if name=='push_font_size' and event.get('arguments'):
                arg=event['arguments'][0]
                size=constants.get(arg.get('i'))
                if arg.get('m')=='const' and size and 1<=size<=128:
                    target.add(('normal',size))
    for catalog in project.get('translations',()):
        for _,forms in catalog['messages']:
            for value in ([forms] if isinstance(forms,str) else forms):
                scan(result.setdefault('main',set()),value)
    return result


class RichFonts:
    """A style can refer to several ordinary, package-owned font jobs."""
    def __init__(self,jobs,kinds,hints,owner,style,base):
        self.jobs,self.kinds=jobs,kinds
        self.owner,self.style,self.base=owner,style,base
        self.specs={}
        self.sizes={}
        for role in ROLES:
            self.specs[role]=style.pop(role+'_font',None)
            value=style.pop(role+'_font_size',None)
            if value is not None:
                check(type(value) is int and 1<=value<=128,'FONT_SIZE',base['where'],str(value))
                self.sizes[role]=value
        if self.sizes:
            style['richSizes']=self.sizes
        for role,size in sorted(hints.get('main',set())|hints.get(owner,set()),key=lambda x:(x[0],x[1] or 0)):
            self.font(role,size)

    def font(self,role,size):
        base=self.base
        if size is None and role!='normal' and self.sizes.get(role,16)>base['size']:
            self.font(role,self.sizes.get(role,16))
        size=size or base['size']
        if role=='normal' and size==base['size']:
            return base
        name=role+'@'+str(size)
        slots=self.style.setdefault('richFontIndices',{})
        check(len(slots)<32 or name in slots,'FONT_SIZE',base['where'],'too many rich text variants')
        if role=='normal':
            spec={k:base[k] for k in ('path','settings') if k in base}
        else:
            spec=self.specs[role] or {}
        # The built-in mono slot is the same Open Sans as normal in 4.8.
        variant=role if not spec and role in ('bold','bold_italics','italics') else None
        key=(self.owner,spec.get('path'),size,base['outline'])
        if variant:
            key=(*key,variant)
        job=self.jobs.setdefault(key,dict(spec,id=len(self.jobs),size=size,outline=base['outline'],
                                          where=base['where'],required={''}))
        if variant:
            job['richRole']=variant
        self.kinds.setdefault(key,set()).add('RichTextLabel')
        slots[name]=job['id']
        return job

    def add(self,text,enabled,where,effects):
        for part,role,size in segments(text,enabled,where,effects):
            self.font(role,size)['required'].update(part.split('\n'))
