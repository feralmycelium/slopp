import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';

const root=resolve(import.meta.dirname,'..'),tmp=await mkdtemp(tmpdir()+'/slopp-first-load-');
const port=String(9900+Math.floor(Math.random()*80)),base='http://127.0.0.1:'+port;
const server=spawn('bun',['tests/serve.js'],{cwd:root,env:{...process.env,TEST_DATABASE:tmp+'/world.sqlite',TEST_PORT:port},stdio:'inherit'});
const message='The connection slipped. Trying again.';
let browser;
try{
  for(let i=0;i<80;i++){try{if((await fetch(base+'/api/world')).ok)break;}catch{}await new Promise(r=>setTimeout(r,100));}
  browser=await chromium.launch({headless:true,args:['--mute-audio']});
  async function visit(online){
    const page=await(await browser.newContext()).newPage(),net={online,tries:0};
    await page.route('**/api/world*',route=>{net.tries++;return net.online?route.continue():route.abort();});
    await page.addInitScript(text=>{window.slips=0;window.seen=false;addEventListener('DOMContentLoaded',()=>new MutationObserver(()=>{const status=document.getElementById('status');if(status.textContent===text){window.slips++;window.seen=status.classList.contains('visible');}}).observe(document.getElementById('status'),{childList:true}));},message);
    await page.goto(base);await page.waitForFunction(()=>window.manuscript?.ready);
    return {page,net};
  }
  const polls=async(net,n)=>{const from=net.tries;for(let i=0;i<200&&net.tries<from+n;i++)await new Promise(r=>setTimeout(r,100));await new Promise(r=>setTimeout(r,300));};

  const down=await visit(false);
  assert.equal(await down.page.textContent('#status'),message,'a visitor is told when the world cannot load');
  assert(await down.page.evaluate(()=>seen),'the message can be seen');
  await polls(down.net,2);
  assert.equal(await down.page.evaluate(()=>slips),1,'it is said once, not on every retry');

  const up=await visit(true);up.net.online=false;await polls(up.net,1);
  assert.equal(await up.page.evaluate(()=>slips),0,'a later slip stays quiet once the world is there');
  console.log('first load: ok');
}finally{await browser?.close();server.kill();await rm(tmp,{recursive:true,force:true});}
