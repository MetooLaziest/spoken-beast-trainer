import {normalize} from './engine.mjs';
const distractors = await (await fetch('/distractors.json')).json();
const native=globalThis.OfflineSpeech;
const waiting=new Map();
let serial=0;
globalThis.speechReply=(id, json)=>{
  const pair=waiting.get(id);
  if (!pair) return;
  waiting.delete(id);
  clearTimeout(pair.timer);
  try { const data=JSON.parse(json); if(data.error) throw Error(data.error); pair.resolve(data); }
  catch(err){pair.reject(err);}
};

export async function recognize(lang, deck, pcm) {
  if (native) {
    let binary='';
    if (pcm) {
      const bytes=new Uint8Array(pcm.buffer,pcm.byteOffset,pcm.byteLength);
      for(let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
    }
    const id=++serial;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{waiting.delete(id);reject(Error('离线模型响应超时，请重试。'));},60000);
      waiting.set(id,{resolve,reject,timer});
      native.request(id,lang,JSON.stringify([...deck.map(c=>c.tokens || normalize(c.text,lang)),...distractors[lang]]),btoa(binary));
    });
  }
  const response=await fetch('/api/'+lang+(pcm?'/score':'/ready'),{method:'POST',body:pcm||null,
    headers:{'Content-Type':'application/octet-stream'},signal:AbortSignal.timeout(60000)});
  if (!response.ok) throw Error('本地识别服务未就绪，请检查语言模型并重试。');
  return response.json();
}
