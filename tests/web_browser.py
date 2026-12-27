"""Loopback-only HTTP + WebSocket and keyboard integration in real browser exports.

Requires the optional Chrome and Playwright fixtures plus websockets >= 13.
No shared port, public service, device permission or network account is used.
"""
import os
import shutil
import subprocess
import tempfile
import threading
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from p5_shared import HOME, TESTS, Path
from cli import project_build
from source import toolcheck, PIN, RECORDER
from toolchain import verify_recorder
from web_platform import fixture


@contextmanager
def servers():
    from websockets.sync.server import serve

    posts, responses = [], []

    class Echo(BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path != '/events':
                self.send_error(404)
                return
            data = '世界 🌏'.encode()
            self.send_response(202)
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Content-Type', 'text/plain; charset=UTF-8')
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            posts.append((self.path, self.headers.get('X-Test'), self.rfile.read(int(self.headers['Content-Length']))))
            self.do_GET()

        def log_message(self, *_):
            pass

        def end_headers(self):
            self.send_header('Access-Control-Allow-Origin', '*')
            self.send_header('Access-Control-Allow-Headers', 'X-Test, Content-Type')
            self.send_header('Access-Control-Allow-Methods', 'POST, GET, OPTIONS')
            self.send_header('Access-Control-Allow-Private-Network', 'true')
            super().end_headers()

        def do_OPTIONS(self):
            self.send_response(204)
            self.end_headers()

    def socket(client):
        client.send('收到🍏')
        client.send(bytes([0, 255, 2]))
        responses.append((client.subprotocol, client.recv(timeout=8), client.recv(timeout=8)))

    with ThreadingHTTPServer(('127.0.0.1', 0), Echo) as http, \
            serve(socket, host='127.0.0.1', port=0, subprotocols=['test-v1']) as ws:
        workers = [threading.Thread(target=server.serve_forever, daemon=True) for server in (http, ws)]
        for worker in workers:
            worker.start()
        try:
            yield http.server_port, ws.socket.getsockname()[1], posts, responses
        finally:
            http.shutdown()
            ws.shutdown()
            for worker in workers:
                worker.join(2)


DRIVER = '''
func _input(event: InputEvent) -> void:
    if event is InputEventKey and event.is_action_pressed("win_right"):
        print("KEY_DOWN")
    if event is InputEventKey and event.is_action_released("win_right"):
        print("KEY_UP")

func browser_test():
    print("START")
    start("http://127.0.0.1:HTTP_PORT/events")
    START_SOCKET
    var result: Array = await api.request_completed
    var body: PackedByteArray = result[3]
    if result[0] == 0 and result[1] == 202 and body.get_string_from_utf8() == "世界 🌏":
        print("HTTP_OK")
    else:
        print("HTTP_FAIL")
'''
SOCKET = '''
var checked := false

func _process(_delta: float):
    if not checked and peer.get_available_packet_count() >= 2:
        checked = true
        var packets: Array = drain_peer()
        if packets[0] == "收到🍏" and packets[1] == "00ff02":
            print("SOCKET_OK")
        else:
            print("SOCKET_FAIL")
'''


def run(work):
    project = work / 'project'
    fixture(project)
    src = TESTS / 'web_services'
    shutil.copy(src / 'main.tscn', project / 'main.tscn')
    full = verify_recorder(PIN, RECORDER)
    with servers() as (http, ws, posts, responses):
        gd = (src / 'main.gd').read_text('utf8').replace('connect(_received)', 'connect(_received)\n    browser_test()')
        if full:
            gd += '\n' + (src / 'socket.gd.inc').read_text('utf8') + '\n' + SOCKET
        start = f'open_peer("ws://127.0.0.1:{ws}/ws")' if full else ''
        gd += '\n' + DRIVER.replace('HTTP_PORT', str(http)).replace('START_SOCKET', start)
        (project / 'main.gd').write_text(gd, 'utf8')
        destinations = []
        for renderer in ['webgl2', 'webgl3d']:
            dest = work / renderer
            info = project_build(project, dest, 'browser', renderer=renderer, single_package=True)
            assert info['status'] == 'built', info.get('issues', info)
            destinations.append(dest)
        subprocess.run(['node', TESTS / 'web-browser.cjs', str(int(full)), *destinations],
                       cwd=HOME, timeout=55, check=True)
        assert posts == [('/events', '42', '你好🙂'.encode())] * 2, posts
        if full:
            assert sorted(responses) == [('test-v1', 'reply', bytes([0, 100, 255]))] * 2, responses


if __name__ == '__main__':
    toolcheck()
    (HOME / '.work').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='web-browser-', dir=HOME / '.work') as tmp:
        os.environ['GDMINI_TEMP'] = tmp
        run(Path(tmp))
