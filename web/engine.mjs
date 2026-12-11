export const monsters = [
  {id:'grove', name:'苔耳狐', habitat:'蕨影林地'},
  {id:'tide', name:'潮汐灵', habitat:'潮歌溪谷'},
  {id:'crag', name:'琥珀岩犰', habitat:'琥珀山径'},
  {id:'moth', name:'弦月灯蛾', habitat:'薄暮森林'},
  {id:'coral', name:'珊瑚堡蟹', habitat:'红珊海湾'},
  {id:'storm', name:'金冠雷隼', habitat:'翠晶石谷'}
];
export const moves = {attack:{word:14,sentence:28},defend:{word:5,sentence:0}};
export function normalize(text, lang) {
  const clean = String(text || '').normalize('NFKC').toLowerCase().replace(/[.,!?。、！？]/g,'').trim().replace(/\s+/g,' ');
  return lang !== 'en' ? clean.replace(/ /g,'') : clean;
}
export function assess(item, result, lang) {
  const words = result.result || [];
  const same = [item.text, item.reading, ...(item.aliases || [])].filter(Boolean).some(t=>normalize(t,lang)===normalize(result.text,lang));
  const weakest = words.length ? Math.min(...words.map(w=>Number(w.conf)||0)) : 0;
  const mean = words.length ? words.reduce((v,w)=>v+(Number(w.conf)||0),0)/words.length : 0;
  return {pass:same && weakest>=0.52 && mean>=0.72, heard:result.text || '', confidence:Math.round(mean*100)};
}
export function record(book, item, result) {
  const row = book[item.id] ||= {tries:0, hits:0, streak:0};
  row.tries++; row.hits += Number(result.pass); row.streak=result.pass ? row.streak+1 : 0;
  row.lastPass=result.pass; row.lastAt=Date.now(); row.confidence=result.confidence;
}
export function nextItem(deck, phase, tier, previous, book, difficulty=1, random=Math.random, rank=null) {
  const pool=deck.filter(c=>c.phase===phase && c.tier===tier && (rank && tier==='sentence' ? c.rank===rank : c.level===difficulty));
  const choices=pool.length>1 ? pool.filter(c=>c.id!==previous) : pool;
  const min=Math.min(...choices.map(c=>book[c.id]?.hits || 0));
  const least=choices.filter(c=>(book[c.id]?.hits || 0)===min);
  return least[Math.floor(random()*least.length)];
}
// Each partner keeps its own experience across practice languages.
export function partnerStats(xp=0) {
  const level=1+Math.floor(Math.max(0,xp)/30);
  return {level, maxHp:64+4*(level-1), bonus:2*(level-1)};
}
export function victoryXp(rank) { return 8+2*rank; }

const techniques={
  grove:['飞叶切','荆棘轮','leaf'], tide:['潮汐弹','双重浪涌','wave'],
  crag:['碎岩击','陨石重锤','stone'], moth:['星粉弹','弦月光轮','moon'],
  coral:['珊瑚刺','晶簇穿刺','shard'], storm:['电羽','金雷贯空','bolt']
};
export function technique(id,tier) {
  const [light,heavy,shape]=techniques[id];
  return {name:tier==='word'?light:heavy,shape};
}
export function resolveTurn(battle, tier, passed) {
  if (battle.phase==='attack') { if (passed) battle.enemy=Math.max(0,battle.enemy-moves.attack[tier]-(battle.bonus||0)); }
  else battle.hp=Math.max(0,battle.hp-(passed ? moves.defend[tier] : (battle.enemyPower || 16)));
  battle.phase=battle.phase==='attack'?'defend':'attack';
  return battle.enemy===0?'won':battle.hp===0?'lost':'active';
}

export function encounter(wins, partner=0, xp=0) {
  const rank=Math.min(6,1+Math.max(0,wins));
  const rival=wins>=6 ? (partner+wins)%monsters.length : (Math.floor((rank-1)/3)*3 + (partner+[1,2,0][(rank-1)%3])%3);
  const maxEnemy=42+(rank-1)*8;
  const {level:partnerLevel,maxHp,bonus}=partnerStats(xp);
  return {rank,level:Math.ceil(rank/2),rival,hp:maxHp,maxHp,bonus,partnerLevel,enemy:maxEnemy,maxEnemy,enemyPower:12+2*rank,phase:'attack',defenses:0};
}
export function enemyMove(battle) {
  // Predictable early light blows teach the rule. Later foes telegraph heavy attacks more often.
  const patterns=[['word','word','sentence'],['word','sentence'],['sentence','word','sentence']];
  const pattern=patterns[battle.level-1];
  return pattern[battle.defenses++ % pattern.length];
}

export function plausibleAttempt(prompt, grade, lang, explicitlyArmed=false) {
  if (!grade.heard || grade.heard.includes('[unk]') || grade.confidence<60) return false;
  if (explicitlyArmed) return true;
  const spoken=normalize(grade.heard,lang);
  const expected=normalize(prompt.text,lang);
  if (spoken===expected) return true;
  // Ignore unrelated speech. A partial sentence or a close word can still enter review.
  if (lang==='en' && prompt.tier==='sentence') {
    const target=expected.split(' '),heard=new Set(spoken.split(' '));
    return target.filter(w=>heard.has(w)).length>=Math.max(2,Math.ceil(target.length*.5));
  }
  if (Math.min(spoken.length,expected.length)<3) return false;
  let row=Array.from({length:expected.length+1},(_,i)=>i);
  for (const ch of spoken) {
    const next=[row[0]+1];
    for(let i=0;i<expected.length;i++) next.push(Math.min(next[i]+1,row[i+1]+1,row[i]+Number(ch!==expected[i])));
    row=next;
  }
  return row[expected.length]<=Math.max(1,Math.floor(expected.length*.3));
}
