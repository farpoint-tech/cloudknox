import {readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {command} from './core.mjs';

const origin='https://graph.microsoft.com';
const report="/v1.0/copilot/reports/getMicrosoft365CopilotUsageUserDetail(period='D28',version='v2')";
const sku='MICROSOFT_365_COPILOT_FOR_BUSINESS';
const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const day=s=>typeof s==='string' && /^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().startsWith(s)?s:null;
const count=n=>Number.isSafeInteger(n)&&n>=0?n:null;
const fail=message=>{throw new PublicError(message);};
class PublicError extends Error {}
const reason=e=>e instanceof PublicError?e.message:'Verbindung oder Antwort ungültig';

export function parseActivity(rows,upn){
  const found=rows.filter(x=>x.userPrincipalName?.toLowerCase()===upn.toLowerCase());
  if(found.length!==1)fail('Konto nicht eindeutig zuordenbar oder anonymisiert');
  const r=found[0];
  const p=(r.copilotActivityUserDetailsByPeriod??[r]).filter(x=>Number(x.reportPeriod)===28);
  if(p.length!==1||!day(r.reportRefreshDate))fail('D28 oder Berichtsdatum fehlt');
  const fields={...r,...p[0]};
  const prompts=count(fields.promptsSubmittedForAllApps??fields.promptsSubmitted);
  const days=count(fields.activeUsageDaysForAllApps??fields.activeUsageDays??fields.activeDays);
  if(prompts===null||days===null||days>28)fail('Prompt- oder Tageswerte fehlen');
  return {date:r.reportRefreshDate,last:day(r.lastActivityDate),prompts,days};
}

// Graph v1.0 also returns a CSV stream, including quoted names and embedded line breaks.
export function csvRows(text){
  const rows=[];let quoted=false,cell='',row=[];
  for(const c of text.replace(/^\uFEFF/,'').concat('\n')){
    if(c==='"'){quoted=!quoted;cell+=c;}
    else if(!quoted&&(c===','||c==='\n')){
      row.push(cell.replace(/^"|"$/g,'').replaceAll('""','"'));cell='';
      if(c==='\n'){if(row.length>1)rows.push(row);row=[];}
    } else if(c!=='\r')cell+=c;
  }
  if(quoted||!rows.length)fail('Bericht unlesbar');
  const headers=rows.shift().map(h=>h.trim().toLowerCase());
  return rows.map(values=>{
    const col=h=>values[headers.indexOf(h)];
    const number=h=>/^\d+$/.test(col(h))?Number(col(h)):null;
    return {userPrincipalName:col('user principal name'),reportPeriod:number('report period'),
      reportRefreshDate:col('report refresh date'),lastActivityDate:col('last activity date'),
      promptsSubmittedForAllApps:number('prompts submitted for all apps'),
      activeUsageDaysForAllApps:number('active usage days for all apps')};
  });
}
export function parseCredits(rows,month){
  const groups=new Map();
  for(const x of rows){
    if(x.unit!=='copilotCredit'||!Number.isFinite(x.consumedQuantity)||x.consumedQuantity<0||
       !['prepaid','overage','nonBillable'].includes(x.fundingClass)||groups.has(x.fundingClass))fail('Unbekannte Credit-Aufteilung');
    groups.set(x.fundingClass,x.consumedQuantity);
  }
  if(groups.size!==3)fail('Credit-Bericht unvollständig');
  return {month,credits:[...groups.values()].reduce((a,b)=>a+b,0),nonBillable:groups.get('nonBillable')};
}
export function verifyToken(token,cfg,app=false){
  const c=JSON.parse(Buffer.from(token.split('.')[1],'base64url'));
  if(c.tid!==cfg.tenant||!['https://graph.microsoft.com','https://graph.microsoft.com/','00000003-0000-0000-c000-000000000000'].includes(c.aud)||
    (app?(c.appid??c.azp)!==cfg.clientId:(c.upn??c.preferred_username??c.unique_name)?.toLowerCase()!==cfg.upn))
    fail('Tenant, Konto oder Ziel stimmt nicht');
  return token;
}
async function login(cfg,app){
  if(!app){
    let raw;
    try{raw=await command('/opt/homebrew/bin/az',['account','get-access-token','--subscription',cfg.subscription,'--resource-type','ms-graph','--output','json'],{timeout:18000});}
    catch{fail('Azure-CLI-Anmeldung prüfen');}
    return verifyToken(JSON.parse(raw).accessToken,cfg);
  }
  if(!guid.test(cfg.clientId))fail('App-ID fehlt');
  let secret;
  try {secret=await command('/usr/bin/security',['find-generic-password','-s','memguard-copilot','-a',cfg.clientId,'-w']);}
  catch{fail('App-Schlüssel im Schlüsselbund fehlt');}
  const body=new URLSearchParams({client_id:cfg.clientId,client_secret:secret,grant_type:'client_credentials',scope:origin+'/.default'});
  const response=await fetch('https://login.microsoftonline.com/'+cfg.tenant+'/oauth2/v2.0/token',{method:'POST',body,redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)fail('App-Anmeldung HTTP '+response.status);
  return verifyToken((await response.json()).access_token,cfg,true);
}
export async function collection(path,token,request=fetch){
  const rows=[];let url=new URL(path,origin);
  for(let page=0;page<20;page++){
    if(url.origin!==origin||url.pathname!==path.split('?')[0]||url.username||url.password)fail('Unsicherer Seitenlink');
    const csv=path===report;
    let res=await request(url,{headers:{Authorization:'Bearer '+token},redirect:csv?'manual':'error',signal:AbortSignal.timeout(15000)});
    if(csv && res.status===302){
      // A short-lived report URL is already authorized. Never forward the Graph token.
      const target=new URL(res.headers.get('location'));
      if(target.origin!=='https://reportsweu.office.com'||target.username||target.password)fail('Unbekannter Berichtsserver');
      res=await request(target,{redirect:'error',signal:AbortSignal.timeout(15000)});
    }
    if(res.status===404 && path.startsWith('/beta/copilot/costManagement/')){
      const detail=await res.json().catch(()=>null);
      if(detail?.error?.innerError?.code==='usageDataUnavailable')fail('Keine Verbrauchsdaten von Microsoft · kein bestätigter Nullwert');
    }
    if(!res.ok)fail('HTTP '+res.status);
    const raw=await res.text();
    if(path===report&&!raw.trimStart().startsWith('{'))return csvRows(raw);
    const data=JSON.parse(raw);
    if(path.startsWith('/v1.0/users/')&&path.endsWith('?$select=assignedLicenses')){
      if(!Array.isArray(data.assignedLicenses))fail('Lizenzzuweisung nicht lesbar');
      return data.assignedLicenses;
    }
    if(!Array.isArray(data.value))fail('Ungültiger Bericht');
    rows.push(...data.value);
    if(!data['@odata.nextLink'])return rows;
    url=new URL(data['@odata.nextLink']);
  }
  fail('Seitengrenze erreicht');
}

export async function measure(cfg,previous={},authenticate=login,read=collection,now=new Date().toISOString()){
  const month=now.slice(0,7);
  const appMode=Object.hasOwn(cfg,'clientId');
  const reports=authenticate(cfg,appMode);
  const jobs={
    license:async()=>{
      const token=await reports;
      const principal=appMode?'/v1.0/users/'+encodeURIComponent(cfg.upn)+'?$select=assignedLicenses':'/v1.0/me/licenseDetails?$select=skuPartNumber';
      const [pool,me]=await Promise.all([read('/v1.0/subscribedSkus?$select=skuId,skuPartNumber,consumedUnits,prepaidUnits',token),read(principal,token)]);
      const item=pool.find(x=>x.skuPartNumber===sku);
      if(!item||!me.length||(appMode&&(!guid.test(item.skuId)||me.some(x=>!guid.test(x.skuId))))||count(item.consumedUnits)===null||count(item.prepaidUnits?.enabled)===null)fail('Lizenzdaten unvollständig');
      return {enabled:item.prepaidUnits.enabled,used:item.consumedUnits,auth:appMode?'Entra-App':'Azure CLI',assigned:me.some(x=>appMode?x.skuId.toLowerCase()===item.skuId.toLowerCase():x.skuPartNumber===sku)};
    },
    activity:async()=>parseActivity(await read(report,await reports),cfg.upn),
    funding:async()=>parseCredits(await read('/beta/copilot/costManagement/usageReports/fundingUsageRecords?month='+month,await reports),month)
  };
  const result={checked:now};
  await Promise.all(Object.entries(jobs).map(async ([key,job])=>{
    try{result[key]={...await job(),at:now,source:'Graph'};}
    catch(e){result[key]={...previous[key],error:reason(e)};}
  }));
  return result;
}

// Opt-in per Mac. No customer data or credentials in the application bundle.
export function watchCopilot(home){
  const dir=join(home,'Library/Application Support/MemGuard');
  const file=join(dir,'copilot-cache.json');
  let state=null,timer,closed=false;
  async function refresh(){
    try{
      const cfg=JSON.parse(await readFile(join(dir,'copilot.json'),'utf8'));
      if(!guid.test(cfg.tenant)||(!Object.hasOwn(cfg,'clientId')&&!guid.test(cfg.subscription))||typeof cfg.upn!=='string'||!cfg.upn.includes('@'))fail('Konfiguration prüfen');
      const key=[cfg.tenant,cfg.upn,cfg.subscription].join('|');
      let prior=cfg.snapshot??{};
      try{
        const cached=JSON.parse(await readFile(file,'utf8'));
        if(cached.key===key)prior=cached.data;
      }catch(e){if(e.code!=='ENOENT')console.warn('Copilot-Cache nicht lesbar');}
      state={...prior,billing:cfg.snapshot?.billing,pending:true};
      const next=await measure(cfg,prior);
      state={...next,billing:cfg.snapshot?.billing};
      const tmp=file+'.'+randomUUID();
      await writeFile(tmp,JSON.stringify({key,data:next}),{flag:'wx',mode:0o600});
      await rename(tmp,file);
    }catch(e){
      if(e.code==='ENOENT')state=null;
      else state={error:'Lokale Copilot-Konfiguration oder Cache prüfen'};
    }finally{if(!closed)timer=setTimeout(refresh,3600000).unref();}
  }
  void refresh();
  return {current:()=>state,stop(){closed=true;clearTimeout(timer);}};
}
