"""Separate source .po files loaded as Resources, independent of the global catalog."""
from source import check

def validate(path,spec,raw,reg):
    check(path.endswith('.po') and not spec.get('dependencies') and
          type(spec.get('locale')) is str and spec.get('locale') and type(spec.get('messages')) is list,
          'TRANSLATION',path,'shared plain translation')
    seen=set()
    for row in spec['messages']:
        check(type(row) is list and len(row)==3 and all(type(v) is str for v in row)
              and tuple(row[:2]) not in seen and all(chr(4) not in s for s in row[:2]),'TRANSLATION',path,'invalid message')
        seen.add(tuple(row[:2]))

def factory(path,spec,imp,q):
    data='packages.data('+q(spec['messages_asset'])+')' if 'messages_asset' in spec else q(spec['messages'])
    return 'new '+imp('Translation')+'('+q(path)+','+q(spec['locale'])+','+data+')'
