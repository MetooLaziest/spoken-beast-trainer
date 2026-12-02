// Each group practises ten words in three passes before opening the next group.
export const GROUP_SIZE = 10;
export const STAGE_NAMES = ['英文朗读','首字母提示','中文回忆'];

export function wordCards(rows) {
  return rows.map(([text,meaning],index)=>({
    id:'en-vocab-'+text,text,meaning,tier:'word',group:Math.floor(index/GROUP_SIZE)
  }));
}
export function newVocabulary() { return {group:0,cursor:0,stages:{},assisted:null}; }
export function groupCards(bank,group) { return bank.slice(group*GROUP_SIZE,(group+1)*GROUP_SIZE); }
export function currentWord(state,bank) {
  const list=groupCards(bank,state.group);
  const stage=Math.min(3,...list.map(p=>state.stages[p.id]||0));
  if(stage===3)return null;
  for(let i=0;i<list.length;i++){
    const slot=(state.cursor+i)%list.length;
    const pos=(slot*[1,3,7][stage]+stage*3)%list.length;
    if((state.stages[list[pos].id]||0)===stage)return {card:list[pos],stage,pos,slot};
  }
}
export function wordPrompt(card,stage) {
  if(stage===0)return {main:card.text,detail:''};
  return {main:card.meaning,detail:stage===1?'首字母 '+card.text[0].toUpperCase():''};
}
export function advanceWord(state,bank,correct) {
  const current=currentWord(state,bank);
  if(!current)return;
  const {card,stage,slot}=current;
  const earned=correct && state.assisted!==card.id;
  if(earned)state.stages[card.id]=stage+1;
  state.cursor=(slot+1)%GROUP_SIZE;
  state.assisted=null;
  const cleared=!currentWord(state,bank);
  if(cleared){state.group++;state.cursor=0;}
  return {earned,cleared,stage};
}
