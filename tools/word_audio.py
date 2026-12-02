"""Generate the 3000 pretrained Piper demonstrations as indexed WAV bundles."""
import argparse
import audioop
import io
import json
from pathlib import Path
import wave
import zipfile
from piper import PiperVoice

ROOT=Path(__file__).resolve().parents[1]
if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('model');cli.add_argument('--out',type=Path,default=ROOT/'word-audio')
    args=cli.parse_args();args.out.mkdir(parents=True,exist_ok=True)
    voice=PiperVoice.load(args.model)
    words=json.loads((ROOT/'web/words.json').read_text())
    for i in range(0,len(words),100):
        name=args.out/f'{i//100:02}.zip'
        with zipfile.ZipFile(name.with_suffix('.part'),'w',zipfile.ZIP_DEFLATED,compresslevel=4) as pack:
            for word,_ in words[i:i+100]:
                raw=io.BytesIO()
                with wave.open(raw,'wb') as out:voice.synthesize_wav(word,out)
                raw.seek(0)
                with wave.open(raw,'rb') as wav:
                    pcm,_state=audioop.ratecv(wav.readframes(wav.getnframes()),2,1,wav.getframerate(),16000,None)
                data=io.BytesIO()
                with wave.open(data,'wb') as out:
                    out.setparams((1,2,16000,0,'NONE','not compressed'));out.writeframes(pcm)
                pack.writestr('en-vocab-'+word+'.wav',data.getvalue())
        name.with_suffix('.part').replace(name)
        print('Generated',i+100,flush=True)
