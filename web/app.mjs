import {playTurn} from './battle-fx.mjs';
import {monsters,assess,normalize,record,nextItem,resolveTurn,encounter,enemyMove,plausibleAttempt,technique,partnerStats,victoryXp} from './engine.mjs';
import {GROUP_SIZE,STAGE_NAMES,wordCards,newVocabulary,groupCards,currentWord,wordPrompt,advanceWord} from './vocabulary.mjs';
import {autoListen,playExample} from './input.mjs';
import {listenCommands} from './mic.mjs';
import {recognize} from './speech.mjs';

const $=selector=>document.querySelector(selector);
const main=$('#main'),dialog=$('#dialog'),audio=$('#audio');
document.documentElement.classList.add('immersive');
const decks=Object.fromEntries(await Promise.all(['en','ja','zh'].map(async lang=>
  [lang,await (await fetch('/'+lang+'.json')).json()])));
const bank=wordCards(await (await fetch('/words.json')).json());
const storageKey='spoken-beast-v1'+(new URLSearchParams(location.search).has('testSlot')?'-test':'');
let profile;
try {profile=JSON.parse(localStorage.getItem(storageKey));}catch{}
profile ||= {}; profile.lang=['en','ja'].includes(profile.lang)?profile.lang:'en';
profile.vocabulary ||= newVocabulary();
const vocab=profile.vocabulary;
profile.books ||= {}; profile.wins ||= {}; profile.partner ||= 0; profile.experience ||= {};
const deck=()=>decks[profile.lang], book=()=>profile.books[profile.lang] ||= {};
const save=()=>localStorage.setItem(storageKey,JSON.stringify(profile));
let scene='home', mic='off', session, generation=0, version=0, level=0, heard=0, message='';
let battle, prompts={}, previous={}, defense='word', cursor=0, timeLeft=0, duration=0, lastTick=performance.now();
let wakeUntil=0,retries=0,retryTimer;
let sounding=false, suppressUntil=0, audioGeneration=0, permissionBlocked=false;
let lastVoice=0,expiredAt=null,victory='';
const partnerXp=()=>profile.experience[profile.partner]||0;
const rows=()=>(profile.lang==='en'?[...deck(),...bank]:deck()).filter(p=>book()[p.id]).sort((a,b)=>Number(book()[a.id].lastPass)-Number(book()[b.id].lastPass)||book()[b.id].lastAt-book()[a.id].lastAt);
let reviewItem, longReading=false;
function choose(){
  const phase=battle.phase;
  if(phase==='defend')defense=enemyMove(battle);
  for(const tier of phase==='attack'?['word','sentence']:[defense]){
    const key=phase+tier;
    prompts[tier]=nextItem(deck(),phase,tier,previous[key],book(),battle.level,Math.random,battle.rank);
    previous[key]=prompts[tier].id;
  }
  duration=phase==='attack'?17000:(defense==='word'?11000:15000);
  if(battle.phase==='attack'||defense==='sentence')duration+=Math.max(0,battle.rank-2)*2500;
  timeLeft=duration;lastTick=performance.now();lastVoice=0;expiredAt=null;
}
function fresh(){
  battle=encounter(profile.wins[profile.lang]||0,profile.partner,partnerXp());
  previous={};prompts={};choose();
}
function activeItems(){
  if(scene==='vocab'){const q=currentWord(vocab,bank);return q?[q.card]:[];}
  if(scene==='review')return reviewItem?[reviewItem]:[];
  if(scene==='book')return rows()[cursor]?[rows()[cursor]]:[];
  return battle.phase==='attack'?[prompts.word,prompts.sentence]:[prompts[defense]];
}
function feedback(){
  return '<div class="feedback"><div class="mic-state"><i class="mic-dot"></i><strong id="mic-label"></strong><span class="vu" aria-label="输入音量"><i></i></span></div><p role="status" class="status"></p><button id="enable" class="light" hidden>开启语音</button></div>';
}
function hints(){
  if(profile.focus && performance.now()>wakeUntil)return '专注模式 · 先说「伙伴听我说」，停顿后再读词句或下口令。';
  if(dialog.open)return '说「关闭帮助」回到游戏。';
  return {sequence:'技能结算中。',vocab:'说「给个提示」「听示范」「下一条」或「返回营地」。',home:'说「开始冒险」或「开始背词」。',battle:'说「听示范」可重听，说「暂停战斗」可暂停。',pause:'说「继续战斗」或「返回营地」。',book:'说「下一条」「开始跟读」或「返回营地」。',review:'直接跟读，或说「下一条」「打开练习本」。',won:'说「开始冒险」挑战下一位对手。',lost:'说「开始冒险」重新挑战。'}[scene];
}
function status(){
  const label=$('#mic-label');if(!label)return;
  const names={off:'麦克风已关闭',loading:'正在连接麦克风',listening:'正在听',speaking:'已收到声音',scoring:'正在判断'};
  label.textContent=(sounding?'正在播放示范':profile.focus&&mic==='listening'?(wakeUntil>performance.now()?'请说 · 本次已唤醒':'专注 · 等待唤醒'):names[mic])+(heard?' · 已录入 '+heard+' 次':'');
  main.dataset.mic=sounding?'example':mic;
  const note=$('.status'); const text=message||hints(); if(note.textContent!==text)note.textContent=text;
  $('.vu i').style.width=(session&&!sounding?level:0)+'%';
  $('#enable').hidden=mic!=='off';
  const call=$('.turn-call');
  if(call && ['home','battle','review','pause','won','lost'].includes(scene)){
    call.dataset.default ||= call.textContent;
    call.textContent=mic==='off'?'先点「开启语音」，允许使用麦克风':profile.focus&&mic==='listening'&&wakeUntil<=performance.now()?'先说「伙伴听我说」唤醒伙伴':call.dataset.default;
  }
}
function hud(side,m,hp,max){
  const badge=side==='ally'?'<span>Lv.'+partnerStats(partnerXp()).level+'</span>':'';
  return '<div class="hud '+side+'"><b>'+m.name+badge+'</b><small>'+hp+' / '+max+'</small><div class="meter"><em style="width:'+hp/max*100+'%"></em><i style="width:'+hp/max*100+'%"></i></div></div>';
}
function fighter(side,m){
  return '<img class="beast '+side+'" alt="'+m.name+'" src="/art/'+m.id+'-'+(side==='ally'?'back':'front')+'.webp" style="filter:hue-rotate('+(m.hue||0)+'deg) drop-shadow(0 7px 5px #263d3366)">';
}
function card(p){
  const label=scene==='review'?'跟读':battle.phase==='attack'?(p.tier==='word'?'轻攻击 · 单词':'强攻击 · 整句'):(p.tier==='word'?'轻招回避 · 单词':'重招回避 · 整句');
  return '<div class="read-card '+p.tier+'" data-card="'+p.id+'"><small>'+label+'</small><strong class="target" lang="'+profile.lang+'">'+p.text+'</strong><span>'+(p.reading?p.reading+' · ':'')+(p.tier==='sentence'?'译文　':'')+p.meaning+'</span></div>';
}
function render(){
  longReading=scene!=='book'&&activeItems().some(p=>p.tier==='sentence'&&((p.tokens||p.text).split(/\s+/).length>=8));
  document.body.classList.toggle('in-field',scene!=='book');
  $('#language').textContent=profile.lang==='en'?'English':'日本語';
  if(scene==='book'){
    const list=rows();cursor=Math.max(0,Math.min(cursor,list.length-1));
    main.innerHTML='<section class="book"><div class="line"><h1>我的练习本</h1><span>'+list.length+' 条</span></div>'+feedback()+
      (list.length?list.slice(Math.max(0,cursor-8),cursor+16).map((p,i)=>'<div class="listrow '+(cursor===i+Math.max(0,cursor-8)?'selected':'')+'" data-row="'+p.id+'"><div><strong>'+p.text+'</strong><small>'+p.meaning+'</small></div><span>'+(book()[p.id].lastPass?'已读对':'待复习')+' · '+book()[p.id].hits+'/'+book()[p.id].tries+'</span></div>').join(''):'<p class="empty">读过的单词和句子会自动记在这里。</p>')+'</section>';
  }else if(scene==='vocab'){
    const q=currentWord(vocab,bank);
    const learned=Object.values(vocab.stages).filter(n=>n===3).length;
    const group=Math.min(vocab.group+1,Math.ceil(bank.length/GROUP_SIZE));
    const view=q?wordPrompt(q.card,q.stage):null;
    main.innerHTML='<div class="layout"><section class="field"><div class="land"><strong class="location">✧　词汇营地 · 第 '+group+' / '+Math.ceil(bank.length/GROUP_SIZE)+' 组</strong>'+fighter('ally',monsters[profile.partner])+'</div></section><section class="voice-dock vocabulary"><div class="action-head"><h1>三千词挑战</h1><p>独立回忆 '+learned+' / '+bank.length+' 词</p></div><div class="read-card">'+
      (q?'<small>'+STAGE_NAMES[q.stage]+' · 组内第 '+(q.pos+1)+' 词</small><strong class="target" lang="'+(q.stage===0?'en':'zh-CN')+'">'+view.main+'</strong><span>'+view.detail+'</span>':'<strong>已完成全部词汇</strong><span>说「打开练习本」继续复习。</span>')+'</div>'+feedback()+'</section></div>';
  }else{
    const ally=monsters[profile.partner],enemy=monsters[battle.rival];
    const attacking=battle.phase==='attack';
    const cue=defense==='word'?'单词':'句子';
    const incoming=technique(enemy.id,defense).name;
    const title={home:'说「开始冒险」',battle:attacking?'读单词或句子出招':'读出'+cue+'闪避',pause:'说「继续战斗」',review:'大声跟读',won:'说「开始冒险」继续',lost:'说「开始冒险」再试一次'}[scene];
    const subtitle={home:'也可以说「开始背词」。',battle:attacking?'选读下方一项。单词轻击，整句重击。':'对方正在蓄力「'+incoming+'」。读出下方指定内容。',pause:'也可以说「返回营地」。',review:'说完稍作停顿，练习会自动记录。',won:'也可以说「打开练习本」重读本场词句。',lost:'也可以说「打开练习本」先练一练。'}[scene];
    const call={home:'准备好就说「开始冒险」',battle:attacking?'你的回合 · 大声朗读即可攻击':enemy.name+'蓄力 · '+incoming,pause:'战斗已暂停',review:'读出下方词句',won:'胜利！你和'+ally.name+'击败了'+enemy.name,lost:'挑战结束 · 再读一次，再试一场'}[scene];
    const learning=['battle','review','pause'].includes(scene);
    main.innerHTML='<div class="layout"><section class="field"><div class="land"><strong class="location">✧　'+enemy.habitat+'　·　强度 '+battle.rank+'/6</strong><div class="turn-call" role="status" data-tone="'+(scene==='battle'?battle.phase:scene)+'">'+call+'</div>'+fighter('enemy',enemy)+fighter('ally',ally)+hud('enemy',enemy,battle.enemy,battle.maxEnemy)+hud('ally',ally,battle.hp,battle.maxHp)+'</div></section><section class="voice-dock '+(longReading?'long-reading':'')+'"><div class="action-head"><h1>'+title+'</h1><p>'+subtitle+'</p></div><div class="read-cards">'+(learning?activeItems().map(card).join(''):'<div class="read-card"><strong>'+(scene==='won'?victory:scene==='home'?'读一个词，伙伴出一招':'本场已收录 '+heard+' 次')+'</strong><span>'+(scene==='home'?'跟读单词发动轻击，读完整句发动重击。':'本场跟读记录已保存在练习本。')+'</span></div>')+'</div>'+feedback()+(scene==='battle'?'<div class="clock-line"><b id="seconds">'+Math.ceil(timeLeft/1000)+' 秒</b><div class="clock"><i style="width:'+100*timeLeft/duration+'%"></i></div></div>':'')+'</section></div>';
  }
  $('#enable').onclick=()=>{permissionBlocked=false;startMic();};
  status();
  if(scene==='book')$('.listrow.selected')?.scrollIntoView({block:'nearest'});
}
function goto(next,text=''){
  version++;scene=next;message=text;render();
}
async function finishTurn(tier,passed,heardText=''){
  if(scene!=='battle')return;
  const phase=battle.phase, attacking=phase==='attack';
  const side=attacking?'enemy':'hp',before=battle[side];
  const move=technique(monsters[attacking?profile.partner:battle.rival].id,tier);
  const end=resolveTurn(battle,tier,passed), damage=before-battle[side];
  const result=attacking?(passed?'命中！造成 '+damage+' 点伤害。':'时间到，错过出击时机。'):
    (damage===0?'完全闪开！':passed?'侧身闪避，擦伤 '+damage+' 点。':'命中，伙伴受到 '+damage+' 点伤害。');
  const text=heardText?'听到「'+heardText+'」 · '+result:result;
  scene='sequence';version++;
  if(end==='won'){
    const xp=victoryXp(battle.rank);
    profile.experience[profile.partner]=partnerXp()+xp;
    profile.wins[profile.lang]=(profile.wins[profile.lang]||0)+1;
    const stats=partnerStats(partnerXp());
    victory='经验 +'+xp+(stats.level>battle.partnerLevel?' · 升至 Lv.'+stats.level+'！':' · 距离升级还差 '+(30-partnerXp()%30)+' 经验');
    save();
  }
  const banner=$('.turn-call');
  banner.textContent=attacking&&!passed?result:(attacking?'伙伴出招 · ':'对手出招 · ')+move.name;
  message=text;status();
  try {
    await playTurn($('.land'),{phase,passed,move,tier,hp:battle[side],max:attacking?battle.maxEnemy:battle.maxHp,damage});
  } finally {
    if(end==='active'){choose();goto(document.hidden||mic==='off'?'pause':'battle',text);}
    else goto(end,text);
  }
}
async function example(tier){
  if(sounding || ['won','lost'].includes(scene))return;
  const choices=activeItems();const p=choices.find(x=>x.tier===tier)||choices[0];
  if(!p){message='练习本里还没有词句。';status();return;}
  if(scene==='vocab'&&currentWord(vocab,bank)?.stage>0){vocab.assisted=p.id;save();}
  const ticket=++audioGeneration;sounding=true;message='正在播放「'+p.text+'」';status();
  try{
    await playExample(p.id,audio);
    if(ticket===audioGeneration)message='请跟读「'+p.text+'」。';
  }catch(error){if(ticket===audioGeneration)message=error.message;}
  finally{if(ticket===audioGeneration){sounding=false;suppressUntil=performance.now()+950;status();}}
}
function act(id){
  if(scene==='sequence'&&id!=='mute')return;
  if(id==='focus'||id==='normal'){profile.focus=id==='focus';wakeUntil=0;save();message=profile.focus?'专注已开启。先说「伙伴听我说」。':'已恢复普通监听。';status();return;}
  if(id==='wake'){wakeUntil=performance.now()+6000;message='我在听，请读一道题或说一个口令。';status();return;}
  if(id==='help'){showHelp();return;}
  if(dialog.open)dialog.close();
  if(id==='close'){message='';status();return;}
  if(id==='mute'){permissionBlocked=true;stopMic();return;}
  if(id==='vocab'){profile.lang='en';save();fresh();goto('vocab');return;}
  if(scene==='vocab'&&(id==='next'||id==='clue')){
    const q=currentWord(vocab,bank);if(!q)return;
    if(id==='next'){advanceWord(vocab,bank,false);save();goto('vocab');}
    else{vocab.assisted=q.card.id;save();message='提示：'+q.card.text+'，'+q.card.meaning+'。这一题稍后再独立回忆。';status();}
    return;
  }
  if(id==='sample'||id==='word-audio'||id==='sentence-audio'){void example(id==='sentence-audio'?'sentence':id==='word-audio'?'word':null);return;}
  if(id==='home'||id==='en'||id==='ja'||id==='partner'){
    if(id==='en'||id==='ja')profile.lang=id;
    if(id==='partner')profile.partner=(profile.partner+1)%3;
    save();fresh();goto('home');return;
  }
  if(id==='start'&&scene!=='battle'){if(scene!=='pause'){heard=0;fresh();}goto('battle');return;}
  if(id==='pause'&&scene==='battle'){goto('pause');return;}
  if(id==='resume'&&scene==='pause'){goto('battle');return;}
  if(id==='book'){cursor=0;goto('book');return;}
  if(['previous','next','review'].includes(id)&&['book','review'].includes(scene)){
    const list=rows();
    if(!list.length){message='先去冒险读一个词，再来练习。';status();return;}
    if(scene==='review')cursor=Math.max(0,list.findIndex(p=>p.id===reviewItem.id));
    if(id!=='review')cursor=(cursor+list.length+(id==='next'?1:-1))%list.length;
    reviewItem=list[cursor];goto(id==='review'?'review':scene);return;
  }
  message=hints();status();
}
function showHelp(){
  if(scene==='sequence')return;
  $('#commands').replaceChildren();
  for(const cmd of decks.zh.filter(c=>c.text!=='继续冒险'&& !['help','close'].includes(c.id))){
    const button=document.createElement('button');button.textContent=cmd.text;button.className='light';
    button.onclick=()=>act(cmd.id);$('#commands').append(button);
  }
  if(!autoListen){const full=document.createElement('button');full.className='light';full.textContent='切换全屏';full.onclick=()=>{dialog.close();if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen().catch(()=>{});};$('#commands').append(full);}
  if(!dialog.open)dialog.showModal();message='';status();
}
$('#help').onclick=showHelp;$('#close').onclick=()=>act('close');
function stopMic(text='麦克风已关闭。'){
  clearTimeout(retryTimer);wakeUntil=0;generation++;session?.abort();session=null;mic='off';level=0;message=text;
  audioGeneration++;sounding=false;audio.pause();if(scene==='battle')goto('pause',text);else status();
}
async function startMic(){
  if(session||document.hidden)return;
  const run=++generation,ctl=new AbortController();session=ctl;mic='loading';message='';status();
  let loaded=false,input=false,atVersion=version;
  function ready(){if(run===generation&&loaded&&input&&mic==='loading'){mic='listening';retries=0;message='';lastTick=performance.now();status();}}
  try{
    const boot=recognize('zh',decks.zh,null).then(()=>{loaded=true;ready();});
    const listen=listenCommands({signal:ctl.signal,longPhrase:()=>longReading,onVoice(at){if(run===generation&&atVersion===version&&mic==='speaking')lastVoice=at;},onLevel(db){if(run!==generation)return;level=Math.max(0,Math.min(100,(db-32)*2.5));const bar=$('.vu i');if(bar)bar.style.width=(sounding?0:level)+'%';},
      onStatus(s){if(run!==generation)return;if(s==='listening'){input=true;ready();}
        if(!loaded||!input||mic==='loading'||sounding||performance.now()<suppressUntil)return;
        if(s==='speech'){atVersion=version;lastVoice=0;mic='speaking';message='已收到声音，说完稍作停顿。';status();}
        else if(s==='listening'&&['speaking','scoring'].includes(mic)){mic='listening';status();}},
      onMiss(text){if(run===generation&&!sounding&&mic!=='loading'){mic='listening';message=text;status();}},
      async onRecord({pcm,onset}){
        if(run!==generation)return false;
        if(!loaded||sounding||scene==='sequence'||onset<suppressUntil||atVersion!==version)return true;
        if(scene==='battle'){
          updateClock(performance.now());
          if(atVersion!==version)return true;
        }
        mic='scoring';message='正在辨认刚才的发音…';status();
        const current=version, lang=profile.lang;
        const targets=activeItems();
        const gated=profile.focus&&onset>wakeUntil;
        const explicit=profile.focus&&!gated;
        if(explicit)wakeUntil=0;
        const practicing=!gated&&!dialog.open&&['battle','review','vocab'].includes(scene);
        let grade;
        if(practicing){
          const group=targets.length===1?targets[0].group:undefined;
          const result=await recognize(lang,group===undefined?deck():groupCards(bank,group),pcm,group);
          if(run!==generation||current!==version)return run===generation;
          const scores=targets.map(p=>[p,assess(p,result,lang)]);
          const hit=scores.find(([,s])=>s.pass);
          if(hit){
            const [p,r]=hit;record(book(),p,r);save();heard++;mic='listening';
            if(scene==='vocab'){
              const group=vocab.group;
              const progress=advanceWord(vocab,bank,true);save();
              goto('vocab',progress.cleared?'第 '+(group+1)+' 组完成！':progress.earned?'读对了，已记录。':'跟读正确，稍后再独立回忆。');
            }else if(scene==='battle')void finishTurn(p.tier,true,r.heard);else{message='读对了「'+r.heard+'」，已记入练习本。';status();}
            return true;
          }
          // Attribute failed speech to the closest displayed prompt; single-word attempts default to the word.
          const n=lang==='en'?(result.text||'').trim().split(/\s+/).length:normalize(result.text,lang).length;
          grade=scores.find(([p])=>p.tier===(n>(lang==='en'?1:3)?'sentence':'word'))||scores[0];
        }
        const nav=await recognize('zh',decks.zh,pcm);
        if(run!==generation||current!==version)return run===generation;
        const cmd=decks.zh.find(c=>assess(c,nav,'zh').pass && (nav.result||[]).every(w=>w.conf>=.7));
        mic='listening';
        if(cmd&&(!gated||['wake','normal','mute'].includes(cmd.id)))act(cmd.id);
        else if(gated){message=hints();status();}
        else if(grade){
          const [p,r]=grade;
          if(!plausibleAttempt(p,r,lang,explicit)){message='没有辨认出题中的词句，本次未收录。';status();return true;}
          record(book(),p,r);save();heard++;
          if(scene==='vocab'){message='再试一次。需要帮助时说「给个提示」。';status();return true;}
          message=r.heard?'听到「'+r.heard+'」，再试一次。':'没听清，再试一次。';status();
        }else{message=hints();status();}
        return run===generation;
      }});
    await Promise.all([boot,listen]);
  }catch(error){
    if(run!==generation)return;
    stopMic(error.message||'麦克风已断开，请重试。');
    if(autoListen&&!permissionBlocked&&!document.hidden&&retries<4&&/使用中|未能连上|已断开|超时/.test(error.message)){
      const delay=[1500,3000,5500,9000][retries++];
      retryTimer=setTimeout(()=>{if(!document.hidden&&!permissionBlocked)startMic();},delay);
    }
  }
}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&session)stopMic('已暂停。');else if(!document.hidden&&autoListen&&!permissionBlocked)startMic();});
window.addEventListener('inputpause',()=>{if(session)stopMic('已暂停。');});
function updateClock(now){
  const dt=now-lastTick;lastTick=now;
  if(scene!=='battle'||!['listening','speaking'].includes(mic)||dialog.open||sounding||now<suppressUntil)return;
  if(dt>=timeLeft&&expiredAt===null)expiredAt=now-dt+timeLeft;
  timeLeft=Math.max(0,timeLeft-dt);
  const seconds=$('#seconds'),bar=$('.clock i');
  if(seconds)seconds.textContent=Math.ceil(timeLeft/1000)+' 秒';
  if(bar)bar.style.width=100*timeLeft/duration+'%';
  if(expiredAt!==null){
    // Wait just for the silence used to segment an on-time final syllable.
    if(mic==='speaking'&&lastVoice>0&&lastVoice<=expiredAt&&now-expiredAt<=1250)return;
    void finishTurn(defense,false);
  }
}
setInterval(()=>{
  const now=performance.now();
  if(wakeUntil&&now>wakeUntil&&mic==='listening'){wakeUntil=0;message=hints();status();}
  updateClock(now);
},50);
fresh();render();if(autoListen)startMic();
