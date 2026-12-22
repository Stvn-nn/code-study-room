'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {StudyRoom}=require('../server/room.cjs');
const {units,levels,languages}=require('../server/catalog.cjs');
const {generate}=require('../server/providers.cjs');
const {start,extract}=require('../server/index.cjs');
const {once}=require('node:events');
const host={type:'create',name:'A'};
const open=async(port,first)=>{
  const origin='http://127.0.0.1:'+port;
  const ws=new WebSocket(origin.replace('http','ws')+'/live',{headers:{Origin:origin}});
  const queue=[];
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.type==='ping')ws.send('{"type":"pong"}');else queue.push(m)};
  const read=async fn=>{
    for(let n=0;n<300;n++){
      const idx=queue.findIndex(fn);
      if(idx!==-1)return queue.splice(idx,1)[0];
      await new Promise(r=>setTimeout(r,10));
    }
    throw Error('Missing live message '+fn);
  };
  const send=m=>ws.send(JSON.stringify(m));
  await once(ws,'open');send(first);
  const auth=await read(m=>m.type==='welcome');
  return {ws,auth,read,send};
};
test('33 units, each with four distinct prompts, six languages',()=>{
  assert.equal(units.length,33);assert.equal(languages.length,6);
  assert.equal(new Set(units.flatMap(u=>u.questions)).size,132);
  for(const u of units)assert.equal(u.questions.length,4);
});
test('reject invalid changes without altering the round, deduplicate requests and keep settings in round',()=>{
  const r=new StudyRoom(),m={type:'difficulty',base:0,id:'a',level:3};
  assert.throws(()=>r.change(m,false),/host/);
  assert.throws(()=>r.change({...m,level:4},true),/level/);
  const a=r.change(m,true);assert.equal(a.difficulty,'Challenge');assert.equal(a.round,2);
  assert.deepEqual(a,r.change(m,true));
  assert.throws(()=>r.change({...m,id:'b'},true),/changed/);
  assert.equal(r.change({type:'settings',id:'c',base:1,mode:'Exam simulation',minutes:15,hints:false},true).round,2);
  assert.equal(r.snapshot().hint,'');
});
test('two live clients, host-only upload, instant level replacement, late join, resumed client and private custom content',async t=>{
  const s=start(0);await once(s,'listening');const clients=[];
  t.after(()=>{for(const c of clients)c.ws.close();s.close()});
  const port=s.address().port;
  async function join(msg){let c=await open(port,msg);clients.push(c);return c}
  const a=await join(host);const code=a.auth.code;
  const b=await join({type:'join',name:'B',code});
  const old=await b.read(m=>m.roster?.length===2);
  const request={type:'difficulty',level:2,base:0,id:'first'};
  b.send(request);assert.match((await b.read(m=>m.type==='error')).message,/host/);
  a.send(request);
  const updated=await b.read(m=>m.revision===1);
  assert.notEqual(updated.prompt,old.prompt);assert.equal(updated.difficulty,'Application');
  assert.equal(updated.prompt,(await a.read(m=>m.revision===1)).prompt);
  const c=await join({type:'join',name:'C',code});
  assert.equal((await c.read(m=>m.roster?.length===3)).prompt,updated.prompt);
  b.ws.close();await a.read(m=>m.roster?.length===2&&m.revision===1);
  a.send({type:'publish',base:1,id:'new',pack:{title:'Loops',questions:['easy','practice','apply','challenge'],reviewed:true,original:'PRIVATE',reference:'SECRET'}});
  const again=await join({type:'resume',key:b.auth.key,code});
  const item=await again.read(m=>m.type==='state');
  assert.equal(item.prompt,'apply');assert.equal(item.roster.length,3);assert.equal(item.bank,undefined);
  assert.doesNotMatch(JSON.stringify(item),/PRIVATE|SECRET|challenge/);
  a.send({type:'difficulty',base:2,id:'upd',level:3});
  assert.equal((await again.read(m=>m.revision===3)).prompt,'challenge');
  const post=async u=>fetch('http://127.0.0.1:'+port+'/extract?name=note.txt',{method:'POST',headers:{Origin:'http://127.0.0.1:'+port,'X-Room':code,Authorization:'Bearer '+u.auth.key},body:'1. Read a number.\n2. Square a value.'});
  assert.equal((await post(c)).status,400);
  const doc=await (await post(a)).json();assert.equal(doc.items.length,2);
  a.send({type:'settings',id:'sets',base:3,mode:'Exam simulation',minutes:6,hints:false});
  const cfg=await c.read(m=>m.revision===4);
  assert.ok(cfg.end>Date.now());assert.equal(cfg.mode,'Exam simulation');
});
test('independent provider review and reference execution fail closed with test doubles',async()=>{
  const p={concept:'Sum',invariant:'total',variants:levels.map(level=>({level,prompt:level+' add',hint:'Check inputs',reference:'dummy',tests:[{input:'1',output:'1'},{input:'0',output:'0'}]}))};
  const input={source:'practice summing',language:'Python'};
  const ask=async(_,d)=>d.candidate?{ok:true,issues:[]}:p;
  const run=async(l,r,i)=>i;
  assert.deepEqual(await generate(input,ask,run),p);
  await assert.rejects(generate(input,ask,async()=>'bad'),/mismatch/);
  await assert.rejects(generate(input,async(_,d)=>d.candidate?{ok:false,issues:['ambiguous']}:p,run),/ambiguous/);
});
test('syntax correction is a suggestion and intentional bugs are preserved',async()=>{
  const txt='def double(x)\n    return 2*x';
  const a=await extract('file.py',Buffer.from(txt));
  assert.equal(a.items[0].original,txt);assert.equal(a.items[0].suggestion,txt.replace('x)','x):'));
  const b=await extract('debug.py',Buffer.from('# Fix the syntax error\n'+txt));assert.equal(b.items[0].suggestion,'');
  await assert.rejects(extract('a.exe',Buffer.from('abc')),/Unsupported/);
});
test('reject unresolved and partial variants and isolate private test data',()=>{
  const r=new StudyRoom(),p={title:'Map',questions:['A','B','C','D'],reviewed:true};
  for(const broken of [{...p,reviewed:false},{...p,questions:['A','A','B','C']},{...p,questions:['A']}])
    assert.throws(()=>r.change({type:'publish',base:0,id:'1',pack:broken},true));
  assert.equal(r.round,1);assert.equal(r.bank.size,0);
  const v={rule:'',language:'Python',variants:p.questions.map(prompt=>({prompt,reference:'SECRET',tests:[{input:'PRIVATE'}]}))};
  const snap=r.change({type:'publish',base:0,id:'1',pack:p,validated:v},true);
  assert.equal(snap.runner,true);assert.doesNotMatch(JSON.stringify(snap),/SECRET|PRIVATE/);
  const removed=r.change({type:'remove',base:1,id:'2',unit:snap.unit},true);
  assert.equal(removed.unit,'u1');assert.equal(r.bank.size,0);
});
test('targeted review prioritizes requested units and suppresses small summaries',()=>{
  const {groupSignals,chooseNext}=require('../server/practice.cjs');
  const room=new StudyRoom(),users=Array.from({length:4},()=>({ws:true,needs:new Set(['u3'])}));
  room.mode='Targeted review';
  assert.equal(chooseNext(room,users),'u3');assert.equal(groupSignals(users.slice(0,2),'u3'),null);
  assert.deepEqual(groupSignals(users,'u3'),{review:true,count:4});
});
test('private second pass vetoes conceptual changes or intentional repairs',async()=>{
  const {reviewSource}=require('../server/providers.cjs');
  const input={language:'Java',source:'int n = 1'};
  const issue={suggestion:'int n = 1;',reason:'Terminator',intentional:false,uncertain:false};
  for(const ok of [true,false]){
    const result=await reviewSource(input,async(_,d)=>d.candidate?{ok}:issue);
    assert.equal(result.suggestion,ok?issue.suggestion:'');
  }
  assert.equal((await reviewSource(input,async()=>({...issue,intentional:true}))).suggestion,'');
});
test('standalone script inside a question can be restored without rewriting instructions',async()=>{
  const src='3. Complete this function.\ndef square(x)\n    return x*x\nDo not use imports.';
  const v=await extract('test.txt',Buffer.from(src));
  assert.equal(v.items[0].suggestion,src.replace('x)','x):'));
});
