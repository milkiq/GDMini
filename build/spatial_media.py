"""Encode 3D delivery media and hand the graph to the shared planner."""
from array import array
import base64
from io import BytesIO
from pathlib import PurePosixPath
import struct
import sys
import zlib

import source
from distribution import package_tables
from packages import package_owners, plan_packages
from source import check, sha
from spatial_script import js


MESH_CHANNELS = ('0', '1', '2', '3', '4', '5', '10', '11', '12', 'morph0', 'morph1', 'morph2')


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


def _hdr_planes(raw, key, spec):
    """Store the four bytes of RGB9_E5 in two opaque PNGs, including mipmaps.

    Native image decoders may premultiply RGBA. An opaque RGB + grayscale pair
    bypasses that conversion and reuses the host's verified image-plane loader.
    """
    w, h = width, height = spec['width'], spec['height']
    expected = 0
    while True:
        expected += w * h * 4
        if w == h == 1:
            break
        w, h = max(1, w // 2), max(1, h // 2)
    check(len(raw) == expected, 'SPATIAL_HDR', key, 'incomplete RGB9_E5 mip chain')
    stride = width * 4
    rows = (len(raw) + stride - 1) // stride
    spec['rgb9e5_height'] = height
    spec['height'] = rows

    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(data, zlib.crc32(kind)))

    def png(mode):
        codec = zlib.compressobj()
        payload = bytearray()
        for i in range(0, len(raw), stride):
            row = raw[i:i + stride].ljust(stride, b'\0')
            if mode == 2:
                line = bytearray(1 + 3 * width)
                for j in range(3):
                    line[1 + j::3] = row[j::4]
            else:
                line = b'\0' + row[3::4]
            payload.extend(codec.compress(line))
        payload.extend(codec.flush())
        header = struct.pack('>IIBBBBB', width, rows, 8, mode, 0, 0, 0)
        return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header) + chunk(b'IDAT', payload) + chunk(b'IEND', b'')

    return png(2), png(0)


def _compact_meshes(ir, encodings):
    """Pack numeric channels losslessly, before assigning them to main or late tables."""
    pending = []
    savings = 0
    for path, spec in ir['catalog'].items():
        for index, surface in enumerate(spec.get('surfaces', [])):
            for key in MESH_CHANNELS:
                values = surface.get(key)
                if not values or len(values) < 64:
                    continue
                tag = 'f'
                if key in ('10', '12'):
                    tag = 'H' if max(values) <= 65535 else 'I'
                try:
                    binary = array(tag, values)
                except (OverflowError, TypeError):
                    continue
                if binary.itemsize != (2 if tag == 'H' else 4):
                    continue
                # Recorder data or future formats can contain wider floats.
                if tag == 'f' and any(a != b for a, b in zip(binary, values)):
                    continue
                before = len(js(values))
                # JS minification can drop leading and trailing zeros. Leave
                # some headroom and keep channels full of small integers plain.
                cost = 3 + ((len(binary) * binary.itemsize + 2) // 3) * 4
                if before <= cost + (len(values) if tag == 'f' else 0):
                    continue
                if sys.byteorder == 'big':
                    binary.byteswap()
                encoded = tag + base64.b64encode(binary).decode('ascii')
                codec = {'f': 'mesh-f32', 'H': 'mesh-u16', 'I': 'mesh-u32'}[tag]
                row = dict(path=path, surface=index, channel=key, before=before, after=cost, codec=codec)
                pending.append((surface, key, encoded, row))
                savings += before - cost - (len(values) if tag == 'f' else 0)
    # Do not link the decoder into tiny games to save just a handful of bytes.
    if savings < 2048:
        return
    ir['packedMeshes'] = True
    for surface, key, encoded, row in pending:
        surface[key] = encoded
        encodings.append(row)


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
            channels = [k for k in MESH_CHANNELS if k in surface]
            metadata = {'material', 'primitive', 'name'}
            check('0' in channels and not set(surface) - set(channels) - metadata,
                  'PACKAGE_DATA', path, 'unexpected mesh channels')
            slot = {'channels': channels, 'asset': table([surface[k] for k in channels], [path], 'mesh')}
            for key in sorted(metadata.intersection(surface)):
                slot[key] = surface[key]
            surfaces.append(slot)
        spec['surfaces'] = surfaces


def deliver(ir, script, graph, paths, target, policy, compact, audio_files=None):
    mini = target not in ('browser', 'module')
    compact = mini if compact is None else compact
    media_options = policy.get('media', {})
    check(isinstance(media_options, dict) and not any(media_options.get(k) for k in ('images', 'audio')), 'PACKAGE_RULE', 'webgl3d',
          'use --compact-3d for platform-specific textures and font subsetting')
    files, fonts, encodings = dict(audio_files or {}), {}, []
    media = {**ir['textures'], **{k: v for k, v in ir['catalog'].items()
                                 if v['kind'] in ('AudioStreamWAV', 'AudioStreamOggVorbis', 'AudioStreamMP3', 'FontFile')}}
    # Imported images exist only in the staged project. Strip their large
    # base64 payloads before scanning text for font subsetting.
    generated = {}
    for key, spec in ir['textures'].items():
        if 'imported_rgb9e5' in spec:
            generated[key] = ('rgb9e5', spec.pop('imported_rgb9e5'))
        elif 'imported_png' in spec:
            generated[key] = ('.png', spec.pop('imported_png'))
        elif 'imported_image' in spec:
            generated[key] = (PurePosixPath(key).suffix.lower(), spec.pop('imported_image'))
    if compact:
        _compact_meshes(ir, encodings)
    text = js(ir) + script if compact and any(v.get('kind') == 'FontFile' for v in media.values()) else None
    for key, spec in sorted(media.items()):
        if spec.get('asset') in files:
            continue  # Verified or extracted by the shared audio codec.
        if key in generated:
            suffix, encoded = generated.pop(key)
            raw = base64.b64decode(encoded, validate=True)
        else:
            check(key in paths, 'MISSING_RESOURCE', key, 'external source file required')
            raw = paths[key].read_bytes()
            suffix = paths[key].suffix.lower()
        body = raw
        mask = None
        codec = 'webp85'
        if suffix == 'rgb9e5':
            body, mask = _hdr_planes(raw, key, spec)
            suffix = '.png'
            codec = 'rgb9e5-png'
            ir['hdrTextures'] = True
        elif key in ir['textures'] and target == 'wechat':
            suffix, body, mask = wechat_image(raw, key, spec, suffix, compact)
            codec = 'jpeg88+alpha-png' if mask else 'png' if suffix == '.png' else 'jpeg88'
        elif key in ir['textures'] and compact and len(raw) > 4096:
            candidate = compact_image(raw, key, spec)
            if candidate:
                suffix, body = '.webp', candidate
        elif spec.get('kind') == 'FontFile' and (compact or target == 'wechat' and suffix != '.ttf'):
            body = compact_font(raw, key, text, target == 'wechat')
            if target == 'wechat':
                suffix = '.ttf'
            codec = 'font-subset' if compact else 'truetype'
        if mask:
            spec['alpha_asset'] = 'assets/' + sha(mask) + '.png'
            files[spec['alpha_asset']] = mask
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
