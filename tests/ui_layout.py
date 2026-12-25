"""Compare container geometry under deterministic layout changes in stock Godot and JS."""
import json
from pathlib import Path
import random
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

from p5_shared import HOME, STOCK, TESTS, invoke, read, save


def cases(count=1000):
    rng = random.Random(1846)
    flags = (0, 1, 2, 3, 4, 6, 8, 10)
    for index in range(count):
        children = [dict(x=rng.randint(1, 63), y=rng.randint(1, 35), h=rng.choice(flags), v=rng.choice(flags),
                         ratio=rng.choice((.5, 1, 1.5, 2, 3))) for _ in range(1 + index % 7)]
        fractional = index >= count // 2
        for j, child in enumerate(children):
            # Decimal ratios test the engine's real_t accumulation, including
            # residual pixels after freezing a child at its minimum size.
            child['ratio'] += ((7 * j + index) % 5) * .1
            if fractional:
                child['x'] += (j % 4) / 4
                child['y'] += (index % 4) / 4
                child['ratio'] += .125
        yield dict(vertical=bool(index % 2), align=index % 3, reverse=bool(index % 4 < 2), gap=index % 10,
                   w=rng.randint(79, 297) + (.5 if fractional else 0),
                   h=rng.randint(49, 162) + (.25 if fractional else 0), entries=children)


def run(out):
    out = out.resolve()
    out.mkdir(parents=True)
    inputs=list(cases())
    save(out / 'cases.json', inputs)
    with TemporaryDirectory(dir=out) as folder:
        wd = Path(folder)
        src = wd / 'scene'
        src.mkdir()
        (src / 'project.godot').write_text('config_version=5\n', 'utf8')
        shutil.copyfile(out / 'cases.json', src / 'cases.json')
        shutil.copyfile(TESTS / 'ui_layout.gd', src / 'layout.gd')
        invoke(STOCK, src, wd / 'profile', ['--script', 'res://layout.gd', '--quit-after', '80'])
        expected = read(src / 'result.json')
    actual = json.loads(subprocess.check_output(['node', TESTS / 'ui_layout.mjs', out / 'cases.json'], cwd=HOME))
    save(out / 'actual.json', actual)
    save(out / 'expected.json', expected)
    if not len(expected) == len(actual) == 3:
        raise AssertionError('missing layout events')
    for step,(native,js) in enumerate(zip(expected,actual)):
        if not len(native) == len(js) == len(inputs):
            raise AssertionError('missing container cases')
        for index,(a,b) in enumerate(zip(native,js)):
            if a != b:
                raise AssertionError((step,index,inputs[index],a,b))
    save(out/'summary.json', dict(status='passed', cases=len(inputs), states=len(inputs)*3))
    print('PASS UI layout',len(inputs),'cases,',len(inputs)*3,'states')


if __name__ == '__main__':
    run(Path(sys.argv[1]))
