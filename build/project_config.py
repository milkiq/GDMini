"""Read the shared gdmini.json before deriving any build options from it."""
import json
import re

from source import Unsupported, check


TARGETS = ('browser', 'douyin', 'wechat', 'taptap', 'module')
SETTINGS = ('urlCheck', 'es6', 'enhance', 'postcss', 'minified', 'bigPackageSizeSupport',
            'newFeature', 'autoAudits')
HEX_COLOR = re.compile(r'#[0-9a-fA-F]+')
_JSON_TYPES = {dict: 'object', list: 'array', str: 'string', bool: 'boolean', int: 'integer'}


def renderer_for(target, renderer):
    # pack.mjs takes a backend argument, but emits neither backend for modules.
    return 'canvas2d' if target == 'module' and renderer != 'webgl3d' else renderer


def browser_color(value):
    color = value.strip() if isinstance(value, str) else None
    check(color == '' or (color and len(color) - 1 in (3, 4, 6, 8) and HEX_COLOR.fullmatch(color)),
          'CONFIG', 'platforms.browser.backgroundColor', 'expected #RGB, #RGBA, #RRGGBB or #RRGGBBAA')
    return color


def _fields(data, prefix, keys, kind):
    for key in keys:
        if key in data:
            check(type(data[key]) is kind, 'CONFIG', prefix + key, 'expected JSON ' + _JSON_TYPES[kind])


def validate_config(data):
    check(isinstance(data, dict), 'CONFIG', '--config', 'JSON object required')
    _fields(data, '', ('options', 'output', 'platforms', 'packages'), dict)
    _fields(data, '', ('version',), int)
    _fields(data, '', ('target', 'renderer', 'physics'), str)
    check(data.get('version', 1) == 1, 'CONFIG', 'version', 'expected version 1')
    check(data.get('target', 'browser') in TARGETS, 'CONFIG', 'target', 'unknown host')
    check(data.get('physics', 'planck') in ('planck', 'rapier'), 'CONFIG', 'physics', 'choose planck or rapier')
    opts = data.get('options', {})
    _fields(opts, 'options.', ('trusted_plugins', 'single_package', 'compact_3d'), bool)
    _fields(opts, 'options.', ('touch_layout', 'resources', 'import_settings', 'variant'), str)
    output = data.get('output', {})
    _fields(output, 'output.', ('zip',), bool)
    _fields(output, 'output.', ('dir',), str)
    _validate_platforms(data.get('platforms', {}))
    _validate_packages(data.get('packages', {}))
    return data


def _validate_platforms(platforms):
    _fields(platforms, 'platforms.', TARGETS, dict)
    browser = platforms.get('browser', {})
    _fields(browser, 'platforms.browser.', ('title',), str)
    browser_color(browser.get('backgroundColor', ''))
    for host in ('douyin', 'wechat', 'taptap'):
        prefix = f'platforms.{host}.'
        platform = platforms.get(host, {})
        _fields(platform, prefix, ('appid', 'projectname', 'deviceOrientation', 'libVersion',
                                   'openDataContext', 'client_id'), str)
        _fields(platform, prefix, ('showStatusBar', 'iOSHighPerformance'), bool)
        _fields(platform, prefix, ('networkTimeout', 'setting'), dict)
        _fields(platform.get('setting', {}), prefix + 'setting.', SETTINGS, bool)
        _fields(platform.get('networkTimeout', {}), prefix + 'networkTimeout.',
                ('request', 'connectSocket', 'uploadFile', 'downloadFile'), int)
        _fields(platform, prefix, ('navigateToMiniGameAppIdList',), list)
        for index, appid in enumerate(platform.get('navigateToMiniGameAppIdList', [])):
            check(isinstance(appid, str), 'CONFIG', f'{prefix}navigateToMiniGameAppIdList[{index}]',
                  'expected JSON string')


def _validate_packages(rules):
    _fields(rules, 'packages.', ('strict', 'startup_data'), bool)
    _fields(rules, 'packages.', ('strategy', 'prefetch'), str)
    check('strategy' not in rules or rules['strategy'] in ('auto', 'startup'),
          'CONFIG', 'packages.strategy', 'expected auto or startup')
    check('prefetch' not in rules or (rules.get('strategy') == 'auto'
          and rules['prefetch'] in ('manual', 'first_present')),
          'CONFIG', 'packages.prefetch', 'auto strategy accepts manual or first_present')
    _fields(rules, 'packages.', ('version', 'main_budget', 'total_budget', 'startup_pack_bytes'), int)
    check(rules.get('version', 1) == 1, 'CONFIG', 'packages.version', 'expected version 1')
    _fields(rules, 'packages.', ('media',), dict)
    _fields(rules, 'packages.', ('packages',), list)
    media = rules.get('media', {})
    _fields(media, 'packages.media.', ('mesh_zlib',), bool)
    _fields(media, 'packages.media.', ('audio', 'images'), dict)
    _fields(media.get('audio', {}), 'packages.media.audio.', ('mp3_kbps', 'wav_rate', 'wav_to_mp3_kbps'), int)
    _fields(media.get('images', {}), 'packages.media.images.', ('jpeg_quality', 'webp_quality', 'rgb_bits', 'min_bytes'), int)
    names = set()
    for index, group in enumerate(rules.get('packages', [])):
        where = f'packages.packages[{index}]'
        check(isinstance(group, dict), 'CONFIG', where, 'expected JSON object')
        _fields(group, where + '.', ('budget',), int)
        _fields(group, where + '.', ('name', 'prefetch'), str)
        name = group.get('name', '').lower()
        check(name == 'main' or rules.get('strategy') != 'startup',
              'CONFIG', where + '.name', 'startup-only layout cannot include deferred roots')
        check(name and name not in names, 'CONFIG', where + '.name', 'expected a unique package name')
        names.add(name)
        roots = group.get('roots')
        check(isinstance(roots, list) and roots and all(isinstance(root, str) for root in roots),
              'CONFIG', where + '.roots', 'expected a nonempty array of paths')


def _reject_constant(token):
    raise ValueError('invalid JSON number ' + token)


def _unique_keys(pairs):
    data = {}
    for key, value in pairs:
        if key in data:
            raise ValueError('duplicate JSON key ' + key)
        data[key] = value
    return data


def parse_config(raw, *, legacy=False):
    try:
        data = json.loads(raw.decode('utf-8-sig'), parse_constant=_reject_constant, object_pairs_hook=_unique_keys)
    except (ValueError, RecursionError) as exc:
        raise Unsupported('CONFIG', '--config', 'invalid JSON', str(exc)) from exc
    return validate_config({'packages': data} if legacy else data)


def read_config(path):
    try:
        return parse_config(path.read_bytes())
    except OSError as exc:
        raise Unsupported('CONFIG', '--config', 'cannot read configuration', str(exc)) from exc
