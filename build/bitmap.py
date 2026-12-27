"""Native BitMap assets used for precise touch hit tests."""
import re

from source import check


def validate(path, spec, raw, reg):
    width, height, bits = spec.get('width'), spec.get('height'), spec.get('bits')
    check(spec.get('dependencies') == [] and type(width) is int and type(height) is int
          and width > 0 and height > 0 and width * height <= 0x7fffffff and isinstance(bits, str)
          and len(bits) == (width * height + 7) // 8 * 2 and re.fullmatch('[0-9a-f]+', bits),
          'BITMAP_DATA', path, 'expected a packed row-major BitMap')


def factory(path, spec, imp, q):
    args = [path, spec['width'], spec['height'], spec['bits']]
    return 'new ' + imp('BitMap') + '(' + ','.join(map(q, args)) + ')'
