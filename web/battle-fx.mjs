// Keep the current field mounted until the projectile, reaction and health trail finish.
const wait=ms=>new Promise(done=>setTimeout(done,ms));
function center(element,field){
  const box=element.getBoundingClientRect(), origin=field.getBoundingClientRect();
  return {x:box.left-origin.left+box.width*.5,y:box.top-origin.top+box.height*.53};
}
function marker(field,classes,point){
  const node=document.createElement('i');
  node.className=classes;
  node.style.left=point.x+'px';node.style.top=point.y+'px';
  field.append(node);
  return node;
}
function health(hud,hp,max){
  hud.querySelector('small').textContent=hp+' / '+max;
  hud.querySelector('.meter i').style.width=100*hp/max+'%';
  hud.querySelector('.meter em').style.width=100*hp/max+'%';
}
export async function playTurn(field,{phase,passed,move,tier,hp,max,damage}){
  if(phase==='attack'&&!passed)return;
  const defending=phase==='defend';
  const source=field.querySelector('.beast.'+(defending?'enemy':'ally'));
  const target=field.querySelector('.beast.'+(defending?'ally':'enemy'));
  const hud=field.querySelector('.hud.'+(defending?'ally':'enemy'));
  const start=center(source,field),end=center(target,field);
  const sign=defending?-1:1;
  if(matchMedia('(prefers-reduced-motion: reduce)').matches){
    health(hud,hp,max);await wait(220);return;
  }
  const heavy=tier==='sentence', charge=heavy?240:160,flight=heavy?410:340;
  const shift=(x,y=0)=>'translate('+x+'px,'+y+'px)';
  source.animate([{transform:'none'},{transform:shift(-sign*12,4),offset:.55},{transform:shift(sign*24,-4),offset:.78},{transform:'none'}],charge+155);
  const aura=marker(field,'cast-ring fx-'+move.shape,start);
  aura.animate([{opacity:0,transform:'scale(.3)'},{opacity:.95,offset:.5},{opacity:0,transform:'scale(1.4)'}],charge+100);
  await wait(charge);
  const projectile=marker(field,'projectile fx-'+move.shape+(heavy?' heavy':''),start);
  const dx=end.x-start.x,dy=end.y-start.y;
  projectile.style.setProperty('--angle',Math.atan2(dy,dx)+'rad');
  projectile.animate([{transform:shift(0)},{transform:shift(dx,dy)}],{duration:flight,fill:'forwards'});
  await wait(flight*.84);
  if(defending&&passed){
    target.animate([{transform:'none'},{transform:shift(-38,-28)+' rotate(-9deg)',offset:.26},{transform:shift(-42,-24),offset:.55},{transform:'none'}],370);
  }
  await wait(flight*.16);
  projectile.remove();aura.remove();
  const burst=marker(field,'impact fx-'+move.shape,end);
  const readout=marker(field,'hit-label',end);
  readout.textContent=damage?(defending&&passed?'擦伤 ':'−')+damage:'闪开！';
  if(damage){
    burst.animate([{opacity:1,transform:'scale(.25)'},{opacity:1,transform:'scale(1.05)',offset:.35},{opacity:0,transform:'scale(1.35)'}],285);
    const base=getComputedStyle(target).filter;
    // A glancing hit keeps the sidestep in motion. Direct hits hold briefly before recoil.
    if(!(defending&&passed))target.animate([
      {transform:'none',filter:'brightness(0) invert(1)'},{transform:'none',filter:'brightness(0) invert(1)',offset:.22},
      {transform:shift(sign*(heavy?46:30),-9),filter:base,offset:.49},
      {transform:shift(-sign*4,1),filter:base,offset:.84},{transform:'none',filter:base}],450);
    hud.animate([0,5,-4,3,-2,0].map(n=>({transform:shift(n)})),280);
    health(hud,hp,max);
  }else burst.remove();
  readout.animate([{opacity:1,transform:'translate(-50%,-30%)'},{opacity:1,offset:.7},{opacity:0,transform:'translate(-50%,-110%)'}],540);
  await wait(560);burst.remove();readout.remove();
}
