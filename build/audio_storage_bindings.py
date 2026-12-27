"""Keep local save slots out of the project data-file inventory."""
import re
from source import check


def user_file(reg,result,where,body,file_operand):
    args=result['args']
    path=args[0].get('value')
    if args[0]['kind']!='literal' or not isinstance(path,str) or not path.startswith('user://'):
        return False
    name=path[7:]
    check(len(name)<=96 and re.fullmatch(r'[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*',name),
          'FILE_PATH',where,path,'expected a flat user:// save name, up to 96 ASCII letters, digits, dots, underscores or dashes')
    if result['name']=='open':
        flags=file_operand(args[1],body)
        check(flags['kind']=='literal' and flags['type']=='int' and flags['value'] in (1,2),
              'FILE_MODE',where,path,'expected FileAccess.READ or FileAccess.WRITE')
        args[1]=flags
    reg.feature('user_storage',where)
    result['user_file']=True
    return True
