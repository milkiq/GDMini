"""Encode 3D delivery media and hand the graph to the shared planner."""
from io import BytesIO
import sys

import source
from distribution import package_tables
from packages import package_owners, plan_packages
from source import check, sha
from spatial_script import js


def compact_image(raw, loc, spec):
    try:
        from PIL import Image, ImageChops
    except ImportError:
        check(False, 'IMAGE_OPTIMIZE_TOOL', loc, 'install Pillow or use --no-compact-3d')
    with Image.open(BytesIO(raw)) as img:
        check(not getattr(img, 'is_animated', False) and img.size == (spec['width'], spec['height']),
              'IMAGE_OPTIMIZE_INPUT', loc, 'dimensions or frame count')
        image = img.convert('RGBA')
    # Preserve the alpha channel and pixel dimensions. This also keeps bitmap
    # hit testing, atlases, image processing and TEXTURE_PIXEL_SIZE consistent.
    out = BytesIO()
    image.save(out, 'WEBP', quality=85, method=4, exact=True)
    if out.tell() >= len(raw):
        return None
    out.seek(0)
    with Image.open(out) as result:
        alpha = ImageChops.difference(image.getchannel('A'), result.convert('RGBA').getchannel('A'))
        check(not alpha.getbbox(), 'IMAGE_OPTIMIZE_OUTPUT', loc, 'alpha changed')
    return out.getvalue()


def wechat_image(raw, loc, spec, suffix, compact):
    """The WeChat game packager can silently discard .webp files.

    Keep small PNGs as-is. For large translucent images use a native JPEG
    plus a lossless grayscale PNG containing the original alpha samples.
    """
    if suffix in ('.png', '.jpg', '.jpeg') and (not compact or len(raw) <= 4096):
        return suffix, raw, None
    try:
        from PIL import Image
    except ImportError:
        check(False, 'IMAGE_OPTIMIZE_TOOL', loc, 'install Pillow for WeChat texture conversion')
    with Image.open(BytesIO(raw)) as image:
        check(not getattr(image, 'is_animated', False) and image.size == (spec['width'], spec['height']),
              'IMAGE_OPTIMIZE_INPUT', loc, 'dimensions or frame count')
        rgba = image.convert('RGBA')
    if not compact or len(raw) <= 4096:
        out = BytesIO()
        rgba.save(out, 'PNG')
        return '.png', out.getvalue(), None
    alpha = rgba.getchannel('A')
    mask = None
    if alpha.getextrema()[0] != 255:
        out = BytesIO()
        alpha.save(out, 'PNG')
        mask = out.getvalue()
    out = BytesIO()
    rgba.convert('RGB').save(out, 'JPEG', quality=88, optimize=True, subsampling=1 if mask else 2)
    if suffix in ('.jpg', '.jpeg') and len(raw) <= out.tell():
        return suffix, raw, None
    if suffix == '.png' and len(raw) <= out.tell() + len(mask or b'') + 1024:
        return '.png', raw, None
    return '.jpg', out.getvalue(), mask


def true_type(font, loc):
    # WeChat accepts .ttf, but not .otf. Convert CFF outlines, keeping the
    # original glyph order, cmap, metrics, names and layout tables.
    if 'glyf' in font:
        return
    check('CFF ' in font and 'fvar' not in font, 'SPATIAL_FONT', loc,
          'WeChat requires a static TrueType or CFF font')
    from fontTools.fontBuilder import FontBuilder
    from fontTools.pens.cu2quPen import Cu2QuPen
    from fontTools.pens.ttGlyphPen import TTGlyphPen
    glyphs = {}
    source_glyphs = font.getGlyphSet()
    for name in font.getGlyphOrder():
        pen = TTGlyphPen(source_glyphs)
        source_glyphs[name].draw(Cu2QuPen(pen, font['head'].unitsPerEm / 1000, reverse_direction=True))
        glyphs[name] = pen.glyph()
    del font['CFF ']
    font.sfntVersion = '\x00\x01\x00\x00'
    builder = FontBuilder(font=font)
    builder.isTTF = True
    builder.setupGlyf(glyphs)
    builder.setupMaxp()


def compact_font(raw, loc, text, wechat=False):
    # The standalone SDK also works with packages installed in the build
    # interpreter. Never download tools or access the network during export.
    for tools in (source.HOME / 'tools/fonttools', source.CACHE / 'spatial-tools'):
        if tools.is_dir() and str(tools) not in sys.path:
            sys.path.append(str(tools))
    try:
        from fontTools import subset
        from fontTools.ttLib import TTFont
    except ImportError:
        check(False, 'SPATIAL_FONT', loc, 'install fonttools for WeChat font conversion' if wechat else
              'install fonttools or use --no-compact-3d')
    font = TTFont(BytesIO(raw), recalcTimestamp=False)
    chars = set(font.getBestCmap())
    if text is not None:
        chars &= set(map(ord, text)) | set(range(32, 127)) | {0x3000, 0x2026, 0xfffd}
        options = subset.Options()
        options.name_IDs = ['*']
        options.name_languages = ['*']
        cutter = subset.Subsetter(options=options)
        cutter.populate(unicodes=sorted(chars))
        cutter.subset(font)
    if wechat:
        true_type(font, loc)
    out = BytesIO()
    font.save(out)
    out.seek(0)
    check(chars <= set(TTFont(out).getBestCmap()), 'SPATIAL_FONT', loc, 'incomplete font subset')
    return out.getvalue()


def _defer_meshes(plan, files, policy):
    """Keep construction, material bindings and channel names in the main JS."""
    meshes = [(path, spec) for path, spec in plan['catalog'].items() if spec.get('surfaces')]
    if not meshes or (not policy.get('packages') and policy.get('strategy') != 'auto'):
        return
    owners = package_owners(plan, policy)
    table = package_tables(plan, files)
    for path, spec in meshes:
        if owners[path] == 'main':
            continue
        surfaces = []
        for surface in spec['surfaces']:
            channels = [k for k in ('0', '1', '3', '4', '5', '12') if k in surface]
            check('0' in channels and not set(surface) - set(channels) - {'material'},
                  'PACKAGE_DATA', path, 'unexpected mesh channels')
            slot = {'channels': channels, 'asset': table([surface[k] for k in channels], [path], 'mesh')}
            if 'material' in surface:
                slot['material'] = surface['material']
            surfaces.append(slot)
        spec['surfaces'] = surfaces


def deliver(ir, script, graph, paths, target, policy, compact):
    mini = target not in ('browser', 'module')
    compact = mini if compact is None else compact
    media_options = policy.get('media', {})
    check(isinstance(media_options, dict) and not any(media_options.values()), 'PACKAGE_RULE', 'webgl3d',
          'use --compact-3d for platform-specific textures and font subsetting')
    files, fonts, encodings = {}, {}, []
    media = {**ir['textures'], **{k: v for k, v in ir['catalog'].items()
                                 if v['kind'].startswith('AudioStream') or v['kind'] == 'FontFile'}}
    text = js(ir) + script if compact else None
    for key, spec in sorted(media.items()):
        check(key in paths, 'MISSING_RESOURCE', key, 'external source file required')
        raw = paths[key].read_bytes()
        suffix = paths[key].suffix.lower()
        body = raw
        mask = None
        codec = 'webp85'
        if key in ir['textures'] and target == 'wechat':
            suffix, body, mask = wechat_image(raw, key, spec, suffix, compact)
            codec = 'jpeg88+alpha-png' if mask else 'png' if suffix == '.png' else 'jpeg88'
            if mask:
                spec['alpha_asset'] = 'assets/' + sha(mask) + '.png'
                files[spec['alpha_asset']] = mask
        elif key in ir['textures'] and compact and len(raw) > 4096:
            candidate = compact_image(raw, key, spec)
            if candidate:
                suffix, body = '.webp', candidate
        elif spec.get('kind') == 'FontFile' and (compact or target == 'wechat' and suffix != '.ttf'):
            body = compact_font(raw, key, text, target == 'wechat')
            if target == 'wechat':
                suffix = '.ttf'
            codec = 'font-subset' if compact else 'truetype'
        if body != raw:
            encodings.append(dict(path=key, before=len(raw), after=len(body) + len(mask or b''), codec=codec))
        asset = 'assets/' + sha(body) + suffix
        files[asset] = body
        spec['asset'] = asset
        if spec.get('kind') == 'FontFile':
            fonts[key] = asset
    plan = dict(ir, graph=graph, font_files=fonts)
    _defer_meshes(plan, files, policy)
    manifest, physical, report = plan_packages(plan, files, policy, target, final_budgets=True)
    report['rules'] = policy
    report['media'] = dict(compact=compact, encodings=encodings,
                           saved=sum(i['before'] - i['after'] for i in encodings))
    for spec in media.values():
        spec['file'] = manifest['assets'][spec.pop('asset')]['path']
        if 'alpha_asset' in spec:
            spec['alpha_file'] = manifest['assets'][spec.pop('alpha_asset')]['path']
    ir['startup'] = manifest.get('startup', []) if mini else []
    # An all-startup game with no external tables needs only the mount list.
    # Tables shared by late meshes can be promoted to main by deduplication.
    if len(manifest['packages']) > 1 or plan.get('package_data'):
        ir['package_manifest'] = manifest
        ir['prefetch'] = report['prefetch']
    return physical, report
