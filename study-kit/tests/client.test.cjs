'use strict';
// This exercises the real client handlers against the server using a small DOM stand-in.
// It is not a substitute for a rendered browser or accessibility test.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {once}=require('node:events');
const {start}=require('../server/index.cjs');
const fs=require('node:fs'),path=require('node:path');
const client=path.join(__dirname,'../client');
class Element{
  constructor(){this.children=[];this.value='';this.hidden=false;this.open=false}
  addEventListener(event,fn){this['on'+event]=fn}
  setAttribute(k,v){this[k]=v}
  append(e){this.children.push(e)}
  replaceChildren(...elems){this.children=elems;this.value=elems[0]?.value||''}
  get selectedIndex(){return this.children.findIndex(x=>x.value===this.value)}
  set selectedIndex(i){this.value=this.children[i].value}
  showModal(){this.open=true}
  close(){this.open=false}
}
async function waitFor(fn){
  for(let i=0;i<200;i++){if(fn())return;await new Promise(r=>setTimeout(r,10))}
  assert.fail('Timed out waiting for '+fn);
}
async function tab(origin,connections){
  const ids=new Map([...fs.readFileSync(path.join(client,'index.html'),'utf8').matchAll(/id="([^"]+)"/g)].map(x=>[x[1],new Element()]));
  const byId=id=>ids.get(id)||ids.get('edits').children.map(l=>l.children[0]).find(e=>e.id===id);
  byId('files').files=[];
  const mem=new Map();
  const ctx={
    document:{getElementById:byId,createElement:()=>new Element(),body:{classList:{add(){},remove(){}}}},
    Option:class{constructor(label,value=label){this.label=label;this.value=value}},
    location:new URL(origin),
    WebSocket:class extends WebSocket{constructor(url){super(url,{headers:{Origin:origin}});connections.push(this)}},
    sessionStorage:{getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v),removeItem:k=>mem.delete(k)},
    setInterval:()=>{},setTimeout:()=>{},fetch:(url,params)=>fetch(origin+url,{...params,headers:{Origin:origin,...params?.headers}})
  };
  const run=Object.getPrototypeOf(async()=>{}).constructor;
  await new run(...Object.keys(ctx),fs.readFileSync(path.join(client,'app.js'),'utf8'))(...Object.values(ctx));
  return byId;
}
test('two client controllers retain private language drafts across a host difficulty swap and custom publish',async t=>{
  const s=start(0);await once(s,'listening');const connections=[];
  t.after(()=>{for(const ws of connections)ws.close();s.close()});
  const origin='http://127.0.0.1:'+s.address().port;
  const a=await tab(origin,connections),b=await tab(origin,connections);
  a('name').value='Host';a('create').onclick();
  await waitFor(()=>a('roomCode').textContent);
  b('joinCode').value=a('roomCode').textContent.split(' ')[1];b('name').value='Student';b('join').onclick();
  await waitFor(()=>b('counter').textContent==='2 active');
  b('language').value='Java';b('language').onchange();b('code').value='saved by student';b('code').oninput();
  const initial=b('question').textContent;
  a('levels').children[2].onclick();
  await waitFor(()=>b('question').textContent!==initial);
  assert.equal(b('code').value,'');assert.equal(b('language').value,'Java');
  b('restore').onclick();assert.equal(b('code').value,'saved by student');
  assert.equal(a('code').value,'');
  a('upload').onclick();a('paste').value='1. Use a loop to add even integers below n.';await a('read').onclick();
  assert.equal(a('concept').value,'u4');
  a('confirmed').checked=true;a('publish').onclick();
  await waitFor(()=>b('question').textContent.includes('below n'));
  assert.equal(b('question').textContent,a('question').textContent);
  a('levels').children[3].onclick();
  await waitFor(()=>b('question').textContent.includes('increasing'));
  assert.equal(a('question').textContent,b('question').textContent);
});
