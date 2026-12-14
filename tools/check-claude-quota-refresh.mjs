import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {requestClaudeRefresh,validSample} from '../src/bushitsu-quota.js';

const source = readFileSync(new URL('../src/bushitsu-sns.js', import.meta.url),'utf8');
const start = source.indexOf('  quotaInit()');
const end = source.indexOf('  questsPut(items)',start);
// Cloudflare's Durable Object runtime is unavailable in Node. Run its actual
// quota methods against SQLite with the same synchronous SQL cursor interface.
const {quotaInit,quotaPut,quotaRead,quotaRefresh} = new Function('return ({'+
  source.slice(start,end).replace(/^  (quota\w+\([^)]*\))/gm,',$1').replace(/^,/, '')+'})')();
const database = new DatabaseSync(':memory:');
const state = {
  quotaInit,quotaPut,quotaRead,quotaRefresh,
  sql:{exec(query,...args){
    const statement=database.prepare(query);
    if (!/^\s*SELECT\b/i.test(query)&&!/\bRETURNING\b/i.test(query)) {
      statement.run(...args);
      return null;
    }
    return {one:()=>statement.get(...args),toArray:()=>statement.all(...args)};
  }}
};
const initTime=Date.now;
let now=20_000;
Date.now=()=>now*1000;
try {
  const env={BUSHITSU_QUOTA_ENABLED:'1',BUSHITSU_STORE:{idFromName:()=>1,get:()=>state}};
  const url='https://example.test/bushitsu/__quota-refresh';
  const req=(kind='auto',origin='https://example.test')=>new Request(url,{
    method:'POST',headers:{Origin:origin,'X-Quota-Refresh':kind}
  });
  assert.equal((await requestClaudeRefresh(req(),env,()=>true)).status,404);
  env.BUSHITSU_CLAUDE_REFRESH_ENABLED='1';
  assert.equal((await requestClaudeRefresh(req(),env,()=>false)).status,403);
  assert.equal((await requestClaudeRefresh(req('auto','https://other.test'),env,()=>true)).status,403);
  assert.equal((await requestClaudeRefresh(req('invalid'),env,()=>true)).status,400);
  const send=async(kind)=>(await requestClaudeRefresh(req(kind),env,()=>true)).json();
  assert.deepEqual(await send(),{state:'offline'});
  assert.deepEqual(state.quotaRefresh('claim'),{ok:true,request:null});
  assert.equal((await send('auto')).state,'pending');
  assert.equal((await send('manual')).state,'pending');
  const request=now;
  assert.equal(state.quotaRefresh('claim').request,request);
  assert.equal(state.quotaRefresh('claim').request,null);
  ++now;
  assert.equal(state.quotaPut({provider:'codex',observed_at:now}),true);
  assert.equal(state.quotaRefresh('status').pending,true);
  assert.equal(state.quotaPut({provider:'claude',observed_at:now}),true);
  assert.equal(state.quotaRefresh('status').pending,false);
  assert.equal((await send('auto')).state,'recent');
  assert.equal((await send('manual')).state,'recent');
  now+=899;
  state.quotaRefresh('claim');
  assert.equal((await send('auto')).state,'recent');
  ++now;
  assert.equal((await send('auto')).state,'pending');
  now+=240;
  assert.equal(state.quotaRefresh('status').pending,false);
  assert.equal(state.quotaRefresh('claim').request,null);
  assert.equal((await send('auto')).state,'pending');
  assert.equal((await send('manual')).state,'pending');
  const requestMuse=(authorized=true,kind='auto')=>requestClaudeRefresh(new Request(url,{
    method:'POST',headers:{Origin:'https://example.test','X-Quota-Provider':'muse','X-Quota-Refresh':kind}
  }),env,()=>authorized);
  assert.equal((await requestMuse()).status,404);
  env.BUSHITSU_MUSE_REFRESH_ENABLED='1';
  assert.equal((await requestMuse(false)).status,403);
  assert.equal((await requestMuse(true,'manual')).status,400);
  state.quotaRefresh('claim','muse');
  assert.equal((await (await requestMuse()).json()).state,'pending');
  assert.equal(state.quotaRefresh('claim','muse').request,now);
  assert.equal(state.quotaRefresh('claim','muse').request,null);
  const weekly={slot:'primary',minutes:10080,remaining_pct:82,reset_at:54000};
  const muse={provider:'muse',observed_at:++now,windows:[weekly]};
  assert.equal(validSample(muse,now),true);
  for(const data of [{...weekly,minutes:300},{...weekly,reset_at:54001},{...weekly,extra_tokens:100}]) {
    assert.equal(validSample({...muse,windows:[data]},now),false);
  }
  assert.equal(state.quotaPut(muse),true);
  assert.equal(state.quotaRefresh('status','muse').pending,false);
  assert.equal(state.quotaRefresh('status').pending,true);
  assert.equal((await (await requestMuse()).json()).state,'recent');
  // Exercise the authenticated failure route with the actual SQLite logic.
  const handlerStart=source.indexOf('export async function handleBushitsuAi(');
  const handlerEnd=source.indexOf('  if (f.kind === "ikusei")',handlerStart);
  assert(handlerStart>=0 && handlerEnd>handlerStart);
  const handleBushitsuAi=new Function('store','return ('+
    source.slice(handlerStart,handlerEnd).replace(/^export /,'')+'return json({ok:false},404);})')(()=>state);
  const report=(request,token='fixture-token',kind='claude-quota-failed')=>handleBushitsuAi(
    new Request('https://example.test/bushitsu/__ai',{
      method:'POST',body:JSON.stringify({kind,token,request}),
    }),env,value=>value==='fixture-token',
  );
  const failedRequest=state.quotaRefresh('claim').request;
  assert.equal(typeof failedRequest,'number');
  assert.equal((await report(failedRequest,'denied')).status,403);
  assert.equal((await report(String(failedRequest))).status,400);
  assert.equal((await report(failedRequest-1)).status,409);
  assert.equal((await report(failedRequest,'fixture-token','muse-quota-failed')).status,409);
  assert.equal(state.quotaRefresh('status').pending,true);
  assert.equal((await report(failedRequest)).status,200);
  assert.equal((await report(failedRequest)).status,409);
  assert.equal(state.quotaRefresh('status').pending,false);
  assert.equal(state.quotaRefresh('status').failed,true);
  assert.equal(state.quotaRead().find(row=>row.provider==='claude').observed_at,20001);
  assert.equal((await send('auto')).state,'recent');
  now=failedRequest+240;
  state.quotaRefresh('claim');
  assert.equal((await send('auto')).state,'pending');
  assert.equal(state.quotaRefresh('status').failed,false);
  assert.equal((await report(failedRequest)).status,409);
} finally {
  Date.now=initTime;
  database.close();
}
const html=readFileSync(new URL('../public/bushitsu/index.html',import.meta.url),'utf8');
const renderSource=html.slice(html.indexOf('function showClaudeRefresh()'),html.indexOf('async function refreshQuota(provider)'));
const controls={}, status={};
const render=new Function('claudeRefreshControls','claudeRefreshStatus','quotaRefreshStates',renderSource+';showClaudeRefresh()');
render(controls,status,{claude:{pending:true,failed:false},muse:null});
assert.equal(status.textContent,'Claudeの残量を取得中');
render(controls,status,{claude:{pending:false,failed:true},muse:{pending:true,failed:false}});
assert.equal(status.textContent,'Claudeの残量を更新できませんでした。Museの残量を取得中');
assert.equal(controls.hidden,false);
render(controls,status,{claude:{pending:false,failed:false},muse:null});
assert.equal(controls.hidden,true);
console.log('Refresh authentication, single claim, failure acknowledgment, expiry, cooldown and UI status passed');
