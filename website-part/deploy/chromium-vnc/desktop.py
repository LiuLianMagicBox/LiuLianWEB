"""One socket-activated Chromium desktop, inside the service's private namespaces."""

import json
import os
from pathlib import Path
import re
import secrets
import signal
import socket
import subprocess
import sys
from urllib.parse import urlsplit


def read_request(client):
    # Leave the remainder of the stream untouched for the RFB bridge.
    with client.makefile('rb', buffering=0) as stream:
        line = stream.readline(8192)
    if not line.endswith(b'\n'):
        raise ValueError('invalid request')
    request = json.loads(line)
    url, token = request['url'], request['token']
    width, height = request['width'], request['height']
    target = urlsplit(url)
    if (target.scheme not in ('http', 'https') or not target.hostname or target.username is not None
            or len(url.encode()) > 4096 or not re.fullmatch('[0-9a-f]{48}', token)
            or type(width) is not int or not 640 <= width <= 1920
            or type(height) is not int or not 480 <= height <= 1080):
        raise ValueError('invalid desktop parameters')
    return url, token, width, height


def main():
    # A PID namespace's init ignores terminating signals without a handler.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    signal.signal(signal.SIGALRM, lambda *_: sys.exit('desktop startup timed out'))
    signal.alarm(20)
    client = socket.socket(fileno=0)
    url, token, width, height = read_request(client)
    # Neither the requested URL nor the proxy capability belongs in argv or logs.
    profile = Path('/tmp/profile/Default')
    profile.mkdir(parents=True)
    (profile / 'Preferences').write_text(json.dumps({
        'session': {'restore_on_startup': 4, 'startup_urls': [url]},
    }))
    Path('/tmp/proxy').symlink_to(f'/proxy/{token}.sock')
    children = []

    def start(command, **kwargs):
        kwargs.setdefault('stdin', subprocess.DEVNULL)
        children.append(subprocess.Popen(command, **kwargs))

    start(['socat', 'TCP4-LISTEN:3128,bind=127.0.0.1,fork,reuseaddr,max-children=128',
           'UNIX-CONNECT:/tmp/proxy'], stderr=subprocess.DEVNULL)

    Path(os.environ['XAUTHORITY']).touch(mode=0o600)
    subprocess.run(['xauth', 'add', ':0', '.', secrets.token_hex(16)], stdin=subprocess.DEVNULL, check=True)
    reader, writer = os.pipe()
    start([
        'Xtigervnc', ':0', '-displayfd', str(writer), '-geometry', f'{width}x{height}',
        '-depth', '24', '-auth', os.environ['XAUTHORITY'], '-nolisten', 'tcp', '-noreset',
        '-desktop', 'Chromium', '-rfbport', '-1', '-rfbunixpath', '/tmp/rfb',
        '-SecurityTypes', 'None', '-AcceptSetDesktopSize=0', '-AcceptCutText=0',
        '-SendCutText=0', '-SendPrimary=0', '-SetPrimary=0', '-MaxDisconnectionTime=15',
    ], pass_fds=(writer,))
    os.close(writer)
    with os.fdopen(reader, 'rb') as display:
        if display.readline() != b'0\n':
            raise RuntimeError('X server failed to start')

    start(['openbox', '--config-file', '/openbox.xml'])
    start([
        '/usr/lib/chromium/chromium', '--user-data-dir=/tmp/profile', '--ozone-platform=x11',
        '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
        '--disable-gpu', '--disable-quic', '--disable-dev-shm-usage', '--password-store=basic',
        '--start-maximized', f'--window-size={width},{height}', '--window-position=0,0',
        '--proxy-server=http://127.0.0.1:3128', '--proxy-bypass-list=<-loopback>',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    ], stderr=subprocess.DEVNULL)
    start(['socat', '-t0', 'STDIO', 'UNIX-CONNECT:/tmp/rfb'], stdin=client, stdout=client)
    client.close()
    signal.alarm(0)
    # PID 1 also reaps orphaned Chrome helpers. Only a primary process ending
    # should tear down the desktop and every other process in this namespace.
    while True:
        pid, status = os.wait()
        for child in children:
            if child.pid == pid:
                if status:
                    print(f'{child.args[0]} exited with status {os.waitstatus_to_exitcode(status)}',
                          file=sys.stderr)
                return


if __name__ == '__main__':
    main()
