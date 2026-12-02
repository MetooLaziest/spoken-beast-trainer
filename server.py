"""Local desktop edition. Audio is processed in RAM, on this host."""
import argparse
import json
import os
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from vosk import KaldiRecognizer, Model, SetLogLevel

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
CACHE = Path(os.environ.get("SBT_CACHE", ROOT / ".cache"))
FOLDERS = {"zh": "vosk-model-small-cn-0.22", "en": "vosk-model-small-en-us-0.15", "ja": "vosk-model-small-ja-0.22"}
MODELS = {}
LOCK = threading.Lock()
SLOTS = threading.BoundedSemaphore(2)
DISTRACTORS = json.loads((WEB / "distractors.json").read_text())
GRAMMAR = {lang: json.dumps([p.get("tokens") or p["text"].lower().strip(".!?") for p in json.loads((WEB / (lang+".json")).read_text())]
                           + DISTRACTORS[lang], ensure_ascii=False) for lang in FOLDERS}
SetLogLevel(-1)

def recognize(lang, pcm):
    with LOCK:
        if lang not in MODELS:
            MODELS[lang] = Model(str(CACHE / FOLDERS[lang]))
        model = MODELS[lang]
    if not pcm:
        return {}
    rec = KaldiRecognizer(model, 16000, GRAMMAR[lang])
    rec.SetWords(True)
    rec.AcceptWaveform(pcm)
    return json.loads(rec.FinalResult())

class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".mjs": "application/javascript"}
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB), **kwargs)

    def do_POST(self):
        parts = urlparse(self.path).path.strip("/").split("/")
        if len(parts)!=3 or parts[0]!="api" or parts[1] not in FOLDERS or parts[2] not in ("ready","score"):
            return self.send_error(404)
        if self.headers.get("Origin") and urlparse(self.headers["Origin"]).netloc != self.headers.get("Host"):
            return self.send_error(403)
        if self.headers.get_content_type() != "application/octet-stream":
            return self.send_error(415)
        try:
            size = int(self.headers.get("Content-Length","0"))
        except ValueError:
            return self.send_error(400)
        if not 0<=size<=320000 or size%2 or (parts[2]=="score") != bool(size):
            return self.send_error(400)
        if not SLOTS.acquire(blocking=False):
            return self.send_error(503)
        try:
            self.connection.settimeout(12)
            data = json.dumps(recognize(parts[1],self.rfile.read(size))).encode()
        except Exception as error:
            print("Recognition error:",type(error).__name__,flush=True)
            return self.send_error(503, "Offline language model unavailable")
        finally:
            SLOTS.release()
        self.send_response(200)
        self.send_header("Content-Type","application/json")
        self.send_header("Content-Length",str(len(data)))
        self.send_header("Cache-Control","no-store")
        self.end_headers()
        self.wfile.write(data)

if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--port",type=int,default=8767)
    args=parser.parse_args()
    print(f"http://127.0.0.1:{args.port}",flush=True)
    ThreadingHTTPServer(("127.0.0.1",args.port),Handler).serve_forever()
