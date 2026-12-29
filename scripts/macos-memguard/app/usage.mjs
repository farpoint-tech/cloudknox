import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {userInfo} from 'node:os';
import {command} from './core.mjs';

const providers={
  claude:['Claude','anthropic-admin','ANTHROPIC_API_KEY'],
  codex:['OpenAI · Codex','openai-admin','OPENAI_API_KEY'],
  copilot:['GitHub Copilot','github-billing-pat'],
  gemini:['Gemini',null,'GEMINI_API_KEY','GOOGLE_API_KEY'],
  grok:['Grok','xai-management','XAI_API_KEY'],
  m365copilot:['Microsoft 365 Copilot','m365-copilot-app'],
  devin:['Devin',null,'DEVIN_API_KEY'],
  mistral:['Mistral',null,'MISTRAL_API_KEY'],
  openrouter:['OpenRouter','openrouter','OPENROUTER_API_KEY'],
  supermemory:['Supermemory','supermemory','SUPERMEMORY_API_KEY'],
  deepseek:['DeepSeek',null,'DEEPSEEK_API_KEY']
};
async function metadata(service) {
  // No -w or -g. Discard all attributes, including account names.
  try {await command('/usr/bin/security',['find-generic-password','-s',service,'-a',userInfo().username]);return 'vorhanden';}
  catch(e) {return e.code===44?'kein Eintrag':'unbekannt';}
}
const timestamp=s=>typeof s==='string' && Number.isFinite(Date.parse(s))?new Date(s).toISOString():null;
export async function usage(home,probe=metadata,env=process.env) {
  let deck,warning;
  try {
    deck=JSON.parse(await readFile(join(home,'.config/ai-usage-deck/state.json'),'utf8'));
    if(deck?.version!==1||!deck.lastSub) throw Error('schema');
  } catch {deck=null;warning='Stream-Deck-Daten fehlen oder sind nicht lesbar.';}
  const rows=await Promise.all(Object.entries(providers).map(async ([provider,[name,service,...vars]])=>{
    const sub=deck?.lastSub[provider];
    const keys=vars.filter(key=>env[key]?.trim());
    if(!service&&!sub&&!keys.length&&!['gemini','devin'].includes(provider)) return null;
    const windows=[sub?.primary,sub?.secondary].filter(Boolean).map(w=>({
      label:['5h','Wo','Mo','Chat','Code','Lizenz','Tag','Woche','Monat','Extra'].includes(w.label)?w.label:'Kontingent',
      reset:timestamp(w.resetAt), text:['ja','nein','n/v'].includes(w.text)?w.text:null,
      pct:w.text===undefined && Number.isFinite(w.pct)&&w.pct>=0?w.pct:null
    }));
    const plan=typeof sub?.plan==='string'&&/^[\p{L}\d _+.()-]{1,55}$/u.test(sub.plan)&&!/^sk-/i.test(sub.plan)?sub.plan:null;
    return {name,plan,windows,at:timestamp(sub?.fetchedAt),keys,service,status:service?await probe(service):null,
      billing:Array.isArray(deck?.apiProviders)&&deck.apiProviders.includes(provider)};
  }));
  return {warning,rows:rows.filter(Boolean)};
}
