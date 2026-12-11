import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assess,record,resolveTurn,nextItem} from '../web/engine.mjs';
const read=l=>JSON.parse(readFileSync(new URL('../web/'+l+'.json',import.meta.url)));
test('every course supplies words and sentences for both actions with playable examples',()=>{
  for(const lang of ['en','ja']) {
    const deck=read(lang);
    for(const phase of ['attack','defend']) for(const tier of ['word','sentence']){
      const p=nextItem(deck,phase,tier,null,{});
      assert.equal(p.phase,phase);assert.equal(p.tier,tier);
      assert.notEqual(nextItem(deck,phase,tier,p.id,{}).id,p.id);
    }
    for(const p of deck) assert.equal(readFileSync(new URL('../web/audio/'+p.id+'.wav',import.meta.url)).subarray(0,4).toString(),'RIFF');
  }
});
const result=(text,conf=1)=>({text,result:text.split(' ').map(word=>({word,conf}))});
test('wrong words, missing words, silence and uncertain words cannot pass',()=>{
  const p={text:'Hide under the bridge.'};
  assert(assess(p,result('hide under the bridge'),'en').pass);
  for(const s of ['hide under bridge','hide under the river','', 'the bridge under hide'])
    assert.equal(assess(p,result(s),'en').pass,false);
  const low=result('hide under the bridge');low.result[1].conf=.3;
  assert.equal(assess(p,low,'en').pass,false);
  assert(assess({text:'水をください。'},result('水 を ください'),'ja').pass);
});
test('only a successful utterance triggers its attack or dodge strength',()=>{
  for(const [tier,hit,loss] of [['word',14,5],['sentence',28,0]]){
    const b={hp:64,enemy:56,phase:'attack'};
    resolveTurn(b,tier,true);assert.equal(b.enemy,56-hit);
    resolveTurn(b,tier,true);assert.equal(b.hp,64-loss);
    resolveTurn(b,tier,false);assert.equal(b.enemy,56-hit);
    resolveTurn(b,tier,false);assert.equal(b.hp,64-loss-16);
  }
  assert.equal(resolveTurn({hp:8,enemy:30,phase:'defend'},'word',false),'lost');
  assert.equal(resolveTurn({hp:64,enemy:14,phase:'attack'},'word',true),'won');
});
test('retries update one notebook entry and track most recent attempt',()=>{
  const p=read('en')[0], b={};
  record(b,p,{pass:false,confidence:40});record(b,p,{pass:true,confidence:87});
  assert.equal(b[p.id].tries,2);assert.equal(b[p.id].hits,1);assert.equal(b[p.id].lastPass,true);
});
import {encounter,enemyMove} from '../web/engine.mjs';
test('opponent rank advances difficulty, damage, vocabulary and mandatory defensive cues',()=>{
  for(const lang of ['ja','en']){
    let prevHp=0;
    for(let wins=0;wins<6;wins++){
      const b=encounter(wins),deck=read(lang);assert.equal(b.rank,wins+1);
      assert.equal(b.level,Math.floor(wins/2)+1);
      assert(b.maxEnemy>prevHp);prevHp=b.maxEnemy;
      const cues=Array.from({length:6},()=>enemyMove(b));assert(cues.includes('word')&&cues.includes('sentence'));
      for(const phase of ['attack','defend'])for(const tier of ['word','sentence']){
        const item=nextItem(deck,phase,tier,null,{},b.level);assert.equal(item.level,b.level);
      }
    }
    assert.equal(encounter(500).rank,6);
  }
});

import {monsters,partnerStats,victoryXp,technique} from '../web/engine.mjs';
test('partner gains health and damage from accumulated victories',()=>{
  const xp=[1,2,3].reduce((sum,rank)=>sum+victoryXp(rank),0);
  assert.equal(partnerStats(29).level,1);
  assert.deepEqual(partnerStats(xp),{level:2,maxHp:68,bonus:2});
  const b=encounter(3,0,xp);
  assert.equal(b.hp,68);
  resolveTurn(b,'word',true);assert.equal(b.maxEnemy-b.enemy,16);
});
test('six silhouettes rotate at max difficulty and have distinct light and heavy moves',()=>{
  const rivals=Array.from({length:6},(_,n)=>encounter(6+n).rival);
  assert.equal(new Set(rivals.map(i=>monsters[i].id)).size,6);
  for(const {id} of monsters){
    assert.notEqual(technique(id,'word').name,technique(id,'sentence').name);
    assert.ok(readFileSync(new URL('../web/art/'+id+'-front.webp',import.meta.url)).length>0);
  }
});
