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
