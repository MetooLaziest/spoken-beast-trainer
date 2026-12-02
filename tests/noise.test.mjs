import {test} from 'node:test';
import assert from 'node:assert/strict';
import {segmentSpeech} from '../web/mic.mjs';
import {plausibleAttempt} from '../web/engine.mjs';
test('steady motor noise and a short impulse do not produce study attempts; speech over the same floor segments once',()=>{
  const sr=16000, events=[];let tick=0,calibrated=0;
  const gate=segmentSpeech(sr,{onAudio:pcm=>events.push(pcm),onCalibrated:()=>calibrated++});
  function blocks(n,voice=false,click=false){
    for(let b=0;b<n;b++){
      const data=Float32Array.from({length:320},(_,j)=>{
        const t=(tick+j)/sr;
        return .07*Math.sin(2*Math.PI*70*t)+(voice?.13*Math.sin(2*Math.PI*470*t)*(.6+.4*Math.sin(2*Math.PI*6*t)):0)+(click&&j===20?.85:0);
      });gate(data,0,tick/sr*1000);tick+=320;
    }
  }
  blocks(70);blocks(1,false,true);blocks(45);assert.equal(calibrated,1);assert.equal(events.length,0);
  blocks(28,true);blocks(44);assert.equal(events.length,1);
});
test('unrelated room speech, unknown tokens and low-confidence fragments stay out of the notebook',()=>{
  const p={tier:'sentence',text:'Hide under the bridge.'};
  const heard=(s,confidence=90)=>({heard:s,confidence});
  for(const s of ['', '[unk]', 'good morning', 'waterfall'])assert.equal(plausibleAttempt(p,heard(s),'en'),false);
  assert.equal(plausibleAttempt(p,heard('under the bridge'),'en'),true);
  assert.equal(plausibleAttempt(p,heard('good morning',30),'en',true),false);
  assert.equal(plausibleAttempt(p,heard('good morning'),'en',true),true);
});
