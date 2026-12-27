"""Use the same closed file graph for archives as for FileAccess."""
import json
from audio_storage_bindings import user_path, user_prefix
from p6_script_resources import data_path
from source import check


def archive_call(reg,owner,args,loc,body,extra):
    from native_calls import file_operand
    path=args[0]=file_operand(args[0],body)
    check(path['type'] in ('String','StringName','Variant'),'STATIC_ARGUMENT',loc,owner)
    write=owner=='ZIPPacker'
    if owner=='FileAccess':
        flags=args[1]=file_operand(args[1],body)
        check(flags['kind']=='literal' and flags['type']=='int' and flags['value'] in (1,2,7),
              'FILE_MODE',loc,'FileAccess.open_compressed','expected READ, WRITE or WRITE_READ')
        write=flags['value']!=1
    if user_prefix(path,body):
        if path['kind']=='literal':user_path(path['value'],loc)
        return
    check(not write,'FILE_MODE',loc,owner,'write under user://')
    if path['kind']=='literal':
        data_path(path['value'],loc)
        extra['link_file']=True
        extra['linked_data']=True
    else:
        check((reg.resource_scope or {}).get('dataFiles'),'FILE_SCOPE',loc,owner,
              'declare dynamic project paths in gdmini.resources.json dataFiles')


def spatial_archive(compiler,owner,args,loc):
    # Only a literal argument can introduce a new project file. The shared
    # runtime also checks every computed operand against the declared table.
    if not args[0].startswith('"'):return
    path=json.loads(args[0])
    if path.startswith('user://'):
        user_path(path,loc)
        return
    check(owner!='ZIPPacker' and (owner!='FileAccess' or args[1]=='1'),
          'FILE_MODE',loc,owner,'write under user://')
    data_path(path,loc)
    compiler.files.add(path)
    compiler.binary_files.add(path)
    compiler.helpers.add('linkedData')
    if owner=='FileAccess' and len(args)==2:args.append('0')
    args.append('h_linkedData')
