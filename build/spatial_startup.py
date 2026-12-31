"""Emit a self-contained index before the normal spatial package manager exists."""
import zlib

from packages import _ENTRY, _partitions
from source import check, sha
from spatial_script import js


def split_startup(ir, physical, report):
    """Keep the full linked IR for shader checks and feature selection in pack.mjs."""
    if not report['rules'].get('startup_data'):
        return ir
    fields = ('catalog', 'scenes', 'dataFiles', 'scriptLiterals', 'package_manifest')
    table = {key: ir[key] for key in fields if key in ir}
    inline = {key: value for key, value in ir.items() if key not in fields}
    plain = js(table).encode('utf8')
    limit = report['rules']['startup_pack_bytes']
    # Cut bytes, not characters. The host parses only after complete reassembly.
    # Each slice must fit even when zlib cannot shrink it.
    stride = min(8 * 1024 * 1024, limit - len(_ENTRY))
    parts, chunks = [], {}
    for offset in range(0, len(plain), stride):
        chunk = plain[offset:offset + stride]
        key = sha(chunk)
        parts.append(key)
        chunks[key] = chunk
    packed = {key: zlib.compress(chunk, level=9) for key, chunk in chunks.items()}
    packed = {k: v for k, v in packed.items() if len(v) + 96 < len(chunks[k])}
    if sum(len(chunks[k]) - len(v) - 96 for k, v in packed.items()) < 64 * 1024:
        packed.clear()
    files = {**chunks, **packed}

    # Bootstrap roots are not regular gmboot mounts. Including them in the
    # manifest would make it depend on the table containing itself.
    reserved = {name.lower() for name in report['packages']}
    locations = {}
    startup = []
    for index, keys in enumerate(_partitions(files, files, limit), 1):
        name = 'gminit' + str(index)
        check(name not in reserved, 'PACKAGE_CONFLICT', name, 'reserved spatial startup package name')
        root = 'packs/' + name + '/'
        startup.append(name)
        report['subpackages'].append(dict(name=name, root=root))
        physical[root + 'game.js'] = _ENTRY
        members = [root + 'game.js']
        for key in keys:
            body = files[key]
            digest = sha(body)
            asset = 'startup/' + digest + '.bin'
            path = root + asset
            members.append(path)
            physical[path] = body
            item = locations[key] = dict(name=name, path=path, bytes=len(body), crc32=zlib.crc32(body),
                                         plainBytes=len(chunks[key]))
            if key in packed:
                item['encoding'] = 'zlib'
            report['files'][asset] = dict(path=path, package=name, bytes=len(body), sha256=digest,
                                          decoded_bytes=len(chunks[key]), resources=[], consumers=['main'],
                                          roles=['startup_data'])
        size = sum(len(physical[path]) for path in members)
        report['packages'][name] = dict(root=root, bytes=size, files=members,
                                        decoded_bytes=sum(len(chunks[k]) for k in keys))
        report['total_bytes'] += size
    report['startup'] = startup + report.get('startup', [])
    report['startup_data'] = dict(packages=startup, bytes=sum(map(len, files.values())), plain_bytes=len(plain))
    report['logical_digest'] = sha(report['logical_digest'].encode() + plain)
    inline['startupIndex'] = dict(parts=[locations[key] for key in parts], plainBytes=len(plain),
                                  crc32=zlib.crc32(plain), literals=len(ir['scriptLiterals']),
                                  packaged='package_manifest' in table)
    return inline
