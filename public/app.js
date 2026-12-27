import {createWorld,PALETTE,wheelTravel} from './world.js';
import {SEEDS} from './rules.js';
import {downloadStill} from './still.js';
import {downloadAnimation} from './animation.js';
import {ENVIRONMENTS,environmentById,makeSurprise,environmentAt} from './environments.js';
import {createIdleControls} from './idle.js';
import {invitationGesture,createInvitationClock} from './invitation.js';
import {createSoundController,soundAvailable} from './sound/score.js';
import {chooseTrace,traceFrame} from './space.js';
import {setupGuide} from './guide.js';

const $=id=>document.getElementById(id);
const SOUND_FAILED='Sound could not load. Tap the speaker to try again.',SOUND_PAUSED='Sound paused. Tap the speaker to bring it back.';
const canvas=$('world'),draftKey='untranslatable-spatial-draft-v1';
const drawingSpeed=10;
let paceBeforeDrawing=null;
const state={items:[],cursor:0,draft:null,ink:'ink',kind:'line',saving:false,ready:false};
let toastTimer,pointer=null,stroke=null,draftFrame=0,strokeFrame=0,archiveIndex=0,archiveWork=null,archiveCanvas=null,archiveFrame=0,dialogPause=false,lastSurprise=null,paletteId=null,lastTrace=null;
const sound=createSoundController({onChange:renderSound,seed:Number(new URLSearchParams(location.search).get('seed'))||1});
let lastTravel=null;
const touches=new Map();let pinchGap=0;
const touchGap=()=>{const [a,b]=[...touches.values()];return Math.hypot(a.x-b.x,a.y-b.y);};
const soundSample=event=>({x:event.clientX/innerWidth,y:event.clientY/innerHeight,pressure:event.pressure||.5,kind:state.kind});
const radii=new WeakMap();
function drawingRadius(item){
  if(!radii.has(item))radii.set(item,traceFrame(item).radius);
  return radii.get(item);
}
function traceInView(){
  const cam=world.camera,v=cam.position.clone(),tanHalf=Math.tan(cam.fov*Math.PI/360);let best=0,id=null,x=0,salient=null;
  for(const {item,center,scale} of world.audibleTraces){
    const p=center.toArray();
    v.set(p[0],p[1],p[2]).applyMatrix4(cam.matrixWorldInverse);const depth=-v.z;if(depth<.5)continue;
    v.set(p[0],p[1],p[2]).project(cam);if(Math.abs(v.x)>1.05||Math.abs(v.y)>1.05)continue;
    const frac=drawingRadius(item)*scale/(depth*tanHalf),area=Math.min(1,frac*frac/cam.aspect);
    if(area>best){best=area;id=item.id;x=Math.max(-1,Math.min(1,v.x));salient=item;}
  }
  return {best,id,x,salient};
}
function soundSurroundings(position,view){
  const e=environmentAt(position.toArray());sound.environment({primary:e.primary.id,neighbour:e.neighbour.id,blend:e.blend});
  sound.presence(world.presence);
  if(!sound.state.wanted)return;
  const {best,id,x,salient}=view;
  sound.salience(best,id,{x,item:salient});
}
// The Report button follows the drawing that fills most of the view.
const REPORT_AREA=.04;let reportTarget=null,reportConfirm=0;
function updateReport(view){
  const id=!world.state.making&&view.best>=REPORT_AREA?view.id:null;
  if(reportConfirm&&id!==reportTarget){clearTimeout(reportConfirm);reportConfirm=0;$('report').textContent='Report';}
  if(!reportConfirm)reportTarget=id;
  $('report').hidden=!reportTarget;
}
async function report(){
  const id=reportTarget;if(!id)return;
  if(!reportConfirm){
    $('report').textContent='Report this drawing?';
    reportConfirm=setTimeout(()=>{reportConfirm=0;$('report').textContent='Report';},5000);return;
  }
  clearTimeout(reportConfirm);reportConfirm=0;$('report').textContent='Report';
  try{
    const response=await fetch('/api/marks/'+id+'/report',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
    toast(response.ok?'Thank you. Someone will take a look.':response.status===429?'Thank you. Please try again a little later.':'That report did not go through. Please try again.');
  }catch{toast('That report did not go through. Please try again.');}
}
function soundMotion(travel){
  const t=performance.now()/1000;
  if(lastTravel)sound.motion(Math.min(1,Math.sqrt(Math.max(0,travel-lastTravel.travel)/Math.max(.016,t-lastTravel.t)/40)));
  lastTravel={travel,t};
}
const world=createWorld(canvas,{
  onMove:()=>updateControls(),
  onFrame:({yaw,position,travel,environment})=>{
    soundMotion(travel);
    const view=traceInView();
    soundSurroundings(position,view);updateReport(view);
    document.querySelector('.needle').style.transform='rotate('+(-yaw*180/Math.PI)+'deg)';
    const distance=Math.hypot(position.x,position.y,position.z-22);
    $('place').textContent=distance<12?'the beginning':Math.round(distance)+' from the beginning';
    $('environment-name').textContent=environment.name;
    if(!world.state.making)usePalette(environment);
  }
});
const invitation=createInvitationClock({
  visible:()=>document.visibilityState==='visible',
  change:phase=>{
    if(phase==='show'){world.ghost(invitationGesture({environment:world.state.environment||ENVIRONMENTS[0],seed:crypto.getRandomValues(new Uint32Array(1))[0],width:innerWidth,height:innerHeight}),{draw:!matchMedia('(prefers-reduced-motion: reduce)').matches});setTimeout(()=>world.dismissGhost('invitation'),7000);}
    else{world.dismissGhost('invitation');document.body.classList.add('has-wandered');}
  }
});
document.addEventListener('visibilitychange',()=>invitation.visibilityChanged());
for(const type of ['keydown','touchstart'])addEventListener(type,()=>invitation.activity(),{capture:true,passive:true});
document.addEventListener('click',event=>{if(event.target.closest?.('button'))invitation.activity();},{capture:true});
window.manuscript={state,world,get ready(){return state.ready;}};
window.manuscript.sound=sound;
const guide=setupGuide({panel:$('guide'),toggle:$('help-toggle'),close:$('guide-close')});
const wakeControls=createIdleControls({
  blocked:()=>guide.open||world.state.making||state.saving||pointer!==null||!!document.querySelector('dialog[open]')||document.activeElement?.matches(':focus-visible:not(#world)'),
  change:hidden=>document.body.classList.toggle('is-idle',hidden)
});
for(const type of ['pointermove','pointerdown','pointerup','pointercancel','keydown','keyup','wheel','focusin'])
  document.addEventListener(type,wakeControls,{capture:true,passive:true});
document.addEventListener('visibilitychange',wakeControls);
document.querySelectorAll('dialog').forEach(dialog=>dialog.addEventListener('close',wakeControls));
function wandered(){invitation.activity();}
$('download-still').onclick=async()=>{try{await downloadStill(world);}catch{toast('Could not save this view. Please try again.');}};
let animationCapture=null;
$('download-animation').onclick=async()=>{
  if(animationCapture){animationCapture.abort();return;}
  animationCapture=new AbortController();
  const button=$('download-animation');
  button.setAttribute('aria-label','Cancel animation');
  button.textContent='Preparing loop · cancel';
  try{
    await downloadAnimation(world,{signal:animationCapture.signal,onProgress:percent=>{button.textContent='Saving '+percent+'% · cancel';}});
    toast('Your little moving world is saved.');
  }catch(error){if(error.name!=='AbortError')toast(error.message);}
  finally{animationCapture=null;button.textContent='Download animation';button.removeAttribute('aria-label');wakeControls();}
};
function toast(message){$('status').textContent=message;$('status').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('status').classList.remove('visible'),4200);}
function updateControls(){
  $('speed').value=world.state.speed;
  $('speed-label').textContent=world.state.speed===0?'still':world.state.speed<16?'barely':world.state.speed<40?'slowly':world.state.speed<75?'flowing':'flying';
  $('drawing-speed').value=world.state.speed;
  $('drawing-speed-label').textContent=$('speed-label').textContent;
  $('pause').setAttribute('aria-pressed',String(world.state.paused));
  $('pause').setAttribute('aria-label',world.state.paused?'Resume motion':'Pause motion');
  $('pause').innerHTML=world.state.paused?'<svg viewBox="0 0 24 24"><path d="m9 5 10 7-10 7z"/></svg>':'<svg viewBox="0 0 24 24"><path d="M8 6v12M16 6v12"/></svg>';
  const drifting=!world.state.paused&&world.state.speed>0;
  $('drawing-drift').textContent=drifting?'Pause drift':'Start drifting';
  $('drawing-drift').setAttribute('aria-pressed',String(drifting));
}
function usePalette(env){
  if(paletteId===env.id)return;paletteId=env.id;
  if(!env.inks.includes(state.ink))state.ink=env.inks[0];
  const colors=document.querySelector('.inks');colors.replaceChildren();
  for(const ink of env.inks){
    const button=document.createElement('button');button.dataset.ink=ink;
    button.style.setProperty('--swatch',PALETTE[ink]);button.setAttribute('aria-label',ink[0].toUpperCase()+ink.slice(1));
    button.setAttribute('aria-pressed',String(state.ink===ink));
    button.onclick=()=>{state.ink=ink;colors.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));};colors.append(button);
  }
  document.querySelectorAll('[data-kind]').forEach((b,i)=>{b.textContent=env.tools[i];});
  $('drawing-note').querySelector('p').textContent=env.note;
  $('drawing-note').querySelector('.eyebrow').textContent=env.name.toUpperCase();
}
function saveDraft(){try{if(state.draft?.strokes.length)localStorage.setItem(draftKey,JSON.stringify(state.draft));else localStorage.removeItem(draftKey);}catch{}}
function updateDraft(){
  $('undo').disabled=!state.draft?.strokes.length||state.saving;
  $('leave').disabled=!state.draft?.strokes.some(s=>s.points.length>=2)||state.saving;
  if(!draftFrame)draftFrame=requestAnimationFrame(()=>{draftFrame=0;world.showDraft(state.draft);});
}
function make(){
  if(guide.open)guide.hide();
  if(state.saving)return;
  paceBeforeDrawing={speed:world.state.speed,paused:world.state.paused};
  world.state.speed=Math.min(world.state.speed,drawingSpeed);
  state.draft=world.beginDrawing(state.draft);
  usePalette(environmentById(state.draft.space.environment));
  document.body.classList.add('is-making');$('making').hidden=false;$('drawing-note').hidden=false;
  updateDraft();updateControls();canvas.focus();wandered();
}
function closeDrawing(){
  if(state.saving)return;
  pointerEnd();
  if(!state.draft?.strokes.length)state.draft=null;
  saveDraft();world.finishDrawing();document.body.classList.remove('is-making');
  $('making').hidden=true;$('drawing-note').hidden=true;canvas.focus();
}
let curation={},curationDue=0,worldStale=true,connected=false,slipped=false;
async function sync(){
  try{
    const recount=Date.now()>=curationDue;
    if(recount){
      const preferences=await fetch('/curation.json',{cache:'no-store'});
      if(preferences.ok){
        const next=await preferences.json();if(JSON.stringify(next)!==JSON.stringify(curation)){curation=next;worldStale=true;}
        curationDue=Date.now()+300000;
      }
    }
    let more=true;
    while(more){
      const response=await fetch('/api/world?cursor='+state.cursor+(recount?'':'&idle=1'));
      if(!response.ok)throw new Error('connection');
      const data=await response.json(),ids=new Set(state.items.map(x=>x.id));
      for(const item of data.items)if(!ids.has(item.id)){state.items.push(item);worldStale=true;}
      state.cursor=data.cursor;more=data.hasMore;
      if(data.total!==undefined)$('trace-count').textContent=data.total||'';
    }
    if(worldStale){world.setItems(state.items,curation);worldStale=false;}
    state.ready=true;openLinkedTrace();
    connected=true;
  }catch{state.ready=true;if(!connected&&!slipped){slipped=true;toast('The connection slipped. Trying again.');}}
  invitation.start();
}
let linkedTrace=new URLSearchParams(location.search).get('d');
function openLinkedTrace(){
  if(!linkedTrace)return;
  const item=state.items.find(x=>x.id===linkedTrace);linkedTrace=null;
  if(item&&!world.state.making){lastTrace=item.id;world.goTo(item);wandered();}
}
async function storeMark(mark){
  const response=await fetch('/api/marks',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(mark)});
  const data=await response.json();
  if(!response.ok)throw new Error(data.message||'Your drawing is kept here. Try releasing it again.');
  if(!state.items.some(x=>x.id===data.item.id))state.items.push(data.item);
  world.setItems(state.items,curation);world.releaseHere(data.item);world.ripple(data.item);
  $('trace-count').textContent=state.items.length;sync();
  return data.item;
}
async function publish(){
  if(state.saving||!state.draft?.strokes.length)return;
  pointerEnd();
  state.draft.strokes=state.draft.strokes.filter(s=>s.points.length>=2);
  if(!state.draft.strokes.length)return;
  state.saving=true;updateDraft();$('leave').textContent='Releasing…';
  const mark=structuredClone(state.draft);
  try{
    const item=await storeMark(mark);world.unfold(item);

    state.draft=null;state.saving=false;saveDraft();closeDrawing();
    if(paceBeforeDrawing){
      world.state.speed=paceBeforeDrawing.speed;world.state.paused=paceBeforeDrawing.paused;
      paceBeforeDrawing=null;updateControls();
    }
    toast('Yours, now part of everything.');
  }catch(error){state.saving=false;saveDraft();toast(error.message);updateDraft();}
  $('leave').innerHTML='Let it go <span>↗</span>';
}
async function surprise(){
  if(state.saving||world.state.making)return;
  const mark=world.beginDrawing(),env=environmentById(mark.space.environment);
  const seed=crypto.getRandomValues(new Uint32Array(1))[0],drawing=makeSurprise(seed,env,lastSurprise);
  lastSurprise=drawing.family;mark.strokes=drawing.strokes;state.saving=true;
  sound.surprise({family:drawing.family,seed,strokes:drawing.strokes});
  $('surprise').disabled=true;$('surprise').classList.add('is-releasing');
  try{
    const item=await storeMark(mark);world.unfold(item,true);
  }catch{
    if(!state.draft){state.draft=mark;saveDraft();toast('The connection slipped. Your surprise is kept in Draw something.');}
    else toast('The connection slipped. Your earlier drawing is safe. Try another surprise.');
  }finally{
    state.saving=false;world.finishDrawing();$('surprise').disabled=false;
    setTimeout(()=>$('surprise').classList.remove('is-releasing'),2200);
  }
  wandered();
}
function totalPoints(){return state.draft.strokes.reduce((n,s)=>n+s.points.length,0);}
function sampleStroke(){
  if(!stroke||!pointer)return;
  const p=world.drawingPoint(pointer.x,pointer.y),last=stroke.points.at(-1);
  if(!p){
    world.stopKeys();world.state.paused=true;updateControls();
    toast('This trail has reached its edge. Let it go, then start another.');pointerEnd();return;
  }
  if(Math.hypot(p[0]-last[0],p[1]-last[1],p[3]-(last[3]??0))>1.8&&stroke.points.length<512&&totalPoints()<4096){
    p[2]=pointer.pressure||.5;stroke.points.push(p);updateDraft();
  }
}
function followStroke(){strokeFrame=0;if(!stroke||!pointer)return;sampleStroke();if(stroke)strokeFrame=requestAnimationFrame(followStroke);}
canvas.addEventListener('pointerdown',event=>{
  if(touches.size>1)return;
  if(event.button!==0||state.saving)return;
  canvas.focus();canvas.setPointerCapture(event.pointerId);pointer={id:event.pointerId,x:event.clientX,y:event.clientY};
  wandered();
  if(world.state.making){
    if(state.draft.strokes.length>=128||totalPoints()>=4096){toast('Let this drawing go, then start another.');return;}
    const p=world.drawingPoint(event.clientX,event.clientY);
    if(!p){world.stopKeys();world.state.paused=true;updateControls();toast('This trail has reached its edge. Let it go, then start another.');pointerEnd();return;}
    stroke={kind:state.kind,ink:state.ink,seed:crypto.getRandomValues(new Uint32Array(1))[0],points:[p]};
    state.draft.strokes.push(stroke);
    sound.strokeStart(soundSample(event));
    strokeFrame=requestAnimationFrame(followStroke);
  }
});
canvas.addEventListener('pointermove',event=>{
  if(!pointer||pointer.id!==event.pointerId)return;
  const dx=event.clientX-pointer.x,dy=event.clientY-pointer.y;
  pointer.x=event.clientX;pointer.y=event.clientY;pointer.pressure=event.pressure;
  if(world.state.making&&stroke){
    sound.strokeMove(soundSample(event));
    sampleStroke();
  }else if(!world.state.making&&touches.size<2){world.look(dx,dy);sound.look(dx,dy);}
});
function pointerEnd(){
  cancelAnimationFrame(strokeFrame);strokeFrame=0;
  if(stroke){
    sound.strokeEnd();
    if(stroke.points.length<2)state.draft.strokes=state.draft.strokes.filter(s=>s!==stroke);
    stroke=null;updateDraft();saveDraft();
  }
  pointer=null;
}
canvas.addEventListener('pointerup',pointerEnd);canvas.addEventListener('pointercancel',pointerEnd);canvas.addEventListener('lostpointercapture',pointerEnd);
canvas.addEventListener('wheel',event=>{
  if(event.ctrlKey&&!world.state.making)sound.pinch(-event.deltaY*.14);
  if(wheelTravel(event,world)){updateControls();wandered();}
},{passive:false});
canvas.addEventListener('pointerdown',event=>{
  if(event.pointerType!=='touch')return;
  touches.set(event.pointerId,{x:event.clientX,y:event.clientY});
  if(touches.size===2){pinchGap=touchGap();pointer=null;}
},{capture:true});
canvas.addEventListener('pointermove',event=>{
  if(!touches.has(event.pointerId))return;
  touches.set(event.pointerId,{x:event.clientX,y:event.clientY});
  if(touches.size!==2||world.state.making)return;
  const gap=touchGap(),distance=(gap-pinchGap)*.06;pinchGap=gap;
  world.dolly(distance);sound.pinch(distance);wandered();
},{capture:true});
for(const type of ['pointerup','pointercancel'])canvas.addEventListener(type,event=>touches.delete(event.pointerId),{capture:true});
$('report').onclick=report;$('make').onclick=make;$('cancel').onclick=closeDrawing;$('leave').onclick=publish;$('surprise').onclick=surprise;
$('undo').onclick=()=>{if(state.saving)return;state.draft.strokes.pop();updateDraft();saveDraft();};

document.querySelectorAll('[data-kind]').forEach(button=>button.onclick=()=>{state.kind=button.dataset.kind;document.querySelectorAll('[data-kind]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));});
$('speed').oninput=$('drawing-speed').oninput=event=>{world.state.speed=Number(event.target.value);world.state.paused=false;updateControls();wandered();};
$('pause').onclick=()=>{world.stopKeys();world.state.paused=!world.state.paused;updateControls();};
$('drawing-drift').onclick=()=>{
  world.stopKeys();const drifting=!world.state.paused&&world.state.speed>0;
  world.state.paused=drifting;if(!drifting&&world.state.speed===0)world.state.speed=drawingSpeed;
  updateControls();
};
$('elsewhere').onclick=()=>{const i=ENVIRONMENTS.findIndex(e=>e.id===world.state.environment.id);world.visitEnvironment(ENVIRONMENTS[(i+1)%ENVIRONMENTS.length].id);wandered();};
$('turn').onclick=()=>{world.turnAround();sound.turn();wandered();};
function renderSound(s){
  const button=$('sound'),started=s.wanted&&!s.loading;
  if(started&&!s.needsTap&&!s.error&&[SOUND_FAILED,SOUND_PAUSED].includes($('status').textContent))$('status').classList.remove('visible');
  button.dataset.state=s.loading?'loading':!s.wanted?'off':s.needsTap?'restore':s.muted?'muted':'on';
  $('sound-label').textContent=s.error?'Retry sound':{loading:'Loading sound…',off:'Turn sound on',restore:'Resume sound',muted:'Turn sound on',on:'Turn sound off'}[button.dataset.state];
  button.setAttribute('aria-pressed',String(s.wanted&&!s.muted&&!s.needsTap));
  button.setAttribute('aria-label',$('sound-label').textContent);
  button.toggleAttribute('aria-busy',s.loading);
  $('volume').hidden=$('sound-reset').hidden=!started;
  document.body.classList.toggle('sound-on',started);
  if(s.needsTap)toast(SOUND_PAUSED);
  else if(s.error)toast(SOUND_FAILED);
}
$('sound').onclick=()=>{
  const s=sound.state;
  if(!s.wanted)sound.start().catch(()=>toast(SOUND_FAILED));
  else if(s.error)sound.retry();
  else if(s.needsTap)sound.resume();
  else sound.toggleMute();
};
$('volume').oninput=event=>sound.setVolume(Number(event.target.value));
$('sound-reset').onclick=()=>sound.reset();
document.addEventListener('pointerdown',()=>{if(sound.state.needsTap)sound.resume();},{capture:true});
soundAvailable().then(ok=>{$('sound').hidden=!ok;});
$('home').onclick=()=>{world.goHome();toast('Back at the beginning.');};
$('latest').onclick=()=>{if(world.state.making||state.saving)return;const item=chooseTrace(state.items,lastTrace,Math.random,curation);if(item){lastTrace=item.id;world.goTo(item);wandered();}else toast('The next trace could be yours.');};
$('fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{toast('Full screen is not available in this window.');}};
document.querySelectorAll('[data-move]').forEach(button=>{
  button.onpointerdown=event=>{button.setPointerCapture(event.pointerId);world.setKey(button.dataset.move,true);wandered();};
  button.onpointerup=button.onpointercancel=button.onlostpointercapture=()=>world.setKey(button.dataset.move,false);
});
addEventListener('keydown',event=>{
  if(document.querySelector('dialog[open]')||event.target.matches('input'))return;
  if(event.metaKey||event.ctrlKey||event.altKey)return;
  if(event.key==='Escape'&&world.state.making){closeDrawing();return;}
  if(event.key.toLowerCase()==='m'&&!event.repeat&&!world.state.making){make();return;}
  if(event.code==='Space'&&!event.repeat&&event.target.tagName!=='BUTTON'){event.preventDefault();$('pause').click();return;}
  if(['w','a','s','d','q','e','arrowleft','arrowright','arrowup','arrowdown'].includes(event.key.toLowerCase())){
    event.preventDefault();world.setKey(event.key,true);wandered();
  }
});
addEventListener('keyup',event=>world.setKey(event.key,false));
$('about-toggle').onclick=()=>{world.stopKeys();dialogPause=world.state.paused;world.state.paused=true;$('about').showModal();};
$('about-close').onclick=()=>$('about').close();
$('about').addEventListener('close',()=>{if(!$('archive').open){world.state.paused=dialogPause;updateControls();}});
$('archive-toggle').onclick=async()=>{
  if(!window.Asemic)await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='/asemic.js';script.onload=resolve;script.onerror=reject;document.head.append(script);});
  $('archive').showModal();$('about').close();showArchive();
};
function showArchive(){
  cancelAnimationFrame(archiveFrame);const item=SEEDS[archiveIndex];$('archive-name').textContent=item.title;
  $('archive-art').replaceChildren();
  if(item.id==='original'){const img=new Image();img.src='/art/original.svg';img.alt='Untranslatable, the original manuscript';$('archive-art').append(img);return;}
  archiveWork=window.Asemic.build(item.id);archiveCanvas=document.createElement('canvas');archiveCanvas.width=item.w;archiveCanvas.height=item.h;$('archive-art').append(archiveCanvas);
  const render=()=>{window.Asemic.draw(archiveCanvas,archiveWork,matchMedia('(prefers-reduced-motion: reduce)').matches?0:performance.now()/1000);archiveFrame=requestAnimationFrame(render);};render();
}
$('archive-prev').onclick=()=>{archiveIndex=(archiveIndex+SEEDS.length-1)%SEEDS.length;showArchive();};
$('archive-next').onclick=()=>{archiveIndex=(archiveIndex+1)%SEEDS.length;showArchive();};
$('archive-close').onclick=()=>$('archive').close();
$('archive').addEventListener('close',()=>{cancelAnimationFrame(archiveFrame);world.state.paused=dialogPause;updateControls();$('about-toggle').focus();});
try{const stored=JSON.parse(localStorage.getItem(draftKey));if(stored?.space&&stored.strokes?.length)state.draft=stored;}catch{}
usePalette(ENVIRONMENTS[0]);updateControls();sync();setInterval(()=>{if(!document.hidden)sync();},5000);
