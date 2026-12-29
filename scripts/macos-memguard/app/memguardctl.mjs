#!/usr/bin/env node
// SSH forced command: only accept this grammar. Never evaluate SSH_ORIGINAL_COMMAND.
const origin='http://127.0.0.1:8765';
async function request(path,data){
  const init={redirect:'error',signal:AbortSignal.timeout(60000)};
  if(data){
    const {token}=await request('session');
    init.method='POST';
    init.headers={'Content-Type':'application/json',Origin:origin,'X-Memguard-Token':token};
    init.body=JSON.stringify({...data,confirm:true});
  }
  const response=await fetch(origin+'/api/'+path,init);
  const result=await response.json();
  if(!response.ok)throw Error(result.error||'HTTP '+response.status);
  return result;
}
async function main(){
  const args=process.argv.slice(2);
  const cmd=args.length===1&&args[0]==='--ssh'?(process.env.SSH_ORIGINAL_COMMAND||''):args.join(' ');
  if(cmd==='apps'||cmd==='usage')return request(cmd);
  const m=cmd.match(/^(pause|resume|kill) ([1-9]\d{0,8}) ([a-f0-9]{24}) --confirm$/);
  if(!m)throw Error('memguardctl apps | usage | pause|resume|kill PID ID --confirm');
  return request('apps',{action:m[1],pid:Number(m[2]),id:m[3],phrase:m[1]==='kill'?'BEENDEN '+m[2]:null});
}
try {console.log(JSON.stringify(await main(),null,2));}
catch(e){console.error(JSON.stringify({error:e.message}));process.exitCode=1;}
