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
} finally {
  Date.now=initTime;
  database.close();
}
console.log('Refresh authentication, single claim, expiry and fifteen-minute limit passed');
