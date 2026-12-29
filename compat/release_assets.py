"""Bind Windows release checks to the three original ZIPs and the compiled SDK."""
import argparse
import os
from pathlib import Path
import re

from suite import HOME, sha
from cli import tree_hash
from toolchain import sha256_file


def verify_assets(root, tag, expected=None):
    if not re.fullmatch(r'v[0-9][0-9A-Za-z.+-]*', tag):
        raise ValueError('Invalid release tag')
    names = (f'gdmini-godot-plugin-{tag}-win64.zip',
             f'gdmini-godot-plugin-{tag}-full-win64.zip', 'gdmini-recorder-4.8-win64.zip')
    sums = (root / 'SHA256SUMS.txt').read_bytes()
    actual = ''.join(f'{sha256_file(root / name)}  {name}\n' for name in names).encode()
    if sums != actual:
        raise ValueError('Release ZIPs disagree with SHA256SUMS.txt')
    digest = sha(sums)
    if expected is not None and digest != expected:
        raise ValueError('Release assets changed since startup checks')
    return digest


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('tag')
    parser.add_argument('--expect', help='original SHA-256 of the tested manifest')
    args = parser.parse_args()
    digest = verify_assets(HOME / 'release-dist', args.tag, args.expect)
    if args.expect is None:
        with Path(os.environ['GITHUB_OUTPUT']).open('a', encoding='utf8') as output:
            print('assets=' + digest, file=output)
            print('sdk=' + tree_hash()[0], file=output)
    print('Verified release manifest', digest)
