"""Godot 4.8 <-> both real exports, including packed streams, GCPF and ZIP32."""
import os
import random
import shutil
import subprocess
import tempfile
import zipfile

from p5_shared import HOME, TESTS, Path, save
from source import API, STOCK, invoke, read, toolcheck
from cli import project_build
from package_plugin import assemble_plugin


PRODUCE = '''extends SceneTree
func store(path: String, data: PackedByteArray):
    var file := FileAccess.open("res://" + path, FileAccess.WRITE)
    file.store_buffer(data)
    file.close()

func _initialize():
    var n = load("res://main.tscn").instantiate()
    var raw := FileAccess.get_file_as_bytes("res://input.bin")
    var expected := {"bytes": n.byte_case(), "saves": {}}
    for mode in [0, 1, 3]:
        store("stock%d.bin" % mode, n.encoded(raw, mode))
        expected.saves[str(mode)] = n.save_case(raw, mode)
        var file := FileAccess.open_compressed("res://data%d.gcpf" % mode, FileAccess.WRITE, mode)
        file.store_buffer(raw)
        file.close()
    for size in [1, 15, 16, 264, 65535, 65536]:
        store("fast%d.bin" % size, raw.slice(0, size).compress())
    expected.progress = [n.save_progress(), n.load_progress()]
    expected.pack = n.make_zip(raw)
    expected.reader = n.read_zip()
    expected.foreign = n.declared_zip("res://foreign.zip")
    store("stock.zip", n.zip_bytes())
    store("expected.json", JSON.stringify(expected).to_utf8_buffer())
    n.free()
    quit()
'''

CONSUME = '''extends SceneTree
func _initialize():
    var raw := FileAccess.get_file_as_bytes("res://input.bin")
    for renderer in ["webgl2", "webgl3d"]:
        var prefix: String = "res://" + renderer
        for mode in [0, 1, 3]:
            var bytes := FileAccess.get_file_as_bytes(prefix + "-%d.bin" % mode)
            assert(bytes.decompress(raw.size(), mode) == raw)
            if mode != 0:
                assert(bytes.decompress_dynamic(-1, mode) == raw)
            var file := FileAccess.open_compressed(prefix + "-%d.gcpf" % mode, FileAccess.READ)
            assert(file != null)
            assert(file.get_32() == raw.size())
            assert(file.get_buffer(raw.size()) == raw)
            file.close()
        for size in [1, 15, 16, 264, 65535, 65536]:
            var stream := FileAccess.get_file_as_bytes(prefix + "-fast%d.bin" % size)
            assert(stream.decompress(size) == raw.slice(0, size))
        var progress := FileAccess.open_compressed(prefix + "-progress.gcpf", FileAccess.READ)
        assert(progress.get_var() == {"checkpoint": "森林", "score": 3210, "items": PackedByteArray([0, 7, 255])})
        var sample: Variant = progress.get_var()
        assert(typeof(sample) == TYPE_FLOAT and sample == 1.0)
        progress.close()
        var zip := ZIPReader.new()
        var status := zip.open(prefix + ".zip")
        assert(status == OK)
        var item := "part:".to_utf8_buffer()
        item.append_array(raw)
        assert(zip.read_file("levels/中文.TXT") == item)
        assert(zip.get_compression_level("meta.json") == 1)
        assert(zip.read_file("meta.json").get_string_from_utf8() == '{"v":1}')
        zip.close()
    print("GDMINI_NATIVE_READBACK_OK")
    quit()
'''


def project_at(folder, script):
    folder.mkdir()
    shutil.copy(TESTS / 'web_services/project.godot', folder)
    scene = (TESTS / 'web_services/main.tscn').read_text('utf8').partition('[node name="API"')[0]
    (folder / 'main.tscn').write_text(scene, 'utf8')
    (folder / 'main.gd').write_text(script, 'utf8')


def native(folder, script):
    profile = folder.parent / (folder.name + '-profile')
    invoke(STOCK, folder, profile, ['--editor', '--import'])
    (folder / '__probe.gd').write_text(script, 'utf8')
    return invoke(STOCK, folder, profile, ['--script', 'res://__probe.gd', '--quit-after', '30'])


def export(project, dest, renderer, resources=None):
    result = project_build(project, dest, 'module', renderer=renderer, single_package=True, resources=resources)
    assert result['status'] == 'built', result.get('issues', result)
    return read(dest / 'report/modules.json')


def replay(dest):
    test = subprocess.run(['node', TESTS / 'web_compression.mjs', dest], cwd=HOME,
                          capture_output=True, timeout=60)
    if test.returncode:
        # Node includes the entire line of minified code before its stack.
        raise AssertionError(test.stderr.decode('utf8', 'replace')[-1800:])
    print(test.stdout.decode('utf8').strip(), flush=True)


def run(work):
    addon = work / 'addons/gdmini'
    assemble_plugin(addon, read(HOME / 'package.json')['version'], API)
    sdk = addon / 'sdk'
    script = (TESTS / 'web_compression.gd').read_text('utf8')
    stock, project, reverse = work / 'stock', work / 'project', work / 'reverse'
    project_at(stock, script)
    project_at(project, script)
    project_at(reverse, 'extends Node\n')
    # Large enough for FastLZ level 2, repeated distant matches, long runs,
    # binary NULs, a full 4096-byte boundary and a short final GCPF block.
    chunk = random.Random(548).randbytes(16384)
    raw = (chunk + bytes(32768) + chunk) * 2 + b'hello\x00\xff'
    (stock / 'input.bin').write_bytes(raw)
    (reverse / 'input.bin').write_bytes(raw)
    with zipfile.ZipFile(stock / 'foreign.zip', 'w') as archive:
        archive.writestr('plain.txt', '关卡 🎮', compress_type=zipfile.ZIP_STORED)
        archive.writestr('data/bytes', b'\x00\xfe\x80\x7f', compress_type=zipfile.ZIP_DEFLATED)
    native(stock, PRODUCE)
    declared = ['foreign.zip', 'data0.gcpf', 'data1.gcpf', 'data3.gcpf']
    for name in [*declared, 'stock.zip']:
        shutil.copy(stock / name, project)
    shutil.copy(stock / 'stock.zip', project / 'other.zip')
    shutil.copy(stock / 'data3.gcpf', project / 'stock.gcpf')
    shutil.copy(stock / 'stock3.bin', project / 'stock.gz')
    scope = project / 'gdmini.resources.json'
    save(scope, dict(version=1, dataFiles=['res://' + path for path in declared]))
    plain = work / 'plain'
    project_at(plain, '''extends Node
func read() -> String:
    return FileAccess.get_file_as_bytes("res://sample.bin").hex_encode()
''')
    (plain / 'sample.bin').write_bytes(b'\xff\x00')
    reader = work / 'reader'
    project_at(reader, '''extends Node
func read() -> String:
    var archive := ZIPReader.new()
    if archive.open("res://levels.zip") != OK:
        return ""
    var data := archive.read_file("plain.txt")
    archive.close()
    return data.get_string_from_utf8()
''')
    shutil.copy(stock / 'foreign.zip', reader / 'levels.zip')
    unsafe = work / 'unsafe'
    project_at(unsafe, '''extends Node
func create() -> int:
    var archive := ZIPPacker.new()
    return archive.open("res://unsafe.zip")
''')
    for renderer in ('webgl2', 'webgl3d'):
        dest = work / renderer
        modules = export(project, dest, renderer, scope)
        for name in ('node_modules/pako/dist/pako.mjs', 'dist/compression.js', 'dist/fastlz.js',
                     'dist/compressed-file.js', 'dist/zip-reader.js', 'dist/zip-packer.js', 'dist/zip-format.js'):
            assert modules.get(name, 0) > 0, name
        game = (dest / 'payload/game.mjs').read_text('utf8')
        assert 'Vitaly Puzrin' in game and 'Ariya Hidayat' in game
        linked = read(dest / 'report/linked.json')
        files = linked['dataFiles' if renderer == 'webgl3d' else 'data_files']
        assert set(files) == {'res://' + name for name in [*declared, 'stock.zip', 'stock.gcpf', 'stock.gz']}
        assert {path[6:] for path, f in files.items() if f.get('declared')} == set(declared)
        replay(dest)
        with zipfile.ZipFile(reverse / (renderer + '.zip')) as archive:
            assert archive.testzip() is None
            assert archive.read('levels/中文.TXT') == b'part:' + raw
            assert archive.getinfo('levels/中文.TXT').external_attr >> 16 == 0o100644
            assert archive.getinfo('empty/').external_attr >> 16 == 0o40755
        # Use the packaged SDK for both host bundles, including the WeChat
        # ES2015 preflight. pack.mjs rejects dependencies outside its SDK.
        for target in ('browser', 'wechat'):
            mini = work / (target + '-' + renderer)
            (mini / 'report').mkdir(parents=True)
            for name in ('linked.json', 'generated.mjs'):
                shutil.copy(dest / 'report' / name, mini / 'report')
            subprocess.run(['node', 'build/pack.mjs', mini, target, renderer], cwd=sdk, check=True, timeout=60)
            assert (mini / 'payload/game.js').is_file()
            assert read(mini / 'report/modules.json')['node_modules/pako/dist/pako.mjs'] > 0
        dest = work / ('plain-' + renderer)
        modules = export(plain, dest, renderer)
        leaked = [name for name in modules if any(part in name for part in
                  ('/pako/', 'dist/compress', 'dist/zip-', 'dist/fastlz.js'))]
        assert not leaked, leaked
        game = (dest / 'payload/game.mjs').read_text('utf8')
        for marker in ('Vitaly Puzrin', 'Ariya Hidayat', 'linkedData'):
            assert marker not in game, marker
        dest = work / ('reader-' + renderer)
        modules = export(reader, dest, renderer)
        assert modules.get('dist/zip-reader.js') and modules.get('node_modules/pako/dist/pako.mjs')
        for name in ('dist/fastlz.js', 'dist/compressed-file.js', 'dist/zip-packer.js'):
            assert name not in modules, name
        game = (dest / 'payload/game.mjs').read_text('utf8')
        assert 'Vitaly Puzrin' in game and 'Ariya Hidayat' not in game
        replay(dest)
        blocked = project_build(unsafe, work / ('unsafe-' + renderer), 'module', renderer=renderer,
                                single_package=True, only_check=True)
        assert blocked['status'] == 'blocked' and any(i['code'] == 'FILE_MODE' for i in blocked['issues']), blocked
        print('PASS', renderer, 'SDK browser/WeChat, project write rejection and codec pruning', flush=True)
    assert 'GDMINI_NATIVE_READBACK_OK' in native(reverse, CONSUME)
    print('PASS stock Godot 4.8 read back both exports, including FastLZ levels 1 and 2')


if __name__ == '__main__':
    toolcheck()
    subprocess.run(['node', '--test', TESTS / 'web-compression.test.mjs'], cwd=HOME, check=True, timeout=90)
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-compression-', dir=HOME / '.work') as tmp:
        os.environ['GDMINI_TEMP'] = tmp
        run(Path(tmp))
