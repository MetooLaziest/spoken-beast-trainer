"""Optional: rebuild the bundled eSpeak NG demonstrations with espeakng-loader."""
import ctypes as C
import json
import wave
import argparse
from pathlib import Path
from espeakng_loader import get_data_path, load_library

parser = argparse.ArgumentParser()
parser.add_argument("--english-model", required=True, help="Piper en_US-ljspeech-medium ONNX path with its .onnx.json")
parser.add_argument("--missing-only",action="store_true",help="Generate only newly added lesson audio")
args = parser.parse_args()
from piper import PiperVoice

ROOT = Path(__file__).resolve().parents[1]
lib = load_library()
lib.espeak_Initialize.argtypes = [C.c_int, C.c_int, C.c_char_p, C.c_int]
rate = lib.espeak_Initialize(2, 0, get_data_path().encode(), 0)
if rate <= 0:
    raise SystemExit("Unable to initialize eSpeak NG")
chunks = []
@C.CFUNCTYPE(C.c_int, C.POINTER(C.c_short), C.c_int, C.c_void_p)
def collect(samples, size, events):
    if samples and size:
        chunks.append(C.string_at(samples, 2 * size))
    return 0
lib.espeak_SetSynthCallback(collect)
lib.espeak_Synth.argtypes = [C.c_char_p, C.c_size_t, C.c_uint, C.c_int, C.c_uint, C.c_uint, C.c_void_p, C.c_void_p]
out = ROOT / 'web' / 'audio'
out.mkdir(exist_ok=True)
english = PiperVoice.load(args.english_model)
for item in json.loads((ROOT/'web'/'en.json').read_text()):
    if args.missing_only and (out/(item['id']+'.wav')).is_file(): continue
    with wave.open(str(out/(item['id']+'.wav')), 'wb') as w:
        english.synthesize_wav(item['text'], w)
for lang, voice in [('ja', b'ja')]:
    assert lib.espeak_SetVoiceByName(voice) == 0, lang
    lib.espeak_SetParameter(1, 145, 0)
    for item in json.loads((ROOT/'web'/f'{lang}.json').read_text()):
        if args.missing_only and (out/(item['id']+'.wav')).is_file(): continue
        chunks.clear()
        text = (item.get('reading') or item['text']).encode('utf-8')
        assert lib.espeak_Synth(text, len(text)+1, 0, 1, 0, 1, None, None) == 0
        with wave.open(str(out/(item['id']+'.wav')), 'wb') as w:
            w.setparams((1,2,rate,0,'NONE','not compressed'))
            assert sum(map(len,chunks)) > rate // 2
            w.writeframes(b''.join(chunks))
