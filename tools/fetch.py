"""Fetch official recognition models , verifying SHA-256."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import tempfile
from urllib.request import urlopen
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
CACHE = Path(os.environ.get("SBT_CACHE", ROOT / ".cache"))
MODELS = {
    "zh": ("cn-0.22", "3af8b0e7e0f835ae9d414ce5df580237a3cfb08d586c9fbbb0f7ff29ad5b14ba"),
    "en": ("en-us-0.15", "30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498"),
    "ja": ("ja-0.22", "efa092d280153a77615e9e0c7d7283e93e600de3d19d3bec686c57ef19d52eac"),
}
def digest(path):
    sha = hashlib.sha256()
    with path.open("rb") as stream:
        for part in iter(lambda: stream.read(1<<20), b""):
            sha.update(part)
    return sha.hexdigest()

def fetch(name, url, sha):
    dest = CACHE / name
    if dest.is_file() and digest(dest)==sha:
        return dest
    with tempfile.NamedTemporaryFile(dir=CACHE,delete=False) as tmp:
        part = Path(tmp.name)
    try:
        with urlopen(url,timeout=120) as src, part.open("wb") as out:
            shutil.copyfileobj(src,out)
        if digest(part)!=sha:
            raise ValueError("Checksum mismatch: "+name)
        part.replace(dest)
    finally:
        part.unlink(missing_ok=True)
    return dest

if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--lang",choices=list(MODELS)+["all"],default="all")
    args=parser.parse_args()
    CACHE.mkdir(parents=True,exist_ok=True)
    for lang,(name,sha) in MODELS.items():
        if args.lang not in ("all",lang):
            continue
        path=fetch(name+".zip","https://alphacephei.com/vosk/models/vosk-model-small-"+name+".zip",sha)
        with ZipFile(path) as z: z.extractall(CACHE)
