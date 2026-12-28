"""Keep local save slots out of the project data-file inventory."""
import re
from source import check


def user_prefix(value,body,temporary=False):
    """Prove the leading scheme without treating the suffix as a host path."""
    index=len(body)
    while True:
        if value['kind']=='literal':
            path=value.get('value')
            return isinstance(path,str) and path.startswith('user://')
        if value['kind']=='binary' and value['operator'] in ('+','%'):
            value=value['left']
        elif value['kind']=='collection' and value.get('helper') in ('formatValues','formatSingle','formatText','stringPathJoin'):
            value=value['args'][0]
        elif value['kind']=='call' and value.get('helper')=='stringPathJoin':
            value=value['base']
        elif temporary and value['kind']=='call' and value.get('name') in ('get_path','get_path_absolute','get_current_dir'):
            value=value['base']
            if value.get('temporary_owner'):return True
        elif temporary and value.get('temporary'):
            return True
        elif value['kind']=='register':
            while index:
                index-=1
                stmt=body[index]
                if stmt['op'] in ('if','for','while','default'):return False
                dst=stmt.get('dst',{})
                if dst.get('kind')=='register' and dst['id']==value['id']:
                    value=stmt['expr']
                    break
            else:return False
        else:return False


def user_path(path,where):
    name=path[7:]
    check(path.startswith('user://') and len(name)<=512 and all(0<len(part)<=96 and part==part.strip()
          and not (part.startswith('.') or part.endswith('.') or '..' in part)
          and not re.search(r'[\x00-\x1f\x7f\\:*?"<>|]',part) for part in name.split('/')),
          'FILE_PATH',where,path,'expected canonical user:// save names with up to 96 characters per component')


def user_file(reg,result,where,body,file_operand):
    args=result['args']
    if not user_prefix(args[0],body):
        if not user_prefix(args[0],body,True):return False
        # A temporary DirAccess can subsequently change to a project directory.
        # Do not turn its current path into permission for dynamic project reads.
        result['temporary_path']=True
    path=args[0].get('value','user://…')
    if args[0]['kind']=='literal':user_path(path,where)
    if result['name']=='open':
        flags=file_operand(args[1],body)
        check(flags['kind']=='literal' and flags['type']=='int' and flags['value'] in (1,2,3,7),
              'FILE_MODE',where,path,'expected FileAccess.READ, WRITE, READ_WRITE or WRITE_READ')
        args[1]=flags
    reg.feature('user_storage',where)
    result['user_file']=True
    return True
