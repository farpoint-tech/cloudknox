import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseActivity,parseCredits,verifyToken,measure,collection,csvRows} from '../copilot.mjs';
const upn='test@example.org';
const row={reportRefreshDate:'2026-12-28',userPrincipalName:upn,lastActivityDate:'2026-12-06',copilotActivityUserDetailsByPeriod:[{reportPeriod:28,promptsSubmittedForAllApps:3,activeUsageDaysForAllApps:2}]};
test('D28 matches only one account and preserves reported zero',()=>{
  assert.equal(parseActivity([row],upn).days,2);
  assert.throws(()=>parseActivity([row,row],upn));
  assert.throws(()=>parseActivity([row],'other'));
  assert.throws(()=>parseActivity([{...row,copilotActivityUserDetailsByPeriod:[{reportPeriod:28}]}],upn));
  const csv='User Principal Name,Display Name,Report Period,Report Refresh Date,Prompts submitted for all apps,Active Usage Days for all apps\r\n'+upn+',"A, B",28,2026-12-28,0,0';
  assert.equal(parseActivity(csvRows(csv),upn).prompts,0);
});
test('Funding includes nonbillable and rejects duplicates and empty results',()=>{
  const funds=['prepaid','overage','nonBillable'].map((fundingClass,i)=>({fundingClass,unit:'copilotCredit',consumedQuantity:i}));
  assert.equal(parseCredits(funds,'2026-12').credits,3);
  assert.throws(()=>parseCredits([]));
  assert.throws(()=>parseCredits([...funds,funds[0]]));
});
test('Tenant and identity mismatch stop before Graph',()=>{
  const token='x.'+Buffer.from(JSON.stringify({tid:'tenant',upn,aud:'https://graph.microsoft.com'})).toString('base64url')+'.x';
  assert.throws(()=>verifyToken(token,{tenant:'foreign',upn}));
  assert.throws(()=>verifyToken(token,{tenant:'tenant',upn:'other'}));
  assert.equal(verifyToken(token,{tenant:'tenant',upn}),token);
});
test('403 retains dated evidence, no credentials or other accounts in output',async()=>{
  const result=await measure({upn},{funding:{credits:4,month:'2026-11'}},async()=>'SECRET',
    (path,token)=>collection(path,token,async()=>path.includes('/reports/')?Response.json({value:[row]}):new Response('SECRET',{status:403})));
  assert.equal(result.funding.error,'HTTP 403');
  assert.equal(result.funding.month,'2026-11');
  assert.equal(result.activity.prompts,3);
  assert.equal(result.license.used,undefined);
  assert.ok(!JSON.stringify(result).includes('SECRET'));
  assert.ok(!JSON.stringify(result).includes(upn));
});
test('No redirect or foreign nextLink allowed',async()=>{
  let n=0;
  await assert.rejects(collection('/v1.0/example','token',async(url,opts)=>{
    n++;assert.equal(opts.redirect,'error');
    return Response.json({value:[],'@odata.nextLink':'https://example.org/v1.0/example'});
  }),/Seitenlink/);
  assert.equal(n,1);
});
const d28="/v1.0/copilot/reports/getMicrosoft365CopilotUsageUserDetail(period='D28',version='v2')";
test('Graph CSV download only on verified host and without credentials',async()=>{
  let calls=0;
  const rows=await collection(d28,'sample',async (url,options)=>{
    calls++;
    if(calls===1){
      assert.equal(options.redirect,'manual');
      return Response.redirect('https://reportsweu.office.com/data',302);
    }
    assert.equal(options.headers,undefined);
    assert.equal(options.redirect,'error');
    return new Response('User Principal Name,Report Period,Report Refresh Date,Prompts submitted for All Apps,Active Usage Days for All Apps\n'+upn+',28,2026-12-28,3,2');
  });
  assert.equal(parseActivity(rows,upn).days,2);
  assert.equal(calls,2);
  await assert.rejects(collection(d28,'sample',async()=>Response.redirect('https://reportsweu.office.com.example.org/',302)),/Berichtsserver/);
});
test('Unavailable credits do not replace the previous dated measurement',async()=>{
  const result=await measure({upn},{funding:{credits:7,month:'2026-11'}},async()=>'sample',
    (path,t)=>collection(path,t,async()=>Response.json({error:{innerError:{code:'usageDataUnavailable'}}},{status:404})));
  assert.match(result.funding.error,/Keine Verbrauchsdaten/);
  assert.equal(result.funding.credits,7);
  assert.equal(result.funding.month,'2026-11');
});
test('App-only uses one login and compares SKU IDs for the configured UPN',async()=>{
  const cfg={upn:'test+one@example.org',clientId:'app'};
  const modes=[];
  const id='12345678-1234-1234-1234-123456789abc';
  const data=await measure(cfg,{},async(_,app)=>{modes.push(app);return 'app-token';},
    (path,token)=>collection(path,token,async(url,opts)=>{
      if(opts.headers.Authorization!=='Bearer app-token')throw Error('wrong token');
      if(url.pathname==='/v1.0/subscribedSkus')return Response.json({value:[{skuId:id,skuPartNumber:'MICROSOFT_365_COPILOT_FOR_BUSINESS',consumedUnits:1,prepaidUnits:{enabled:1}}]});
      if(url.pathname==='/v1.0/users/test%2Bone%40example.org')return Response.json({assignedLicenses:[{skuId:id}]});
      return Response.json({value:[]});
    }));
  assert.deepEqual(modes,[true]);
  assert.equal(data.license.assigned,true);
  assert.equal(data.license.auth,'Entra-App');
});
test('No fallback to delegated login when app auth fails',async()=>{
  const modes=[];
  const result=await measure({upn,clientId:''},{},async(_,app)=>{modes.push(app);throw Error('secret');});
  assert.deepEqual(modes,[true]);
  assert.ok(result.license.error);
});
import {parseBalance,parseCost} from '../copilot.mjs';
test('Cowork service only, zero is distinct from missing',()=>{
  const q={unit:'copilotCredit',value:50};
  const item={serviceId:'cowork',configuredPerUserLimit:q,remainingQuantity:{...q,value:0}};
  assert.equal(parseBalance([{...item,serviceId:'opal'},item]).remaining,0);
  assert.throws(()=>parseBalance([]));
  assert.throws(()=>parseBalance([item,item]));
});
test('Cost aggregation excludes other services and refuses missing and mixed data',()=>{
  const columns=['PreTaxCost','ServiceName','Meter','Currency'].map(name=>({name}));
  const r=[2,'Microsoft Copilot Studio','x','EUR'];
  assert.equal(parseCost({columns,rows:[r,r,[100,'SQL','x','EUR']]}).amount,4);
  assert.throws(()=>parseCost({columns,rows:[]}));
  assert.throws(()=>parseCost({columns,rows:[r,[2,r[1],'y','USD']]}));
});
import {parseServices} from '../copilot.mjs';
test('Shared credit limit requires matching policy, not just six equal numbers',()=>{
  const q={value:50,unit:'copilotCredit'};
  const rows=['cowork','copilotCode','opal','teamsInterpreter','teamsPhoneAgent','workIQ'].map(serviceId=>({serviceId,spendingPolicyId:'private-id',configuredPerUserLimit:q,remainingQuantity:q,consumedQuantity:0,unit:q.unit,isConsumptionAllowed:true}));
  const r=parseServices(rows);
  assert.equal(r.shared,true);assert.equal(r.remaining,50);assert.equal(r.items.length,6);
  assert.ok(!JSON.stringify(r).includes('private-id'));
  assert.equal(parseServices(rows.slice(1)).shared,false);
  assert.equal(parseServices([...rows,rows[0]]).shared,false);
  rows[2].spendingPolicyId='other';
  assert.equal(parseServices(rows).shared,false);
  rows[2].spendingPolicyId=null;
  assert.equal(parseServices(rows).items[2].group,null);
});
import {retryDelay,costSnapshot,readCost} from '../copilot.mjs';
test('Azure throttling honors longest delay across restart, keeps price and recovers',async()=>{
  const now=Date.now(),month=new Date(now).toISOString().slice(0,7);
  const headers={'retry-after':'90','x-ms-ratelimit-microsoft.costmanagement-clienttype-retry-after':'120'};
  assert.equal(retryDelay(new Headers(headers),0),121000);
  assert.equal(retryDelay(new Headers(),3),241000);
  const prev={amount:4,currency:'EUR',month,at:new Date(now).toISOString()};
  let n=0,client;
  const loader=(m,a)=>readCost('sub','token',m,a,async(url,o)=>{
    n++;client=o.headers.ClientType;
    return new Response('',{status:429,headers});
  });
  const result=await costSnapshot(prev,loader,now);
  assert.equal(client,'Farpoint.MemGuard');
  assert.equal(result.amount,4);
  assert.equal(result.error,'Azure HTTP 429');
  assert.ok(Date.parse(result.next)>=now+120000);
  await costSnapshot(JSON.parse(JSON.stringify(result)),loader,now+60000);
  assert.equal(n,1);
  const ok=await costSnapshot(result,async()=>({...prev,amount:6}),Date.parse(result.next)+1);
  assert.equal(ok.amount,6);assert.equal(ok.error,undefined);
});
import {costFor} from '../copilot.mjs';
test('Sponsored offer blocks query, rechecks offer after tariff change',async()=>{
  const cfg={tenant:'example',balances:{subscription:'sub'}};
  let quotaId='Sponsored_2016-01-01',posts=0;
  const run=()=>costFor(cfg,async()=>'sample','2026-12',0,async(url,o)=>{
    if(!o.method)return Response.json({subscriptionId:'sub',tenantId:'example',subscriptionPolicies:{quotaId}});
    posts++;
    return Response.json({properties:{columns:['PreTaxCost','Currency','ServiceName'].map(name=>({name})),rows:[[2,'EUR','Microsoft Copilot Studio']]}});
  });
  await assert.rejects(run(),/Sponsorship/);assert.equal(posts,0);
  quotaId='other';assert.equal((await run()).amount,2);assert.equal(posts,1);
});
