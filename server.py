"""Local desktop edition. Audio is processed in RAM, on this host."""
import argparse
import json
import os
import threading
import re
import zipfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs

from vosk import KaldiRecognizer, Model, SetLogLevel

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
CACHE = Path(os.environ.get("SBT_CACHE", ROOT / ".cache"))
FOLDERS = {"zh": "vosk-model-small-cn-0.22", "en": "vosk-model-small-en-us-0.15", "ja": "vosk-model-small-ja-0.22"}
MODELS = {}
LOCK = threading.Lock()
SLOTS = threading.BoundedSemaphore(2)
DISTRACTORS = json.loads((WEB / "distractors.json").read_text())
GRAMMAR = {lang: json.dumps([p.get("tokens") or re.sub(r"[.,!?]", "", p["text"].lower()) for p in json.loads((WEB / (lang+".json")).read_text())]
                           + DISTRACTORS[lang], ensure_ascii=False) for lang in FOLDERS}
WORDS = json.loads((WEB / "words.json").read_text())
GROUPS = [json.dumps([w for w,_ in WORDS[i:i+10]] + DISTRACTORS["en"]) for i in range(0,len(WORDS),10)]
WORD_PACK = {word: ROOT / "word-audio" / f"{i//100:02}.zip" for i,(word,_) in enumerate(WORDS)}
SetLogLevel(-1)

def recognize(lang, pcm, group=None):
    with LOCK:
        if lang not in MODELS:
            MODELS[lang] = Model(str(CACHE / FOLDERS[lang]))
        model = MODELS[lang]
    if not pcm:
        return {}
    rec = KaldiRecognizer(model, 16000, GRAMMAR[lang] if group is None else GROUPS[group])
    rec.SetWords(True)
    rec.AcceptWaveform(pcm)
    return json.loads(rec.FinalResult())

class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".mjs": "application/javascript"}
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB), **kwargs)

    def do_GET(self):
        match = re.fullmatch(r"/audio/en-vocab-([a-z]+)\.wav",urlparse(self.path).path)
        if not match:
            return super().do_GET()
        pack = WORD_PACK.get(match[1])
        if not pack:
            return self.send_error(404)
        try:
            with zipfile.ZipFile(pack) as archive:
                audio = archive.read(f"en-vocab-{match[1]}.wav")
        except (KeyError, OSError, zipfile.BadZipFile):
            return self.send_error(503, "Word audio pack unavailable")
        self.send_response(200)
        self.send_header("Content-Type","audio/wav")
        self.send_header("Content-Length",str(len(audio)))
        self.end_headers()
        self.wfile.write(audio)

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
        group = parse_qs(urlparse(self.path).query).get("group",[None])[0]
        if group is not None:
            if parts[1] != "en" or not re.fullmatch(r"[0-9]{1,3}",group) or int(group)>=len(GROUPS):
                return self.send_error(400)
            group=int(group)
        if not 0<=size<=615000 or size%2 or (parts[2]=="score") != bool(size):
            return self.send_error(400)
        if not SLOTS.acquire(blocking=False):
            return self.send_error(503)
        try:
            self.connection.settimeout(12)
            data = json.dumps(recognize(parts[1],self.rfile.read(size),group)).encode()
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
