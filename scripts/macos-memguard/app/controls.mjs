import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {command} from './core.mjs';

const actions = {pause:['SIGSTOP','Pausieren'],resume:['SIGCONT','Fortsetzen'],kill:['SIGKILL','Sofort beenden']};
export function parseApps(raw,uid) {
  return raw.split('\n').flatMap(line=>{
    const m=line.trim().match(/^1\s+(\d+)\s+(\d+)\s+(\S+)\s+(\d+)\s+(.{24})\s+((?:\/System)?\/Applications\/([^/]+)\.app\/Contents\/MacOS\/[^/]+)$/);
    if(!m || Number(m[2])!==uid || Number(m[1])<=1 || /^[ZX]/.test(m[3])) return [];
    const name=m[7];
    if(/memguard|defender|security|antivirus|sentinel|falcon|sophos|tailscale|vpn|^finder$|^dock$|loginwindow|system settings|^terminal$|^iterm|^codex$|^claude$|stream deck|bitwarden|1password|heylogin|anydesk|greybeard/i.test(name) || /[\p{C}]/u.test(name)) return [];
    const id=createHash('sha256').update(JSON.stringify([m[1],m[2],m[5],m[6]])).digest('hex').slice(0,24);
    return [{pid:Number(m[1]),id,name,paused:m[3].startsWith('T'),rssBytes:Number(m[4])*1024}];
  }).sort((a,b)=>b.rssBytes-a.rssBytes);
}
export async function apps(run=command) {
  return parseApps(await run('/bin/ps',['-axo','ppid=,pid=,uid=,state=,rss=,lstart=,comm=']),process.getuid());
}
async function approve(message) {
  const script='on run argv\nset r to display dialog (item 1 of argv) with title "MemGuard · Einzelfreigabe" buttons {"Abbrechen", "Ausführen"} default button 1 cancel button 1 giving up after 45 with icon caution\nif gave up of r then return "timeout"\nreturn button returned of r\nend run';
  try {return await command('/usr/bin/osascript',['-e',script,message],{timeout:50000})==='Ausführen';}
  catch {return false;}
}
export async function control({id,pid,action,phrase},{list=apps,signal=process.kill,authorize=approve}={}) {
  if(typeof action!=='string'||!Object.hasOwn(actions,action)||!Number.isSafeInteger(pid)||pid<=1||typeof id!=='string') throw Error('Ungültige Aktion oder PID.');
  if(action==='kill' && phrase!=='BEENDEN '+pid) throw Error('Bestätigung für diese PID fehlt.');
  const [sig,label]=actions[action];
  const current=async()=> (await list()).find(p=>p.pid===pid && p.id===id);
  const target=await current();
  if(!target||target.paused===(action==='pause')&&action!=='kill') throw Error('Ziel oder Zustand geändert. Programme neu laden.');
  const message=target.name+' · PID '+pid+' · 1 Prozess\n'+(target.paused?'Pausiert':'Aktiv')+' → '+label+' ('+sig+')'+
    (action==='kill'?'\nUngesicherte Arbeit geht möglicherweise verloren.':'');
  if(!await authorize(message)) throw Error('Keine lokale Freigabe. Kein Signal gesendet.');
  if((await current())?.paused!==target.paused) throw Error('Ziel inzwischen geändert. Kein Signal gesendet.');
  signal(pid,sig);
  for(const ms of [100,300,800]) {
    await wait(ms);
    let after;
    try {after=await current();} catch {break;}
    if(action==='kill'?!after:after?.paused===(action==='pause'))
      return {pid,action,message:target.name+' · PID '+pid+' · '+(after?(after.paused?'pausiert':'fortgesetzt'):'ursprünglicher Prozess nicht mehr aktiv')};
  }
  throw Error('Signal gesendet. Ergebnis unbestätigt, Prozessliste prüfen.');
}
