import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {command} from '../core.mjs';
import {control,parseApps} from '../controls.mjs';
import {usage} from '../usage.mjs';

const line='1 987 501 S 2300 Tue Dec 22 05:55:05 2026     /Applications/Sample App.app/Contents/MacOS/Sample';
const [p]=parseApps(line,501);
test('Only user main apps, no helpers, system services or MemGuard',()=>{
  assert.equal(p.name,'Sample App');
  assert.equal(parseApps(line,502).length,0);
  for(const bad of [line.replace('Sample App','MemGuard'),line.replace(/^1/,'987'),line.replace('/Applications','/usr/bin')])
    assert.deepEqual(parseApps(bad,501),[]);
  assert.notEqual(parseApps(line.replace('05:55','05:56'),501)[0].id,p.id);
});
test('Reject stale PID, changed state, denied action and invalid confirmation before signal',async()=>{
  let signals=0;
  const opts={list:async()=>[p],authorize:async()=>true,signal:()=>signals++};
  for(const action of ['kill','resume','constructor','SIGKILL']) await assert.rejects(control({...p,action},opts));
  await assert.rejects(control({...p,action:'pause'},{...opts,authorize:async()=>false}));
  let calls=0;
  await assert.rejects(control({...p,action:'pause'},{...opts,list:async()=>[calls++?{...p,id:'other'}:p]}));
  assert.equal(signals,0);
});
test('Real signals and state verification on isolated child only',async()=>{
  const child=spawn('/bin/sleep',['30']);
  assert.ok(child.pid>1);
  const target={...p,pid:child.pid};
  const list=async()=>{
    if(child.signalCode)return [];
    const state=await command('/bin/ps',['-p',String(child.pid),'-o','state=']);
    return [{...target,paused:state.startsWith('T')}];
  };
  try {
    for(const action of ['pause','resume','kill']){
      const result=await control({...target,action,phrase:'BEENDEN '+child.pid},{list,authorize:async()=>true});
      assert.equal(result.action,action);
    }
    assert.equal(child.signalCode,'SIGKILL');
  } finally {if(!child.signalCode)child.kill('SIGKILL');}
});
test('Deck projection excludes private data and preserves unknown vs zero',async t=>{
  const home=await mkdtemp(join(tmpdir(),'mg-deck-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  const read=()=>usage(home,async()=>'vorhanden',{OPENAI_API_KEY:'SECRET'});
  assert.ok((await read()).warning);
  const dir=join(home,'.config/ai-usage-deck');
  await mkdir(dir,{recursive:true});
  await writeFile(join(dir,'state.json'),JSON.stringify({version:1,files:{SECRET:{}},lastSub:{codex:{detail:'SECRET',primary:{pct:0,label:'Wo'},secondary:{text:'n/v',pct:0}}}}));
  const result=await read();
  assert.ok(!JSON.stringify(result).includes('SECRET'));
  assert.deepEqual(result.rows[1].windows.map(w=>w.pct),[0,null]);
});
