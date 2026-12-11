import {capture,rms} from './input.mjs';
export {estimateDb} from './input.mjs';
if (typeof AudioWorkletProcessor !== "undefined") {
  class CommandCapture extends AudioWorkletProcessor {
    constructor() {
      super();
      this.buffer = new Float32Array(1024);
      this.used = 0;
    }

    process(inputs) {
      const input = inputs[0]?.[0];
      if (!input) return true;
      let offset = 0;
      while (offset < input.length) {
        const count = Math.min(input.length - offset, this.buffer.length - this.used);
        this.buffer.set(input.subarray(offset, offset + count), this.used);
        offset += count;
        this.used += count;
        if (this.used === this.buffer.length) {
          this.port.postMessage(this.buffer, [this.buffer.buffer]);
          this.buffer = new Float32Array(1024);
          this.used = 0;
        }
      }
      return true;
    }
  }
  registerProcessor("echo-command-capture", CommandCapture);
}

// A 100 Hz high-pass suppresses motor rumble. Estimate ambient RMS before arming.
export function segmentSpeech(sampleRate, {onSpeech, onVoice, onAudio, onMiss, onCalibrated, longPhrase=()=>false}) {
  const coefficient=Math.exp(-2*Math.PI*100/sampleRate);
  let oldInput=0,oldOutput=0,calibrated=false,calibrationSamples=0;
  let noise=.001,run=0,chunks=[],lead=[],length=0,voiced=0,quiet=0,peak=0;
  let onset=0;
  const ambient=[];
  function reset(){chunks=[];lead=[];length=voiced=quiet=run=peak=0;}
  return (raw,unused,at=performance.now())=>{
    const data=new Float32Array(raw.length);
    for(let i=0;i<raw.length;i++){
      oldOutput=coefficient*(oldOutput+raw[i]-oldInput);
      oldInput=raw[i]; data[i]=oldOutput;
    }
    const power=rms(data);
    if(!calibrated){
      ambient.push(power);calibrationSamples+=data.length;
      if(calibrationSamples>=sampleRate*.48){
        ambient.sort((a,b)=>a-b);
        noise=Math.max(.0005,ambient[Math.floor(ambient.length*.25)]);
        calibrated=true;onCalibrated?.();
      }
      return;
    }
    const loud=power>=Math.max(.003,noise*(chunks.length?1.65:2.4));
    if(!chunks.length){
      lead.push(data);if(lead.length>6)lead.shift();
      if(!loud){run=0;noise+=.045*(power-noise);return;}
      if(run===0)onset=at;
      run+=data.length;
      if(run<sampleRate*.045)return;
      onSpeech?.(onset);
      chunks=lead.slice(0,-1);length=chunks.reduce((n,x)=>n+x.length,0);
    }
    chunks.push(data);length+=data.length;peak=Math.max(peak,power);
    if(loud){voiced+=data.length;quiet=0;onVoice?.(at+1000*data.length/sampleRate);}else quiet+=data.length;
    if(quiet>=sampleRate*(longPhrase()?1.1:.64)){
      if(voiced>=sampleRate*.105 && peak>=Math.max(.005,noise*2.8)){
        const pcm=new Float32Array(length);let offset=0;
        for(const block of chunks){pcm.set(block,offset);offset+=block.length;}
        onAudio(pcm);
      }else onMiss?.('声音太短，已忽略。');
      reset();
    }else if(length>=sampleRate*(longPhrase()?18:9)){
      const tail=chunks.slice(-20).map(rms).sort((a,b)=>a-b);
      noise=Math.max(noise,tail[Math.floor(tail.length*.2)]);
      onMiss?.('环境声音较多，可说「开启专注」。');reset();
    }
  };
}

/** Resolves when onRecord returns false, or rejects on abort/device failure. */
export function listenCommands({ signal, onStatus, onLevel, onRecord, onMiss, onVoice, longPhrase }) {
  return capture({
    signal, onLevel,
    consume(sampleRate, resolve, reject) {
      let processing = false, onset;
      const handle = segmentSpeech(sampleRate, {
        longPhrase, onVoice,
        onCalibrated: () => onStatus?.("listening"),
        onSpeech: at => { onset = at; onStatus?.("speech", at); },
        onMiss: text => { onMiss?.(text); onStatus?.("listening"); },
        onAudio(pcm) {
          processing = true;
          onStatus?.("processing");
          Promise.resolve().then(() => {
            if (signal?.aborted) return false;
            return onRecord({pcm: pcm16(pcm, sampleRate), onset});
          }).then(keepGoing => {
            if (keepGoing === false) { resolve(); return; }
            processing = false;
            if (!signal?.aborted) onStatus?.("listening");
          }, reject);
        },
      });
      return (data, amplitude, at) => {
        if (!processing && !signal?.aborted) handle(data, amplitude, at);
      };
    },
  });
}

export function pcm16(samples, rate) {
  const ratio = rate / 16000;
  // The acoustic model needs a short quiet lead-in to hear initial consonants.
  const lead = 4000;
  const out = new Int16Array(lead + Math.round(samples.length / ratio));
  for (let i = 0; i < out.length - lead; i++) {
    const from = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.max(from+1, Math.floor((i+1)*ratio)));
    let sum = 0;
    for (let j=from; j<end; j++) sum += samples[j];
    out[i+lead] = Math.round(Math.max(-1, Math.min(1, sum / (end-from))) * 32767);
  }
  return out;
}
