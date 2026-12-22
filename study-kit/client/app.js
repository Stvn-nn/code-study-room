const $=id=>document.getElementById(id);
const say=(id,value)=>{$(id).textContent=value||''};
const on=(id,fn)=>$(id).addEventListener('click',fn);
const options=(id,list)=>{const prev=$(id).value;$(id).replaceChildren(...list.map(x=>Array.isArray(x)?new Option(x[1],x[0]):new Option(x,x)));if(list.some(x=>(Array.isArray(x)?x[0]:x)===prev))$(id).value=prev};
const {units,levels,languages,courses,activities,ai,review}=await (await fetch('/catalog')).json();
const sessionKey='csr-demo',draftKey='csr-drafts';
let auth=JSON.parse(sessionStorage.getItem(sessionKey)||'null'),state=null,socket,tries=0,online=false;
const drafts=JSON.parse(sessionStorage.getItem(draftKey)||'{}');
let active='',pending=false,steps=[],need=false;
const fail=e=>say($('materials').open?'validation':'alert',e.message||String(e));
const key=()=>[auth.code,state.round,$('language').value].join('.');
function save(){
  if(!active)return;
  drafts[active]={text:$('code').value,label:state.title+' · '+state.difficulty+' · '+active.split('.').slice(1).join(' · ')};
  try{sessionStorage.setItem(draftKey,JSON.stringify(drafts))}catch{say('saved','Storage full. Copy your draft before closing this tab.')}
}
function load(){
  active=key();$('code').value=drafts[active]?.text||'';
  options('history',Object.entries(drafts).filter(([k,v])=>k.startsWith(auth.code+'.')&&k!==active&&v.text).reverse().map(([k,v])=>[k,v.label]));
  $('restore').disabled=!$('history').value;
  say('result','');steps=[];$('step').hidden=true;
}
$('code').oninput=save;
$('language').onchange=()=>{save();load()};
on('restore',()=>{const old=drafts[$('history').value];if(old&&(!$('code').value||confirm('Replace this draft with the selected draft?'))){$('code').value=old.text;save()}});
function command(type,data={}){
  if(!online||pending||!auth?.owner||!state||socket.readyState!==1)throw Error('Wait for the host connection to finish syncing.');
  pending=true;
  socket.send(JSON.stringify({type,id:crypto.randomUUID(),base:state.revision,...data}));
}
function display(s){
  if(state&&s.revision<state.revision)return;
  const change=state?.round!==s.round;
  if(change)save();
  const newer=state?.revision!==s.revision;
  state=s;
  if(newer)pending=false;
  $('host').hidden=!auth.owner;
  $('lobby').hidden=true;$('session').hidden=false;
  say('roomCode','Room '+auth.code);
  say('counter',s.roster.length+' active');
  $('people').replaceChildren(...s.roster.map(u=>{const li=document.createElement('li');li.textContent=u.name+(u.owner?' · Host':'');return li}));
  if(auth.owner){
    say('summary',s.signal?s.signal.count+' participants would benefit from reviewing this concept.':'');
    $('next').disabled=s.position>=s.count;
    options('sets',s.bank.map(p=>[p.id,p.title]));
    $('showSet').disabled=$('removeSet').disabled=!s.bank.length;
    if(newer){$('mode').value=s.mode;$('activity').value=s.activity;$('count').value=s.count;$('source').value=s.source;$('shuffle').checked=s.shuffle;$('showHints').checked=s.hints}
  }
  if(!newer)return;
  [...$('levels').children].forEach((b,i)=>{b.disabled=!auth.owner||s.level===i;b.setAttribute('aria-pressed',String(s.level===i))});
  say('meta',[s.mode,s.activity,s.position+' of '+s.count,s.kind].join('   /   '));
  say('title',s.title);say('question',s.prompt);say('rule',s.rule);
  $('help').hidden=!s.hint;say('hint',s.hint);
  if(change){
    $('help').open=false;
    need=false;say('support','Review this concept again');
    $('check').hidden=!s.runner;load();
    say('saved','New question · Earlier drafts remain in this tab.');
  }
}
function connect(first){
  const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/live');socket=ws;
  say('connection','Connecting…');
  ws.onopen=()=>ws.send(JSON.stringify(first||{type:'resume',...auth}));
  ws.onmessage=event=>{
    if(ws!==socket)return;
    const m=JSON.parse(event.data);
    if(m.type==='ping')return ws.send('{"type":"pong"}');
    if(m.type==='error'){
      pending=false;fail(Error(m.message));if(!online){sessionStorage.removeItem(sessionKey);auth=null;state=null;active='';ws.close();$('lobby').hidden=false;$('session').hidden=true}return;
    }
    if(m.type==='support'&&m.round===state?.round){need=m.need;say('support',need?'Remove review request':'Review this concept again')}
    if(m.type==='welcome'){
      auth={code:m.code,key:m.key,owner:m.owner};sessionStorage.setItem(sessionKey,JSON.stringify(auth));
      online=true;tries=0;pending=false;document.body.classList.remove('offline');say('connection',m.owner?'Live · Host':'Live · Participant');say('alert','');
    }
    if(m.type==='state')display(m);
  };
  ws.onclose=e=>{
    if(ws!==socket)return;online=false;pending=false;document.body.classList.add('offline');
    say('counter','Roster offline');
    if([4002,4003].includes(e.code)){sessionStorage.removeItem(sessionKey);auth=null;location.reload();return}
    say('connection',auth?'Reconnecting…':'Disconnected');
    if(auth)setTimeout(()=>{if(auth&&socket===ws)connect()},Math.min(10000,500*2**tries++)+Math.random()*300);
  };
}
for(const a of ['create','join'])on(a,()=>{
  if(socket&&socket.readyState<2)return;
  connect({type:a,name:$('name').value,code:$('joinCode').value.trim().toUpperCase()});
});
$('joinCode').value=new URLSearchParams(location.search).get('room')||'';
on('leave',()=>{save();sessionStorage.removeItem(sessionKey);location.href='/'});
on('copy',async()=>{try{await navigator.clipboard.writeText(location.origin+'/?room='+auth.code);say('connection','Invite copied')}catch{say('alert','Share this room code: '+auth.code)}});
options('activity',activities);options('course',courses);options('language',languages);options('sourceLevel',levels);
options('concept',units.map(u=>[u.id,u.title]));
function course(){options('unit',units.filter(u=>u.course===$('course').value).map(u=>[u.id,u.title]))}
course();$('course').onchange=course;
function send(...args){try{command(...args)}catch(e){fail(e)}}
levels.forEach((v,i)=>{
  const b=document.createElement('button');b.textContent=v;b.onclick=()=>send('difficulty',{level:i});$('levels').append(b);
  const label=document.createElement('label');label.textContent=v;
  const input=document.createElement('textarea');input.id='q'+i;input.rows=4;input.maxLength=5000;
  label.append(input);$('edits').append(label);
});
on('support',()=>{if(online&&socket.readyState===1)socket.send(JSON.stringify({type:'support',need:!need,round:state.round}))});
on('next',()=>send('next'));
on('choose',()=>send('select',{unit:$('unit').value}));
on('showSet',()=>send('select',{unit:$('sets').value}));
on('removeSet',()=>send('remove',{unit:$('sets').value}));
on('random',()=>{const list=units.filter(u=>u.course===$('course').value&&u.id!==state.unit);const u=list[Math.floor(Math.random()*list.length)];$('unit').value=u.id;send('select',{unit:u.id})});
on('settings',()=>send('settings',{mode:$('mode').value,activity:$('activity').value,source:$('source').value,count:Number($('count').value),shuffle:$('shuffle').checked,minutes:Number($('minutes').value),hints:$('showHints').checked}));
setInterval(()=>{const s=state?.end?Math.max(0,Math.ceil((state.end-Date.now())/1000)):0;say('clock',state?.end?(s?Math.floor(s/60)+'m '+s%60+'s':'Time is up'):'')},500);
async function post(url,body){
  const r=await fetch(url,{method:'POST',headers:{'X-Room':auth.code,Authorization:'Bearer '+auth.key},body:body instanceof Blob?body:JSON.stringify(body)});
  const d=await r.json();if(!r.ok)throw Error(d.error);return d;
}
on('step',()=>{if(!steps.length)return;say('result',steps.shift());$('step').hidden=!steps.length;say('step',steps.length===2?'Explain concept':'Targeted repair')});
on('check',async()=>{
  const round=state.round,code=$('code').value,language=$('language').value;
  if(!confirm('Send this draft to the configured sandbox for checking?'))return;
  $('check').disabled=true;say('result','Checking…');
  try{const r=await post('/check',{round,code,language:$('language').value});if(state.round===round&&language===$('language').value){say('result',code===$('code').value?r.message:'Your draft has changed since this check.');steps=code===$('code').value?r.steps:[];$('step').hidden=!steps.length;say('step','Show hint')}}
  catch(e){if(state.round===round)say('result',e.message)}
  finally{$('check').disabled=false}
});
let sources=[],selected,verified=null,epoch=0;
on('upload',()=>$('materials').showModal());
on('close',()=>$('materials').close());
$('generate').disabled=!ai;$('audit').disabled=!review;
say('provider',ai?'Optional generation sends your selected text and first preview to the configured AI provider, then generated programs to the sandbox.':'Local study is available. AI generation needs an API key, model and hosted runner.');
function invalidate(){verified=null;$('confirmed').checked=false;say('validation','')}
function fill(){
  invalidate();const u=units.find(u=>u.id===$('concept').value);
  $('packTitle').value=u.title+' · custom';
  levels.forEach((_,i)=>{
    $('q'+i).value=$('kind').value!=='Recreate'&&i===$('sourceLevel').selectedIndex?$('working').value:$('kind').value==='Preserve'?'':u.questions[i];
  });
  say('validation','Review each prompt. Local alternatives come from the selected curriculum unit.');
}
function show(){
  selected=sources[Number($('items').value)];
  $('review').hidden=!selected;if(!selected)return;
  say('original',selected.original);
  $('images').replaceChildren();
  for(const [i,p] of selected.pages.entries())if(p.image){
    const img=document.createElement('img');img.src='data:image/jpeg;base64,'+p.image;img.alt='Source page '+(selected.start+i);$('images').append(img)
  }
  $('working').value=selected.original;
  say('warnings',selected.flags.join(' ')||'Verify the extraction and choose the closest concept.');
  say('proposal',selected.suggestion);$('accept').hidden=!selected.suggestion;
  $('constraints').value=selected.restrictions.join('\n');
  $('sourceLevel').selectedIndex=state.level;
  const words=selected.original.toLowerCase();
  const match=[['inherit|super\\(|subclass|derived class',13],['class |object|instance',12],['except|raise |throw |try:',11],['loop|while |for ',4],['recurs',14],['array|list',7],['function|def ',5],['string',6],['graph',22],['tree',20],['sort',25]].find(([rule])=>new RegExp(rule).test(words));
  $('concept').value=match?'u'+match[1]:$('unit').value;fill();
}
function list(){
  options('items',sources.map((s,i)=>[String(i),s.name+' · '+s.start+'–'+s.end+' · '+(s.original?(s.flags.length?'Needs review':'Extracted'):'Unavailable')+' · '+s.original.slice(0,35)]));
  show();
}
on('read',async()=>{
  const files=Array.from($('files').files);
  if($('paste').value.trim())files.push(new File([$('paste').value],'Notes.txt'));
  if(!files.length||files.length>8)return say('progress','Choose 1–8 files or paste text.');
  const id=++epoch;$('read').disabled=true;const errors=[];
  try{
    for(const f of files){
      if(id!==epoch)return;
      say('progress','Reading '+f.name+'…');
      try{
        if(f.size>8388608)throw Error('Limit is 8 MiB.');
        const x=await post('/extract?name='+encodeURIComponent(f.name),f);
        if(id!==epoch)return;
        for(const item of x.items)sources.push({...item,name:f.name,pages:x.pages.slice(item.start-1,item.end)});
      }catch(e){errors.push(f.name+' — '+e.message)}
    }
    if(id===epoch){list();say('progress',sources.length+' candidates. '+sources.filter(s=>s.flags.length).length+' flagged. '+errors.join(' '))}
  }finally{$('read').disabled=false}
});
$('items').onchange=show;
on('exclude',()=>{sources.splice(Number($('items').value),1);list();say('progress',sources.length+' candidates remaining.')});
on('clear',()=>{
  epoch++;sources=[];selected=null;invalidate();$('files').value='';$('paste').value='';
  for(const id of ['working','constraints','packTitle','q0','q1','q2','q3'])$(id).value='';
  $('images').replaceChildren();say('original','');say('proposal','');list();
  if(online&&socket.readyState===1)socket.send('{"type":"erase"}');
  say('progress','Cleared private material. Delete published sets separately.');
});
on('accept',()=>{$('working').value=selected.suggestion;fill()});
on('reset',()=>{$('working').value=selected.original;fill()});
on('fill',fill);
for(const id of ['working','sourceLevel','kind','concept'])$(id).onchange=fill;
for(const id of ['working','constraints','packTitle','q0','q1','q2','q3'])$(id).oninput=invalidate;
on('audit',async()=>{
  if(!confirm('Send this source and its first page preview to the configured AI service for a private review? Usage may incur charges.'))return;
  const current=selected,source=$('working').value;
  $('audit').disabled=true;say('validation','Checking transcription, syntax and intent…');
  try{
    const r=await post('/review',{source,image:selected.pages[0]?.image,consent:true,language:$('language').value});
    if(current!==selected||source!==$('working').value)return;
    selected.suggestion=r.suggestion;say('proposal',r.suggestion);$('accept').hidden=!r.suggestion;
    say('warnings',r.reason);say('validation','Compare with the original before accepting.');
  }catch(e){fail(e)}finally{$('audit').disabled=!review}
});
on('generate',async()=>{
  if($('kind').value==='Preserve')return say('validation','Choose Recreate for generated variants. Preserve uses your reviewed original questions.');
  if(!confirm('Generate four new variants, replacing all four draft prompts? Send the selected text, restrictions and first page preview to the AI provider and generated reference programs to the hosted runner? Usage may incur charges.'))return;
  const current=selected,source=$('working').value,restrictions=$('constraints').value;
  $('generate').disabled=true;invalidate();say('validation','Generating, independently reviewing and checking each level…');
  try{
    const v=await post('/generate',{source,language:$('language').value,restrictions,exercise:$('kind').value,image:selected.pages[0]?.image,consent:true});
    if(current!==selected||source!==$('working').value||restrictions!==$('constraints').value)return;
    verified=v;$('packTitle').value=v.concept;levels.forEach((_,i)=>$('q'+i).value=v.questions[i]);
    if(v.correctedSource&&v.correctedSource!==source){selected.suggestion=v.correctedSource;say('proposal',v.correctedSource);$('accept').hidden=false}
    say('validation','Four generated variants checked in the sandbox. '+v.changeNote+' Review them before sharing.');
  }catch(e){fail(e)}finally{$('generate').disabled=!ai}
});
on('publish',()=>{
  try{
    const questions=levels.map((_,i)=>$('q'+i).value.trim());
    if(!$('confirmed').checked||questions.some(x=>!x||x.length>5000)||new Set(questions.map(q=>q.toLowerCase())).size!==4)throw Error('Review four distinct nonempty prompts, each up to 5,000 characters.');
    if(!$('packTitle').value.trim()||$('constraints').value.length>900)throw Error('Add a title and keep restrictions under 900 characters.');
    command('publish',{pack:{questions,title:$('packTitle').value,rule:$('constraints').value,hints:verified?.hints||[],reviewed:true},checkedId:verified?.id});
    $('confirmed').checked=false;$('materials').close();
  }catch(e){fail(e)}
});
if(auth)connect();
