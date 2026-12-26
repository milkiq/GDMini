"""Find the Variant slots whose numeric kind is observable after JS lowering."""
from collections import defaultdict

def statements(body):
    for item in body:
        yield item
        for key in ('test','body','yes','no'):
            if key in item:yield from statements(item[key])

def link_numbers(scripts,warnings):
    # Work backwards from type-sensitive operations. Keep primitive JS numbers
    # and the normal call ABI everywhere else, including native engine calls.
    methods={(p,m['name']):m for p,s in scripts.items() for m in s['functions']}
    descendants=defaultdict(set)
    for path in scripts:
        owner=path
        while owner:
            descendants[owner].add(path)
            owner=scripts[owner].get('parent')

    def targets(path,call):
        # A JS property access has no argument slot for a call context.
        if 'accessor' in call:return
        link=call['link']
        if link.startswith('self.'):owners=descendants[path]
        elif link.startswith('super.'):owners=[scripts[path]['parent']]
        elif link.startswith('script:'):
            owner=link[7:].rsplit('.',1)[0]
            owners=[owner] if call['base']['kind']=='script_class' else descendants[owner]
        elif link.startswith('script-dispatch.'):owners=call['base']['targets']
        else:return
        for owner in owners:
            while owner:
                key=(owner,call['name'])
                if key in methods:
                    yield key
                    break
                owner=scripts[owner].get('parent')

    # None ends a chain at a typed value. Other Variant sources (e.g. a
    # value read from an untyped host collection) have no reliable tag.
    erased=object()
    def slot(key,value):
        if value.get('kind') in ('arg','register'):return key,value['kind'],value['id']
        return erased
    def source(key,value):
        if value.get('type','Variant')=='Variant':return slot(key,value)

    sources=defaultdict(set)
    pending=[]
    sites=[]
    divisions=[]
    for key,method in methods.items():
        for item in statements(method['body']):
            if item['op']=='for':
                # A loop may reuse a register that previously held an int.
                # Only a typed iterator or range proves a numeric element.
                dst=slot(key,item['variable'])
                known=item['iterator'] in ('int','float') or item['source_type']=='int'
                sources[dst].add(None if known else erased)
                continue
            if item['op']=='return':
                dst=(key,'result',0)
                value=item['value']
                if 'number_result' in method:
                    sources[dst].add(None)
                    continue
            elif item['op'] in ('store','do'):
                dst=slot(key,item.get('dst',{}))
                value=item['expr']
            else:continue
            args=value.get('args',())
            inputs=[source(key,arg) for arg in args]
            helper=value.get('helper')
            if helper in ('variantDivide','variantDivideInteger','variantRemainder'):
                divisions.append((key,item['line'],inputs,helper=='variantRemainder'))
                pending.extend(inputs)
            elif value['kind']=='utility' and value['name']=='typeof':
                pending.extend(inputs)
            if helper in ('variantArithmetic','variantNegate','variantDivide','variantDivideInteger'):
                if any(a.get('type')=='float' for a in args):sources[dst].add(None)
                else:sources[dst].update(inputs[:2])
            elif value['kind']=='call':
                callees=set(targets(key[0],value))
                arities={len(methods[callee]['params']) for callee in callees}
                if len(arities)!=1:
                    # A dispatch to different optional arities has no common
                    # position for tags. Account for its untagged arguments.
                    for callee in callees:
                        for i in range(len(inputs)):sources[callee,'arg',i].add(erased)
                    sources[dst].add(source(key,value))
                    continue
                sites.append((value,callees,arities.pop()))
                for callee in callees:
                    sources[dst].add((callee,'result',0))
                    for i,src in enumerate(inputs):sources[callee,'arg',i].add(src)
            elif helper=='variantRemainder':sources[dst].add(None)
            else:sources[dst].add(source(key,value))

    needed=defaultdict(set)
    while pending:
        src=pending.pop()
        if src is None or src is erased:continue
        key,kind,index=src
        if (kind,index) in needed[key]:continue
        needed[key].add((kind,index))
        pending.extend(sources[src])
    for key,slots in needed.items():
        method=methods[key]
        offset=len(method['params'])
        method['number_slots']=sorted(i+(offset if k=='register' else 0) for k,i in slots if k!='result')
        if ('result',0) in slots:method['tag_return']=True
    for site,callees,arity in sites:
        if not any(kind in ('arg','result') for key in callees for kind,_ in needed[key]):continue
        site['number_arity']=arity
        for key in callees:methods[key]['number_context']=True

    # A script root may also be invoked from JS without compiler metadata.
    # Warn when a division has an untyped source in the linked program.
    for (path,name),line,inputs,remainder in divisions:
        stack=list(inputs)
        seen=set()
        while stack:
            src=stack.pop()
            if src is None or src in seen:continue
            if src is erased or not sources[src]:
                code='AMBIGUOUS_REMAINDER' if remainder else 'AMBIGUOUS_DIVISION'
                detail='Variant remainder needs integer operands.' if remainder else 'Variant division needs int or float type information.'
                warnings.append(dict(code=code,where=f'{path}:{line}',feature=name,
                    detail=detail+' Cast untyped numeric inputs explicitly.'))
                break
            seen.add(src)
            stack.extend(sources[src])
