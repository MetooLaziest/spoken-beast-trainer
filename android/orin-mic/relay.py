"""Expose only the microphone side of XiaoFang's onboard media bridge to its chest."""
import audioop
import re
import threading
import time
import wave
import base64
import binascii
import hashlib
import hmac
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from uuid import UUID


CHEST_IP = '192.168.50.3'
ORIN_IP = '192.168.50.1'
ROUTES = {
    ('POST', '/robot-mic/start'): '/start?camera=rk3588',
    ('GET', '/robot-mic/poll'): '/poll',
    ('POST', '/robot-mic/stop'): '/stop',
}


class Microphone(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        # Polling is frequent. Neither credentials nor audio belong in logs.
        pass

    def reply(self, status, data=b'', mime='text/plain; charset=utf-8'):
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        try:
            self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def handle_mic(self):
        route = ROUTES.get((self.command, self.path))
        sample = re.fullmatch(r"/robot-mic/example/((?:en|ja)-[a-z-]{1,32})", self.path) if self.command == "POST" else None
        if route is None and not sample:
            return self.reply(404)
        token = self.headers.get('X-Echo-Token', '')
        if self.client_address[0] != CHEST_IP or not hmac.compare_digest(
                token.encode(), self.server.game_token):
            return self.reply(403)
        try:
            session = UUID(self.headers.get('X-Echo-Session', ''))
        except ValueError:
            return self.reply(400)
        # Give game leases a distinct ID space, separate from robot calls.
        call = UUID(bytes=hmac.digest(self.server.game_token, session.bytes, hashlib.sha256)[:16], version=4)
        headers = {'X-Xiaofang-Key': self.server.bridge_key, 'X-Xiaofang-Call': str(call)}
        if sample:
            return self.example(sample[1], headers, self.headers.get("X-Example-Only") == "1")
        request = Request(f'http://{ORIN_IP}:19091{route}', method=self.command, headers=headers)
        try:
            with urlopen(request, timeout=25 if self.path.endswith('/start') else 12) as result:
                if route == '/poll':
                    data = base64.b64decode(json.load(result)['audio'], validate=True)
                    return self.reply(200, data, 'application/octet-stream')
                return self.reply(200)
        except HTTPError as error:
            with error:
                self.reply(error.code if error.code in (409, 503) else 502)
        except (URLError, OSError, ValueError, KeyError, binascii.Error):
            self.reply(502)

    def example(self, name, headers, standalone):
        path = Path(__file__).parent / 'audio' / (name + '.wav')
        if not path.is_file():
            return self.reply(404)
        if not self.server.speaker_lock.acquire(blocking=False):
            return self.reply(409)
        acquired = False
        def post(route, data=b''):
            with urlopen(Request(f'http://{ORIN_IP}:19091/{route}', data=data, headers=headers),timeout=25) as response:
                response.read()
        try:
            if standalone:
                post('start?camera=rk3588')
                acquired = True
            with wave.open(str(path)) as wav:
                if wav.getnchannels()!=1 or wav.getsampwidth()!=2 or wav.getnframes()>wav.getframerate()*10:
                    raise ValueError('unsupported sample')
                pcm,_=audioop.ratecv(wav.readframes(wav.getnframes()),2,1,wav.getframerate(),24000,None)
            # Bound the chassis speaker queue and allow each chunk to play out.
            for start in range(0,len(pcm),4800):
                block=pcm[start:start+4800]
                post('speaker',block)
                time.sleep(len(block)/48000)
            time.sleep(0.25)
            status = 200
        except HTTPError as exc:
            status = 409 if exc.code==409 else 502
        except (OSError, ValueError, wave.Error):
            status = 502
        finally:
            try:
                if acquired:
                    post('stop')
            except OSError:
                pass
            self.server.speaker_lock.release()
        self.reply(status)

    do_GET = do_POST = handle_mic


def main():
    home = Path.home()
    game_token = Path(os.getenv('ECHO_MIC_TOKEN_FILE', home / '.config/spoken-beast-trainer/mic-token')).read_bytes().strip()
    bridge_key = Path(os.getenv('ECHO_BRIDGE_KEY_FILE', home / 'xiaofang-media-bridge/key')).read_text().strip()
    if len(game_token) != 64 or not bridge_key:
        raise ValueError('Missing microphone pairing credentials')
    with ThreadingHTTPServer((ORIN_IP, 18769), Microphone) as server:
        server.speaker_lock = threading.Lock()
        server.game_token = game_token
        server.bridge_key = bridge_key
        server.serve_forever()


if __name__ == '__main__':
    main()
