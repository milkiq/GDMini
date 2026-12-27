"""Read-only discovery from the stock/Recorder pair, before reachability pruning."""
from pathlib import Path
import json
import re
import shutil
import tempfile

import class_scope
from dependencies import THREADED
from import_settings import declaration
from p6_script_methods import METHODS, method_name
from p6_script_resources import resource_scope, _ASSETS, BINARY_DATA, text_path
from project_config import _unique_keys
from registry import symbol
from source import HOME, Unsupported, check, extract, files, settings, sha


def sites(records):
    for row in records:
        events = row['events']
        _, constructors, _ = class_scope.sites(events)
        line = 0
        constants = {}
        for i, e in enumerate(events):
            op = e['op']
            if op == 'write_newline':
                line = e['line']
            if op == 'add_or_get_constant':
                constants[e['out']] = e['constant']
            args = e.get('arguments', [])
            desc = e.get('method', {})
            owner = desc.get('class') if isinstance(desc, dict) else e.get('class')
            name = desc.get('name') if isinstance(desc, dict) else desc
            receiver = e.get('base', {}).get('t', '')
            kind = None
            if op == 'write_call_gdscript_utility' and e['function'] == 'load':
                if i in constructors:
                    continue
                name, kind = 'load', 'resources'
            elif owner == 'ResourceLoader' and name in ('load', *THREADED):
                kind = 'resources' if name == 'load' else 'staticOnly'
            elif owner == 'SceneTree' and name == 'change_scene_to_file':
                kind = 'staticOnly'
            elif ((owner == 'FileAccess' and name in ('open','open_compressed','get_file_as_string','get_file_as_bytes','get_size','file_exists'))
                  or (owner == 'ZIPReader' and name == 'open')):
                kind = 'dataFiles'
            elif owner == 'ProjectSettings' and name == 'get_global_class_list':
                kind = 'dynamicClasses'
            elif (op == 'write_call' and e.get('function_name') == 'new' and receiver == 'GDScriptNativeClass'
                  and constants.get(e['base'].get('i'),{}).get('native_type') == 'Expression'):
                name, kind = 'Expression.new', 'scriptMetadata'
            elif op == 'write_construct' and e.get('type') == 'Callable' and len(args) == 2:
                name, kind, args = 'Callable', 'dynamicMethods', args[1:]
            else:
                name = method_name(e)
                if receiver in ('Callable','Signal','Array','Dictionary') or receiver.startswith(('Array[','Dictionary[')):
                    continue
                if name in METHODS:
                    kind = 'dynamicMethods'
                elif name in ('get','set') and args and args[0].get('t') != 'int':
                    if name == 'get' and len(args) != 1:
                        continue
                    kind = 'dynamicProperties'
                elif name in ('get_property_list','get_method_list','has_signal'):
                    kind = 'scriptMetadata'
            if not kind:
                continue
            if kind not in ('scriptMetadata','dynamicClasses'):
                if not args or args[0].get('m') == 'const' or e.get('resource_settings'):
                    continue
            yield dict(where=f"{row['path']}:{line}", function=events[0]['function_name'],
                       operation=(owner+'.' if owner else '')+name, kind=kind, receiver=receiver)


def snapshot(path):
    try:
        raw = path.read_bytes()
    except FileNotFoundError:
        return 'missing', {}
    try:
        data = json.loads(raw.decode('utf-8-sig'), object_pairs_hook=_unique_keys)
    except (ValueError,RecursionError) as exc:
        raise Unsupported('RESOURCE_SCOPE',str(path),'invalid JSON',str(exc)) from exc
    resource_scope(data)
    return sha(raw), data


def suggestions(project):
    # Import-only editor scripts are not part of the game trace. Offer opt-in
    # hints only for setting names actually present in an enabled add-on.
    cfg = settings(project)
    enabled = cfg.get('editor_plugins',{}).get('enabled','')
    hints = {}
    for owner in re.findall(r'"res://addons/([A-Za-z0-9_-]+)/plugin\.cfg"', enabled):
        folder = project/'addons'/owner
        if owner == 'gdmini' or folder.resolve() != folder or not (folder/'plugin.cfg').is_file():
            continue
        for path in files(folder):
            if path.suffix != '.gd':
                continue
            body = path.read_text('utf-8-sig', errors='replace')
            for key in re.findall(r"""['"]("""+re.escape(owner)+r"""/(?:[\w-]+/)*(?:check_online|check_for_updates|check_updates|auto_update|check_for_updates_on_startup))['"]""", body):
                section, field = key.split('/',1)
                if field not in cfg.get(section,{}):
                    hints[key] = False
    if hints:
        try:
            return declaration(dict(version=1, settings=hints))
        except Unsupported:
            return None


def candidates(project, capture, kinds):
    scene = capture['scene']
    templates = set(capture['templates'])
    if kinds & {'resources','dataFiles'}:
        for p in files(project):
            key = 'res://'+p.relative_to(project).as_posix()
            if key in ('res://gdmini.json','res://gdmini.resources.json','res://gdmini.import.json','res://gdmini.packages.json'):
                continue
            if 'resources' in kinds and p.suffix[1:].lower() in _ASSETS:
                yield dict(kind='resources',value=key,reason='格式路径匹配' if key in templates else '工程资源')
            elif 'dataFiles' in kinds and text_path(key):
                kind = '二进制' if key.lower().endswith(BINARY_DATA) else '文本'
                yield dict(kind='dataFiles',value=key,reason=kind+'候选，确认可公开')
    metadata = bool(kinds & {'scriptMetadata','dynamicClasses'})
    methods = {}
    for path, script in sorted(scene['scripts'].items()):
        if not path.endswith('.gd') or '::' in path:
            continue
        if metadata or 'dynamicProperties' in kinds:
            for field in sorted(script['fields']):
                if script['field_types'].get(field) not in ('Variant','bool','int','float','String','StringName','Array','Dictionary'):
                    continue
                try:
                    symbol(field,path)
                except Unsupported:
                    continue
                yield dict(kind='dynamicProperties',path=path,value=field,reason='脚本字段')
        if metadata or 'dynamicMethods' in kinds:
            for name in sorted(set(script['methods'])-set(script.get('statics',[]))):
                try:
                    symbol(name,path)
                except Unsupported:
                    continue
                methods.setdefault(name,[]).append(path)
    for name, owners in sorted(methods.items()):
        yield dict(kind='dynamicMethods',value=name,reason=', '.join(owners))
    if metadata:
        yield dict(kind='scriptMetadata',value=True,reason='只公开选中的成员，空方法列表会禁止动态调用')
    if 'dynamicClasses' in kinds:
        for item in sorted(scene.get('scanClasses',[]), key=lambda x:x['path']):
            if item['base']=='RefCounted' and not item.get('is_tool') and not item.get('is_abstract') and item['path'].endswith('.gd'):
                yield dict(kind='dynamicClasses',value=item['path'],reason=item['class']+'，需无参构造')


def propose(original, capture, kinds, options):
    """Only suggest finite matches. Never infer a deny-all method contract."""
    from copy import deepcopy
    draft = deepcopy(original or {'version':1})
    strings = {e['constant']['v'] for row in capture['records'] for e in row['events']
               if e['op']=='add_or_get_constant' and e['constant'].get('t') in ('String','StringName')
               and isinstance(e['constant'].get('v'),str)}
    if not original and kinds and capture['templates']:
        draft['resources'] = capture['templates'][:]
    for option in options:
        key, value = option['kind'], option['value']
        if key not in ('dynamicProperties','dynamicMethods','resources') or value not in strings:
            continue
        option['reason'] = '字节码含同名常量，待核实 · '+option['reason']
        if key == 'dynamicMethods' or key == 'resources':
            # A partial method list can prune live code. Explicit manifests
            # must not silently inherit a broader inferred scope either.
            continue
        fields = draft.setdefault(key,{})
        if isinstance(fields,dict):
            entries = fields.setdefault(option['path'],[])
            if value not in entries:
                entries.append(value)
    if len(draft)>1:
        resource_scope(draft)
        return draft
    return None


def _graph_report(raw, graph, rules, *, partial=False):
    from packages import dependency_summary, package_owners
    owners = package_owners({**raw, 'graph': graph}, rules) if rules and not partial else {}
    summary = dependency_summary(graph)
    summary['deferred'] = sum(name != 'main' for name in owners.values())
    return dict(graph={path: {**node, 'package': owners.get(path, 'main')} if not partial else node
                       for path, node in graph.items()}, dependencies=summary, partial=partial)


def scan_spatial(project, trusted, imports, rules):
    """Inspect the same serialized resources, recorder events and policy as export."""
    import spatial
    from dependencies import spatial_dependencies
    check((project/'project.godot').is_file(), 'NO_PROJECT', str(project), 'project.godot')
    result = dict(version=1, status='scanned', profile='spatial', readOnly=True, sites=[],
                  candidates=[], draft=None, issues=[], graph={}, dependencies={})
    try:
        if imports:
            check(trusted, 'IMPORT_SETTINGS', '--import-settings', 'requires --trusted-plugins')
        raw, records, issues = spatial.extract(project, trusted, declaration(imports) if imports else None)
        result['issues'] = issues
        if not issues:
            raw = {**raw, 'project': spatial.project_settings(project, raw)}
            graph = spatial_dependencies(raw, records)
            result.update(_graph_report(raw, graph, rules))
            result['sites'] = [site for node in graph.values() for site in node.get('dynamic', ())]
            result['coverage'] = ('已分析场景、资源和脚本的引用。无法确定目标的同步读取会保留可能依赖的资源。'
                                  '仅可确认的异步请求可自动延后加载。')
    except Unsupported as err:
        result['issues'] = [err.issue]
    if result['issues']:
        result['status'] = 'blocked'
    return result


def scan(project,path,trusted,imports,*,rules=None,variant=None):
    check((project/'project.godot').is_file(),'NO_PROJECT',str(project),'project.godot')
    rev, original = snapshot(path)
    capture = {}
    result = dict(version=1,status='scanned',path=str(path),revision=rev,existing=original,
                  sites=[],candidates=[],issues=[],draft=None,importSuggestion=suggestions(project))
    try:
        opts={}
        if variant is not None:
            from export_variant import read_variant
            opts['variant'],result['variant']=read_variant(project,variant)
        _, _, issues = extract(project,trusted,resource_scope=original or None,**opts,
                               import_settings=declaration(imports) if imports else None,discovery=capture)
        result['issues'] = issues
    except Unsupported as err:
        result['issues'] = [err.issue]
    if result['issues']:
        result['status'] = 'blocked'
    if 'scene' not in capture:
        return result
    found = list(sites(capture['records']))
    kinds = {s['kind'] for s in found}
    options = list(candidates(project,capture,kinds | ({'resources'} if kinds and capture['templates'] else set())))
    if not result['issues']:
        result['draft'] = propose(original,capture,kinds,options)
    result.update(sites=found,candidates=options,
                  coverage='已读取场景和静态依赖中的编译事件，含未调用函数。动态目标需确认，新增场景后请复扫。')
    # Discovery permits unresolved dynamic calls so the user can complete the
    # existing manifest. Only report ownership for a fully resolved graph.
    if not result['issues'] and 'project' in capture['scene']:
        from dependencies import dependencies
        try:
            graph = dependencies(capture['scene'], capture['records'], discover=True)
            partial = bool({'resources', 'staticOnly', 'dynamicClasses'} & kinds)
            result.update(_graph_report(capture['scene'], graph, rules, partial=partial))
            result['dependencies']['dynamic'] = len(found)
            result['dependencies']['threaded'] += sum(
                s['operation'].split('.')[-1] == 'load_threaded_request' for s in found)
        except Unsupported as err:
            # A partial discovery must still be available to repair an invalid scope.
            result.update(partial=True, graphIssue=err.issue)
    return result


def verify_request(project,path,request):
    check(path.is_relative_to(project) and path.resolve()==path and path.suffix.lower()=='.json'
          and path.parent.is_dir() and not path.is_relative_to(project/'addons')
          and not any(p.startswith('.') for p in path.relative_to(project).parts)
          and path.name.lower() not in ('gdmini.json','gdmini.packages.json','gdmini.import.json'),
          'SCAN_PATH',str(path),'choose a project scope file')
    revision, previous = snapshot(path)
    check(isinstance(request,dict) and request.get('revision')==revision and request.get('path')==str(path),
          'SCAN_CONFLICT',str(path),'stale scan')
    draft = request.get('draft')
    resource_scope(draft)
    def retained(old,new):
        if isinstance(old,dict):
            return isinstance(new,dict) and all(k in new and retained(v,new[k]) for k,v in old.items())
        if isinstance(old,list):
            return isinstance(new,list) and set(old)<=set(new)
        return old==new
    check(retained(previous,draft) and previous.get('includeLinked',False)==draft.get('includeLinked',False),
          'SCAN_CONFLICT',str(path),'only additive changes are allowed')
    return draft


def commit(project,path,request):
    draft = verify_request(project,path,request)
    content = (json.dumps(draft, ensure_ascii=False,indent=2)+'\n').encode('utf8')
    with tempfile.NamedTemporaryFile(dir=path.parent,prefix='.gdmini-',delete=False) as handle:
        pending = Path(handle.name)
    try:
        pending.write_bytes(content)
        verify_request(project,path,request)
        pending.replace(path)
    finally:
        pending.unlink(missing_ok=True)


def install(project):
    src = HOME/'skills/gdmini-adapt'
    dest = project/'.agents/skills/gdmini-adapt'
    check((project/'project.godot').is_file() and dest.resolve()==dest and not dest.exists()
          and (src/'SKILL.md').is_file(),'SKILL_INSTALL',str(dest),'missing source or destination occupied')
    dest.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        staged = Path(tmp)/src.name
        shutil.copytree(src,staged)
        staged.rename(dest)
    return dict(status='installed',path=str(dest))
