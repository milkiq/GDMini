"""Build-time font shaping and control style preparation for the 2D profile."""
import json
import re
import shutil
import tempfile
from pathlib import Path

import source as _source
from sprites import TEXTURE_TYPES
from source import HERE, check, invoke, read, save, settings, sha
from ui_text import collect_text, constructor_sources, TEXT_CONSTRUCTORS
from ui_rich import RichFonts, hints as rich_hints
from custom_draw_bindings import add_jobs as add_draw_jobs

TEXT_TYPES = TEXT_CONSTRUCTORS
BUTTON_TYPES = ('Button', 'CheckBox', 'CheckButton','OptionButton','MenuButton','ColorPickerButton')
DIALOG_TYPES = ('AcceptDialog','ConfirmationDialog')
FLOW_TYPES = ('FlowContainer', 'HFlowContainer', 'VFlowContainer')
STYLE_TYPES = (*TEXT_TYPES, 'Panel', 'PanelContainer', 'HBoxContainer', 'VBoxContainer', 'MarginContainer',
               'GridContainer', *FLOW_TYPES, 'HSeparator', 'VSeparator', 'HSlider', 'VSlider',
               'ScrollContainer', 'HScrollBar', 'VScrollBar','SplitContainer','HSplitContainer','VSplitContainer')
BUILTIN_FONT_SHA = '55809808749613ed9ef9ad4f61424a14d2aa265d74369ad43403b9761aa6bac4'
MODES = {
    'Label': {'horizontal_alignment': (0, 1, 2), 'vertical_alignment': (0, 1, 2),
              'autowrap_mode':tuple(range(4)), 'text_overrun_behavior':tuple(range(7)),
              'visible_characters_behavior':tuple(range(5))},
    **dict.fromkeys(BUTTON_TYPES, {'alignment': (0, 1, 2), 'action_mode': (0, 1),
                                 'icon_alignment': (0, 1, 2), 'vertical_icon_alignment': (0, 1, 2)}),
    'ProgressBar': {'fill_mode': (0, 1, 2, 3)},
    'ColorPicker': {'color_mode': tuple(range(4)), 'picker_shape': tuple(range(7)), 'alignment': (0, 1, 2)},
    'LinkButton': {'underline':(0,1,2),'action_mode':(0,1),'text_overrun_behavior':tuple(range(7)),
                   'text_direction':(-1,0,1,2,3)},
    'SpinBox': {'alignment':(0,1,2,3),'format_auto_translate_mode':(0,1,2)},
    'FoldableContainer': {'title_alignment':(0,1,2),'title_position':(0,1),
                          'title_text_overrun_behavior':tuple(range(7)),'title_text_direction':(0,1,2,3)},
    **dict.fromkeys(('SplitContainer','HSplitContainer','VSplitContainer'),{'dragger_visibility':(0,1,2)}),
    'LineEdit': {'alignment': (0, 1, 2, 3), 'virtual_keyboard_type': tuple(range(8))},
    'ItemList': {'select_mode': (0,1,2), 'icon_mode': (0,1)},
    'Tree': {'select_mode': (0,1,2)},
    'TextEdit': {'wrap_mode': (0,1), 'autowrap_mode': (0,1,2,3), 'caret_type': (0,1)},
    'HSlider': {'ticks_position': (0, 1, 2, 3)},
    'VSlider': {'ticks_position': (0, 1, 2, 3)},
    'ScrollContainer': {'horizontal_scroll_mode': tuple(range(6)), 'vertical_scroll_mode': tuple(range(6))},
    'TabContainer': {'tab_alignment': (0,1,2), 'tab_sizing': (0,1,2,3), 'tabs_position': (0,1), 'tab_focus_mode': (0,1,2,3)},
    'TabBar': {'tab_alignment': (0,1,2), 'tab_sizing': (0,1,2,3), 'tab_close_display_policy': (0,1,2)},
    'RichTextLabel': {'autowrap_mode': (0, 1, 2, 3), 'horizontal_alignment': (0, 1, 2, 3),
                      'visible_characters_behavior': (0, 1),
                      'vertical_alignment': (0, 1, 2)},
    'TextureButton': {'stretch_mode': tuple(range(7)), 'action_mode': (0, 1)},
    'TextureRect': {'expand_mode': (0, 1, 2), 'stretch_mode': tuple(range(7))},
    'TextureProgressBar': {'fill_mode': tuple(range(9))},
    'NinePatchRect': {'axis_stretch_horizontal': (0, 1, 2), 'axis_stretch_vertical': (0, 1, 2)},
    'HBoxContainer': {'alignment': (0, 1, 2)},
    'VBoxContainer': {'alignment': (0, 1, 2)},
    'AspectRatioContainer': {'alignment_horizontal': (0, 1, 2), 'alignment_vertical': (0, 1, 2),
                             'stretch_mode': (0, 1, 2, 3)},
    **dict.fromkeys(FLOW_TYPES, {'alignment': (0, 1, 2), 'last_wrap_alignment': (0, 1, 2, 3)}),
}

_BAKE = """extends SceneTree
func _initialize():
    var codec = preload("res://font.gd").new()
    var result = []
    for job in JSON.parse_string(FileAccess.get_file_as_string("res://jobs.json")):
        if job.has("base"):
            job.reuse = result[int(job.base)].get("glyphs", {})
        result.append(codec.bake(job))
    var file = FileAccess.open("res://out.json",FileAccess.WRITE)
    file.store_string(JSON.stringify(result))
    file.close()
    quit()
"""


def project_file(project, path):
    check(isinstance(path, str) and path.startswith('res://') and '..' not in path.split('/')
          and '\\' not in path and ':' not in path[6:], 'UI_PATH', 'project.godot', str(path))
    source = (project / path[6:]).resolve()
    check(source.is_relative_to(project.resolve()) and source.is_file(), 'UI_PATH', path, 'missing project file')
    return source


def optional_lines(events):
    # Work on recorder literals, never on comments, GDScript tokens or regular expressions.
    result = set('0123456789-+.%: ')
    variants = set()
    for row in events:
        literals = {}
        for event in row['events']:
            if event['op'] == 'add_or_get_constant':
                c = event['constant']
                if c['t'] == 'String' and isinstance(c.get('v'), str) and not c['v'].startswith(('res://', 'uid://')):
                    result.update(c['v'].split('\n'))
                    # Compact records contribute text even when there is no
                    # constant slot to follow through a later case conversion.
                    if (slot := event.get('out')) is not None:
                        literals[slot] = c['v']
            elif event['op'] == 'write_call_builtin_type' and event.get('method') in ('to_upper', 'to_lower'):
                # Preserve TextServer metrics for predictable case conversions.
                # Leave Unicode mapping to Godot's per-code-point rules.
                base = event['base']
                text = literals.get(base['i']) if base['m'] == 'const' else None
                if text and text.isascii():
                    variants.update((text.upper() if event['method'] == 'to_upper' else text.lower()).split('\n'))
    return sorted(result), variants


def _text_targets(events, scripts):
    """Select only scripts with a UI text sink, preserving their helper literals."""
    targets = {}
    for row in events:
        if scripts is not None and row.get('path') not in scripts:
            continue
        for e in row['events']:
            op = e['op']
            method = e.get('method')
            if op == 'write_set_named' and e.get('name') in ('text','title','dialog_text','ok_button_text','cancel_button_text'):
                kind = e['target'].get('t')
            elif op == 'write_set_member' and e.get('name') in ('text','title','dialog_text','ok_button_text','cancel_button_text'):
                kind = (scripts or {}).get(row.get('path'), {}).get('base', 'UnlinkedScript')
            elif isinstance(method, dict) and method.get('name') in ('set_text','set_title', 'append_text','add_tab',
                    'set_tab_title','add_item','add_icon_item','add_separator','set_item_text','set_placeholder',
                    'add_cancel_button','add_button','set_ok_button_text','set_cancel_button_text',
                    'set_column_title','set_suffix','set_prefix','set_format','set_plural_format','add_check_item','add_icon_check_item','add_radio_check_item',
                    'add_icon_radio_check_item','add_multistate_item','add_submenu_item','add_submenu_node_item',
                    'add_shortcut','add_icon_shortcut','add_check_shortcut','add_icon_check_shortcut',
                    'add_radio_check_shortcut','add_icon_radio_check_shortcut'):
                kind = method.get('class')
            else:
                continue
            if isinstance(kind, str) and kind.startswith('script:'):
                # A typed, non-scene script record (e.g. an importer's line of
                # source code) is not a runtime text widget.
                kind = (scripts or {}).get(kind[7:], {}).get('base', 'UnlinkedScript')
            if kind == 'Button':
                targets.setdefault(row.get('path'), set()).update((*BUTTON_TYPES,*DIALOG_TYPES))
            elif kind in (*DIALOG_TYPES,'Window','Label'):
                targets.setdefault(row.get('path'), set()).update((kind,*DIALOG_TYPES))
            elif kind == 'PopupMenu':
                targets.setdefault(row.get('path'), set()).update(('MenuButton','OptionButton','PopupMenu'))
            elif kind == 'LineEdit':
                targets.setdefault(row.get('path'), set()).update(('LineEdit','SpinBox'))
            elif kind == 'TreeItem':
                targets.setdefault(row.get('path'), set()).add('Tree')
            elif kind in TEXT_TYPES:
                targets.setdefault(row.get('path'), set()).add(kind)
            elif kind in (None, '', 'Variant', 'Object', 'Node', 'Control', 'BaseButton'):
                targets.setdefault(row.get('path'), set()).update(TEXT_TYPES)
    return targets


def extras(project, cfg):
    path = cfg.get('gdmini', {}).get('ui_text')
    if not path:
        return []
    try:
        return project_file(project, json.loads(path)).read_text('utf-8-sig').splitlines()
    except (ValueError, OSError):
        check(False, 'UI_TEXT', 'project.godot/gdmini/ui_text', 'expected a res:// UTF-8 file, one string per line')


def bake(project, jobs, files, allow_dynamic=False):
    """The official editor sees only the selected fonts and a private job file."""
    images = set()
    with _source.temp_dir(prefix='ui-', project=project) as temp:
        work = Path(temp)
        src = work / 'bake'
        src.mkdir()
        (src / 'project.godot').write_text('config_version=5\n', 'utf8')
        (src / 'main.gd').write_text(_BAKE, 'utf8')
        shutil.copyfile(HERE / 'codecs/ui-font.gd', src / 'font.gd')
        for job in jobs:
            digest = BUILTIN_FONT_SHA
            if 'path' in job:
                source = project_file(project, job['path'])
                digest = sha(source.read_bytes())
                name = digest + source.suffix.lower()
                shutil.copyfile(source, src / name)
                job['file'] = 'res://' + name
                # Explicit opt-in. Never infer a project font's redistribution
                # rights from its extension or copy unrelated sibling files.
                notice = source.with_name(source.name + '.LICENSE.txt')
                if notice.is_file():
                    notice = project_file(project, job['path'] + '.LICENSE.txt')
                    data = notice.read_bytes()
                    files['assets/font-' + sha(data) + '.txt'] = data
            if digest == BUILTIN_FONT_SHA:
                files['assets/OpenSans-OFL.txt'] = (HERE / 'codecs/ui-OpenSans-OFL.txt').read_bytes()
        save(src / 'jobs.json', jobs)
        invoke(_source.STOCK, src, work / 'profile', ['--script', 'res://main.gd', '--quit-after', '5'])
        check((src / 'out.json').is_file(), 'FONT_BAKE', 'TextServer', 'missing output')
        fonts = read(src / 'out.json')
        check(len(fonts) == len(jobs), 'FONT_BAKE', 'TextServer', 'missing font')
        for idx_job, (job, font) in enumerate(zip(jobs, fonts)):
            if 'error' in font and allow_dynamic and 'path' not in job:
                size = job['size']
                fonts[idx_job] = {
                    'dynamic': True,
                    'size': size,
                    'height': round(size * 1.4375),
                    'ascent': round(size * 1.125),
                    'outlineSize': job.get('outline', 0),
                    'units': 1,
                    'pages': [],
                    'glyphs': {},
                    'runs': {},
                }
                continue
            check('error' not in font, 'FONT_GLYPH', job['where'], font.get('error', ''),
                  'provide a compatible local FontFile, or check the supported layout settings')
            for i, name in enumerate(font['pages']):
                check(name == f"page-{job['id']}-{i}.png", 'FONT_BAKE', job['where'], 'page identity')
                data = (src / name).read_bytes()
                key = 'assets/' + sha(data) + '.png'
                files[key] = data
                images.add(key)
                font['pages'][i] = key
            # A late page can reference an existing main glyph cell. Only the
            # residual glyphs are rasterized into the package's own atlas.
            if 'base' in job:
                parent = fonts[job['base']]
                inherited = {}
                for glyph in font.pop('reused', []):
                    for group in ('glyphs', 'outline'):
                        if group not in parent:
                            continue
                        cells = []
                        for cell in parent[group][glyph]:
                            if not cell:
                                cells.append([])
                                continue
                            page, *rest = cell
                            if page not in inherited:
                                inherited[page] = len(font['pages'])
                                font['pages'].append(parent['pages'][page])
                            cells.append([inherited[page], *rest])
                        font[group][glyph] = cells
            check(all('|' + text in font['runs'] for text in job['required']),
                  'FONT_BAKE', job['where'], 'incomplete shaped text')
            # Scripts, duplicate() and external callers can all supply new text.
            # Keep project-font bake errors above, but permit host glyphs on a
            # runtime miss unless the project opted into a strict vocabulary.
            if allow_dynamic:
                font['dynamic'] = True
            if job.get('outline', 0):
                font['outlineSize'] = job['outline']
        return {'fonts': fonts, 'images': sorted(images)}


def prepare(project, raw, reg, events=(), package_owners=None):
    cfg = settings(project)
    for setting, value in cfg.get('gui', {}).items():
        if setting.startswith('theme/') and setting != 'theme/custom_font' and value not in ('""', 'null'):
            check(False, 'UI_THEME', 'project.godot/gui/' + setting, 'custom project theme or scaling')
    jobs = {}
    kinds = {}
    files = {}
    # Root text on an instantiated scene can be overridden at the call site.
    overrides = {}
    # An instance root has no native type in PackedScene's local SceneState.
    # Resolve its inherited values before destructive job planning. A styled
    # instance receives its own font job, never a mutation of the base scene.
    views = {}
    def effective(path,relative, stack=()):
        check(path in raw['scenes'] and path not in stack,'SCENE_CYCLE',path,'UI instance')
        props = {}
        style = {}
        script = None
        nodes = raw['scenes'][path]['nodes']
        local = next((n for n in nodes if n['path']==relative),None)
        kind = local['type'] if local else ''
        if not kind:
            base = max((n for n in nodes if 'instance' in n and
                        (relative==n['path'] or relative.startswith(n['path']+'/'))),
                       key=lambda n:len(n['path']),default=None)
            check(base,'INHERITED_NODE',path,relative)
            kind, props, style, script = effective(base['instance'],'.'+relative[len(base['path']):],(*stack,path))
        if local:
            props.update(local['props'])
            style.update(local.get('ui',{}))
            script = local.get('script',script)
        return kind, props, style, script
    owners = package_owners or {}
    events = list(events)
    # Visibility after shaping and wrapped fragments need TextServer cluster
    # indices. Static captions keep the smaller three-field glyph records.
    label_fields=('autowrap_mode','visible_characters','visible_ratio','visible_characters_behavior',
                  'text_overrun_behavior','ellipsis_char','uppercase','lines_skipped','max_lines_visible')
    labels={key for scene in raw['scenes'].values() for n in scene['nodes'] if n['type'] in ('Label','')
            for key,_ in n['props'] if key in label_fields}
    for row in events:
        for e in row['events']:
            method=e.get('method') if isinstance(e.get('method'),dict) else {}
            name=method.get('name') or e.get('function_name') or e.get('name')
            if isinstance(name,str) and name.removeprefix('set_') in label_fields:
                labels.add(name.removeprefix('set_'))
    theme_queries=raw.get('liveTheme',False) or any(
        isinstance(e.get('method'),dict) and e['method'].get('name','').startswith(('get_theme_','has_theme_','remove_theme_','add_theme_'))
        or isinstance(e.get('function_name'),str) and e['function_name'].startswith(('get_theme_','has_theme_','remove_theme_','add_theme_'))
        for row in events for e in row['events'])
    resource_text = collect_text(raw,events,owners)
    constructors = {}
    dynamic = constructor_sources(raw,events)
    rich_uses=rich_hints(events,owners,raw.get('project',{})) if (
        any(kind=='RichTextLabel' for _,kind in dynamic)
        or any(n['type']=='RichTextLabel' for scene in raw['scenes'].values() for n in scene['nodes'])) else {}
    copies_buttons = any(isinstance(e.get('method'),dict) and e['method'].get('class')=='Node'
                         and e['method'].get('name')=='duplicate' for row in events for e in row['events'])
    before_mount = []
    label_jobs = []

    def add_constructors(startup):
        # Constructor calls have no SceneState item. Keep the font bound to
        # their script's logical package and reuse authored 16 px jobs.
        for script,kind in dynamic:
            owner=owners.get(script,'main')
            if (owner=='main')!=startup:continue
            font=raw.get('defaultFont',{})
            key=(owner,font.get('path'),16,0)
            job=jobs.setdefault(key,dict(font,id=len(jobs),size=16,outline=0,
                                         where=script+'#'+kind+'.new',required={''}))
            kinds.setdefault(key,set()).add(kind)
            for text in resource_text(script,{'path':':new:'+kind},None):
                job['required'].update(text.splitlines())
            constructors.setdefault(script,{})[kind]={'fontIndex':job['id'],'package':owner}
            if kind=='Label':
                label_jobs.append((owner,constructors[script][kind],job,None))
            if theme_queries:
                constructors[script][kind].update(themeType=kind,themeKeys=[])
            if kind=='RichTextLabel':
                RichFonts(jobs,kinds,rich_uses,owner,constructors[script][kind],job)

    add_constructors(True)
    for path, scene in raw['scenes'].items():
        for node in scene['nodes']:
            if not node['type'] and (node.get('ui') or 'label_settings' in dict(node['props'])
                                     or not node.get('instance') and {'text','title'} & dict(node['props']).keys()):
                views[id(node)] = effective(path,node['path'])
                continue
            if 'instance' in node:
                props = dict(node['props'])
                text = props.get('text',props.get('title'))
                if isinstance(text, str):
                    overrides.setdefault(node['instance'], []).append((owners.get(path,'main'),node,text))
    # Allocate startup IDs first, even when a later room sorts before the menu.
    # A physical atlas shared by unrelated rooms would pull all its glyphs into startup.
    def order(item):
        owner = owners.get(item[0], 'main')
        return owner != 'main', owner, item[0]
    for path, scene in sorted(raw['scenes'].items(), key=order):
        for node in scene['nodes']:
            kind, props, style, script = views.get(id(node), (node['type'], dict(node['props']), node.get('ui',{}), node.get('script')))
            if kind not in STYLE_TYPES:
                continue
            where = path + '#' + node['path']
            node.pop('ui',None)
            if theme_queries:
                style['themeType']=kind
                style.setdefault('themeKeys',[])
            else:
                style.pop('themeKeys',None)
                style.pop('themeBase',None)
            check('gdmini_ui' not in props, 'UI_FIELD', where, 'private style slot')
            if any(isinstance(v,dict) and 'line' in v for v in style.values()):
                reg.feature('ui_line_paint',where)
            if any(isinstance(v,dict) and ('widths' in v or 'corners' in v or 'expand' in v)
                   for v in style.values()):
                reg.feature('ui_asymmetric',where)
            if kind in ('Label','RichTextLabel') and ('normal' in style or 'focus' in style):
                reg.feature('ui_label_box',where)
                if 'focus' in style:reg.feature('gui_focus',where)
            if 'slice' in style.get('panel', {}) and style['panel']['tint'] != [1, 1, 1, 1]:
                reg.feature('tint', where)
            if kind in TEXT_TYPES:
                size = style.pop('font_size', 16)
                check(type(size) is int and 1 <= size <= 128, 'FONT_SIZE', where, str(size))
                spec = style.pop('font', {})
                outline = style.get('outline_size', 0)
                check(type(outline) is int and 0 <= outline <= 32, 'UI_OUTLINE', where, str(outline))
                key = (owners.get(path, 'main'), spec.get('path'), size, outline)
                job = jobs.setdefault(key, dict(spec, id=len(jobs), size=size, outline=outline, where=where, required={''}))
                kinds.setdefault(key, set()).add(kind)
                texts = [(job, props.get('title' if kind=='FoldableContainer' else 'text', ''))]
                if kind=='Label':
                    settings_ref=props.get('label_settings')
                    assigned=settings_ref.get('path') if isinstance(settings_ref,dict) else None
                    label_jobs.append((key[0],style,job,assigned))
                if kind in ('Label','LinkButton') and props.get('ellipsis_char'):
                    texts.append((job,props['ellipsis_char'][:1]))
                rich={}
                if kind=='RichTextLabel':
                    rich[job['id']]=RichFonts(jobs,kinds,rich_uses,key[0],style,job)
                if kind in ('OptionButton','TabBar','TabContainer','ItemList','MenuButton','PopupMenu'):
                    from ui_items import collect_items
                    texts.extend((job,s) for s in collect_items(node,scene,kind,where))
                if kind=='SpinBox':
                    texts.extend((job,props.get(name,'')) for name in ('prefix','suffix','format','plural_format'))
                if kind in DIALOG_TYPES:
                    texts.extend((job,props.get(name,'')) for name in ('title','dialog_text','ok_button_text','cancel_button_text'))
                if kind in ('LineEdit','TextEdit'):
                    texts.append((job, props.get('placeholder_text', '')))
                    if props.get('secret'):
                        texts.append((job, props.get('secret_character', '•')[:1]))
                texts.extend((job, text) for text in sorted(resource_text(path,node,script)))
                if node['path'] == '.':
                    for owner, instance, text in overrides.get(path, ()):
                        if owner == key[0]:
                            texts.append((job, text))
                            continue
                        # A later scene can override the text of a shared root label.
                        # Override its style slot too, keeping the extra glyphs local.
                        other = (owner, *key[1:])
                        local = jobs.setdefault(other, dict(spec, id=len(jobs), size=size, outline=outline,
                                                            where=where, required={''}))
                        kinds.setdefault(other,set()).add(kind)
                        texts.append((local, text))
                        other_style=dict(style,fontIndex=local['id'])
                        if kind=='Label':
                            label_jobs.append((owner,other_style,local,assigned))
                        if kind=='RichTextLabel':
                            main=rich[job['id']]
                            other_style.pop('richFontIndices',None)
                            for role,font in main.specs.items():
                                if font:other_style[role+'_font']=font
                            for role,value in main.sizes.items():
                                other_style[role+'_font_size']=value
                            rich[local['id']]=RichFonts(jobs,kinds,rich_uses,owner,other_style,local)
                        instance['props'].insert(0, ['gdmini_ui', {'k':'UiStyle','v':other_style}])
                for dest, text in texts:
                    if kind == 'TextEdit' and isinstance(text,str):
                        text=text.replace('\r','').expandtabs(4)
                    check(isinstance(text, str) and '\r' not in text and '\t' not in text
                          and (kind not in BUTTON_TYPES or '\n' not in text), 'UI_TEXT', where, 'invalid text layout')
                    if kind == 'RichTextLabel':
                        effect_names = []
                        raw_effects = props.get('custom_effects')
                        if isinstance(raw_effects, dict) and raw_effects.get('k') == 'Array':
                            for item in raw_effects.get('v', ()):
                                if isinstance(item, dict) and item.get('path') in raw.get('catalog', {}):
                                    tag = raw['catalog'][item['path']].get('bbcode')
                                    if tag:
                                        effect_names.append(tag)
                        rich[dest['id']].add(text,props.get('bbcode_enabled',False),where,effect_names)
                    else:
                        dest['required'].update(text.split('\n'))
                style['fontIndex'] = job['id']
                if kind=='Button' and copies_buttons:
                    default=(key[0],raw.get('defaultFont',{}).get('path'),16,0)
                    if key!=default or any(k in style for k in ('normal','hover','pressed','disabled')):
                        before_mount.append((style,default,job,where))
            if style:
                node['props'].insert(0, ['gdmini_ui', {'k': 'UiStyle', 'v': style}])
    add_constructors(False)
    if label_jobs:
        from ui_label_settings import prepare as prepare_label_settings
        prepare_label_settings(raw,events,owners,jobs,kinds,label_jobs)
    # A newly duplicated Button initially shapes text with its project theme.
    # Once inside the tree its local overrides take effect. Prefer the same
    # default table as Button.new. Additional measurements need no glyph PNG.
    for style,default,source,where in before_mount:
        base=jobs.get(default)
        if base is None or not source['required']<=base['required']:
            key=(*default,'metrics')
            base=jobs.setdefault(key,dict(raw.get('defaultFont',{}),id=len(jobs),size=16,outline=0,
                                          where=where,required={''},metrics_only=True,measure=set()))
            base['measure'].update(source['required'])
            kinds.setdefault(key,set()).add('Button')
        style['initialFontIndex']=base['id']
    strict_baked = bool(cfg.get('gdmini', {}).get('ui_text'))
    draw_words = add_draw_jobs(raw, events, owners, jobs, kinds, strict_baked)
    if jobs:
        reg.feature('fonts', 'shaped UI or custom text')
        more = extras(project, cfg)
        localized = {line for catalog in raw.get('project', {}).get('translations', ())
                     for _, forms in catalog['messages'] for value in ([forms] if isinstance(forms,str) else forms)
                     for line in value.split('\n')}
        targets = _text_targets(events, raw.get('scripts')) if package_owners is not None else None
        for key, job in jobs.items():
            owner = key[0]
            parent = jobs.get(('main', *key[1:]))
            if owner != 'main' and parent is not None and not job.get('metrics_only'):
                job['base'] = parent['id']
            if kinds[key] == {'CanvasItem'}:
                optional, variants = [], set()
            else:
                optional, variants = optional_lines(row for row in events
                    if owners.get(row.get('path'), 'main') in ('main', owner)
                    and (targets is None or targets.get(row.get('path'), set()) & kinds[key]))
            if 'ProgressBar' in kinds[key]:
                # Percentage labels must work in strict exports too.
                job['required'].update('0123456789-%')
            if {'ColorPicker','ColorPickerButton'} & kinds[key]:
                # The lazily created picker and its LineEdits share this atlas.
                job['required'].update('0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ #+-.(),_*')
                job['required'].update(('RGB','HSV','Linear','OK','OKHSL','Hex','Expr','Swatches','Recent Colors'))
            if 'SpinBox' in kinds[key]:
                job['required'].update('0123456789.W+- ,e%()*/=<>Invalid')
                job['clusters']=True
            if set(DIALOG_TYPES) & kinds[key]:
                job['required'].update(('OK','Cancel','Alert!','Please Confirm...','…'))
                job['clusters']=True
            if {'LinkButton','FoldableContainer'} & kinds[key]:
                job['required'].add('…')
                job['clusters']=True
            if 'LineEdit' in kinds[key]:
                job['required'].add('W')
                optional.append('•')
            if {'ItemList','Tree'} & kinds[key]:
                job['required'].add('…')
            if 'Tree' in kinds[key]:
                job['required'].update('0123456789.+- ')
            if {'PopupMenu','MenuButton','OptionButton'} & kinds[key]:
                job['required'].update(spec['name'] for path,spec in raw.get('catalog',{}).items()
                                       if spec.get('kind')=='Shortcut' and spec.get('name')
                                       and owners.get(path,'main') in ('main',owner))
            if 'TextEdit' in kinds[key]:
                job['required'].add(' ')
            if localized:
                # Translation keys can be assembled in script. Include every
                # configured form, even if the source message isn't a literal.
                if strict_baked:
                    job['required'].update(localized)
                else:
                    optional.extend(localized)
            if labels and 'Label' in kinds[key]:
                job['clusters']=True
                if 'text_overrun_behavior' in labels:optional.append('…')
                if 'uppercase' in labels:
                    optional.extend({word.upper() for word in [*job['required'],*optional,*more]})
            job['required'] = sorted(job['required'].union(more))
            tokens = {part for line in job['required'] + optional for part in re.split('[0-9]+', line) if part}
            if {'RichTextLabel', 'LineEdit', 'TextEdit'} & kinds[key] or job.get('clusters'):
                job['clusters'] = True
                tokens.update(ch for line in job['required'] + optional for ch in line)
            job['optional'] = sorted(tokens.union(optional,job.pop('measure',()),draw_words.get(job['id'],())) - set(job['required']))
            remaining = 65536 - sum(map(len, job['required'] + job['optional']))
            check(remaining >= 0, 'FONT_TEXT', job['where'], 'too many startup text characters')
            variants.difference_update(job['required'], job['optional'])
            if not strict_baked and sum(map(len, variants)) <= remaining:
                job['optional'].extend(sorted(variants))
        raw['ui'] = bake(project, list(jobs.values()), files, allow_dynamic=not strict_baked)
        if any(f.get('dynamic') for f in raw['ui']['fonts']):
            reg.feature('tint', 'dynamic font')
        if constructors:raw['ui']['constructors']=constructors
    elif any(k == 'gdmini_ui' for s in raw['scenes'].values() for n in s['nodes'] for k, _ in n['props']):
        raw['ui'] = {'fonts': [], 'images': []}
    return files


def validate(path, spec, raw, reg):
    if spec.get('kind')=='FoldableGroup':
        check(spec.get('dependencies')==[] and type(spec.get('allow_folding_all')) is bool and
              type(spec.get('local')) is bool,'FOLDABLE_GROUP',path,'expected a native foldable group')
        return
    check(spec.get('kind')=='ButtonGroup' and spec.get('dependencies')==[] and
          type(spec.get('allow_unpress')) is bool and type(spec.get('local')) is bool,
          'BUTTON_GROUP',path,'expected a native button group')


def factory(path,spec,imp,q):
    if spec['kind']=='FoldableGroup':
        return 'new '+imp('FoldableGroup')+'('+q(path)+','+q(spec['allow_folding_all'])+')'
    return 'new '+imp('ButtonGroup')+'('+q(path)+','+q(spec['allow_unpress'])+')'


def validate_node(node, raw):
    loc = node['source']
    kind = node['type']
    props = dict(node['props'])
    for key, values in MODES.get(kind, {}).items():
        check(key not in props or type(props[key]) is int and props[key] in values, 'UI_MODE', loc, key)
    if kind in ('ColorPicker','ColorPickerButton'):
        for key in ('edit_alpha','edit_intensity','deferred_mode','can_add_swatches','sampler_visible',
                    'color_modes_visible','sliders_visible','hex_visible','presets_visible'):
            check(key not in props or type(props[key]) is bool, 'UI_MODE', loc, key)
        if 'color' in props:
            color=props['color']
            check(isinstance(color,dict) and color.get('k')=='Color' and isinstance(color.get('v'),list)
                  and len(color['v'])==4 and all(type(n) in (int,float) and abs(n)<float('inf') for n in color['v']),
                  'UI_COLOR',loc,'color')
    if kind in ('GridContainer','Tree'):
        columns = props.get('columns', 1)
        check(type(columns) is int and columns >= 1, 'UI_LAYOUT', loc, 'columns')
    if kind in ('HSlider', 'VSlider'):
        ticks = props.get('tick_count', 0)
        check(type(ticks) is int and ticks >= 0, 'UI_LAYOUT', loc, 'tick_count')
    if kind == 'LineEdit':
        limit = props.get('max_length', 0)
        check(type(limit) is int and limit >= 0, 'UI_LAYOUT', loc, 'max_length')
    if kind == 'Label':
        skipped=props.get('lines_skipped',0)
        check(type(skipped) is int and skipped>=0,'UI_LAYOUT',loc,'lines_skipped')
    if kind == 'ItemList':
        for key in ('fixed_column_width','max_columns'):
            value = props.get(key,0)
            check(type(value) is int and value >= 0,'UI_LAYOUT',loc,key)
        scale=props.get('icon_scale',1)
        check(type(scale) in (int,float) and 0 < scale < float('inf'),'UI_LAYOUT',loc,'icon_scale')
    if kind == 'AspectRatioContainer':
        ratio = props.get('ratio', 1)
        check(type(ratio) in (int, float) and 0 < ratio < float('inf'), 'UI_LAYOUT', loc, 'ratio')
    if kind == 'TextureProgressBar' and props.get('fill_mode') in (4, 5, 8):
        # Radial fills use textured triangles. Custom canvas shaders require quads.
        material = props.get('material')
        if isinstance(material, dict) and not props.get('use_parent_material'):
            check(material.get('k') != 'ShaderMaterial', 'UI_MODE', loc, 'fill_mode',
                  'radial TextureProgressBar fills do not support ShaderMaterial')
    if kind in ('NinePatchRect', 'TextureProgressBar'):
        return
    if kind in TEXT_TYPES:
        style = props.get('gdmini_ui', {}).get('v', {})
        index = style.get('fontIndex', -1)
        check(0 <= index < len(raw['ui']['fonts']), 'UI_FONT', loc, 'missing font')
        for slot in style.get('richFontIndices',{}).values():
            check(type(slot) is int and 0<=slot<len(raw['ui']['fonts']),'UI_FONT',loc,'invalid rich font')
        for key in ('line_spacing', 'paragraph_spacing'):
            check(isinstance(style.get(key, 0), int), 'UI_LAYOUT', loc, key)
    for key in ('texture', 'texture_normal', 'texture_pressed', 'texture_disabled', 'texture_hover', 'texture_focused', 'gdmini_panel_texture', 'icon'):
        value = props.get(key)
        if value is not None:
            check(isinstance(value, dict) and value.get('k') in TEXTURE_TYPES, 'UI_TEXTURE', loc,
                  'expected a linked texture')
    if kind in ('Panel', 'PanelContainer'):
        box = props.get('gdmini_ui', {}).get('v', {}).get('panel', {})
        if 'slice' in box:
            left, top, right, bottom = box['slice']
            x, y, width, height = box['region']
            check('gdmini_panel_texture' in props and min(left, top, right, bottom, x, y) >= 0 and
                  width >= left + right and height >= top + bottom, 'UI_SLICE', loc, 'invalid texture margins')
    for key,expected in (('texture_click_mask','BitMap'),('button_group','ButtonGroup'),('foldable_group','FoldableGroup'),
                         ('label_settings','LabelSettings'),('shortcut','Shortcut')):
        value=props.get(key)
        if value is not None:
            check(isinstance(value,dict) and value.get('k')==expected and
                  raw.get('catalog',{}).get(value.get('path'),{}).get('kind')==expected,
                  'UI_RESOURCE',loc,key,'expected a linked '+expected)
    if kind in ('HBoxContainer', 'VBoxContainer'):
        value = props.get('gdmini_ui', {}).get('v', {}).get('separation', 4)
        check(value >= 0, 'UI_LAYOUT', loc, 'negative separation')
    if kind=='MarginContainer':
        style=props.get('gdmini_ui',{}).get('v',{})
        check(all(type(style.get('margin_'+s,0)) is int for s in ('left','top','right','bottom')),
              'UI_LAYOUT',loc,'expected integer margins')
