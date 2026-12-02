import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {wordCards,newVocabulary,currentWord,advanceWord,wordPrompt} from '../web/vocabulary.mjs';
import {nextItem} from '../web/engine.mjs';
const load=file=>JSON.parse(readFileSync(new URL('../web/'+file+'.json',import.meta.url)));
const bank=wordCards(load('words'));
test('3000 distinct word prompts progress from reading to unaided Chinese recall',()=>{
  assert.equal(bank.length,3000);assert.equal(new Set(bank.map(p=>p.id)).size,3000);
  const s=newVocabulary();
  for(let n=0;n<9000;n++){
    const q=currentWord(s,bank);assert.equal(q.stage,Math.floor((n%30)/10));
    assert.equal(q.card.group,Math.floor(n/30));
    const view=wordPrompt(q.card,q.stage);
    if(!q.stage){assert.equal(view.main,q.card.text);assert.equal(view.detail,'');}
    if(q.stage===2){assert.match(view.main,/\p{Script=Han}/u);assert.equal(view.detail,'');assert.doesNotMatch(view.main,/[a-z]/i);}
    advanceWord(s,bank,true);
  }
  assert.equal(currentWord(s,bank),null);assert.equal(s.group,300);
});
test('assisted, skipped, and incorrect attempts never advance mastery, including after reload',()=>{
  let state=newVocabulary();
  for(let i=0;i<20;i++)advanceWord(state,bank,true);
  const q=currentWord(state,bank);assert.equal(q.stage,2);
  state.assisted=q.card.id;state=JSON.parse(JSON.stringify(state));
  assert.equal(advanceWord(state,bank,true).earned,false);
  assert.equal(state.stages[q.card.id],2);
  const other=currentWord(state,bank);advanceWord(state,bank,false);assert.equal(state.stages[other.card.id],2);
});
test('every encounter has translated sentences of increasing length for attack and defense',()=>{
  for(const lang of ['en','ja'])for(const side of ['attack','defend']){
    const deck=load(lang);let previousMax=0;
    for(let rank=1;rank<=6;rank++){
      const rows=deck.filter(p=>p.phase===side&&p.rank===rank);
      assert(rows.length>0);assert(rows.every(p=>p.meaning&&p.text));
      const lengths=rows.map(p=>(p.tokens||p.text).split(/\s+/).length);
      assert(Math.min(...lengths)>=previousMax,lang+side+rank);
      previousMax=Math.max(...lengths);
      assert.equal(nextItem(deck,side,'sentence',null,{},1,Math.random,rank).rank,rank);
    }
  }
});
