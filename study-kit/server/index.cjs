'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {randomBytes}=require('node:crypto');
const {spawn}=require('node:child_process');
const WS=require('faye-websocket');
const {StudyRoom,check}=require('./room.cjs');
const {activities,groupSignals,chooseNext}=require('./practice.cjs');
const {generate,run,reviewSource}=require('./providers.cjs');
const {units,levels,languages,courses}=require('./catalog.cjs');
const token=()=>randomBytes(24).toString('hex');
const client=path.join(__dirname,'../client');
function extract(name,data){
  return new Promise((resolve,reject)=>{
    const cmd=process.env.STUDY_PYTHON||(process.platform==='win32'?'python':'python3');
    const env=Object.fromEntries(['PATH','Path','SystemRoot','TEMP','TMP','HOME','LANG','TESSDATA_PREFIX','USERPROFILE','LOCALAPPDATA'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
    const child=spawn(cmd,['-I',path.join(__dirname,'extract.py'),'file'+path.extname(name).toLowerCase()],{env,stdio:['pipe','pipe','ignore']});
    let dataOut='';
    const stop=setTimeout(()=>child.kill(),55000);
    child.on('error',()=>reject(Error('Check your Python installation or STUDY_PYTHON.')));
    child.stdout.on('data',b=>{dataOut+=b;if(dataOut.length>13500000)child.kill()});
    child.stdin.on('error',()=>{});child.stdin.end(data);
    child.on('close',()=>{
      clearTimeout(stop);
      try{const v=JSON.parse(dataOut);if(v.error)reject(Error(v.error));else resolve(v)}
      catch{reject(Error('Document parsing stopped. Try a smaller file or check dependencies.'))}
    });
  });
}
function start(port=Number(process.env.PORT||4177)){
  const rooms=new Map(),clients=new Set();
  const expected=req=>process.env.STUDY_ORIGIN||'http://'+req.headers.host;
  function same(req){return (!process.env.STUDY_ORIGIN?/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host):true)&&req.headers.origin===expected(req)}
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    const send=(v,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(v))};
    let url;try{url=new URL(req.url,'http://localhost')}catch{return send({},400)}
    if(req.method==='GET'){
      if(url.pathname==='/catalog')return send({units:units.map(({id,title,course,hint,questions})=>({id,title,course,hint,questions})),levels,languages,courses,activities,
        review:Boolean(process.env.STUDY_MODEL&&process.env.ANTHROPIC_API_KEY),ai:Boolean(process.env.STUDY_MODEL&&process.env.ANTHROPIC_API_KEY&&process.env.JUDGE0_URL&&process.env.JUDGE0_IDS)});
      const name={'/':'index.html','/app.js':'app.js','/style.css':'style.css','/theme.css':'theme.css'}[url.pathname];
      if(typeof name!=='string')return send({},404);
      res.writeHead(200,{'Content-Type':({'html':'text/html','js':'text/javascript','css':'text/css'})[name.split('.').pop()]+'; charset=utf-8'});
      return fs.createReadStream(path.join(client,name)).pipe(res);
    }
    let lock;
    try{
      check(req.method==='POST'&&same(req),'Use the room origin.');
      const r=rooms.get(req.headers['x-room']),user=r?.users.get((req.headers.authorization||'').slice(7));
      check(user?.ws&&r&&!user.pending,'Sign in or wait for your current request.');
      const testing=url.pathname==='/check';
      check(testing||user===r.owner,'Only the host can prepare materials.');
      check(testing||['/extract','/generate','/review'].includes(url.pathname),'Unknown action.');
      user.pending=true;lock=user;
      let length=0;const chunks=[];
      for await(const c of req){length+=c.length;check(length<=8*1024**2,'Maximum file size is 8 MiB.');chunks.push(c)}
      const buf=Buffer.concat(chunks);
      if(url.pathname==='/extract'){
        check(++r.files<=50,'File limit reached for this room.');
        return send(await extract(url.searchParams.get('name')||'input.txt',buf));
      }
      const body=JSON.parse(buf.toString('utf8'));
      if(testing){
        const snap=r.study.snapshot(),pack=r.study.pack;
        check(body.round===snap.round&&snap.runner&&languages.includes(body.language),'No matching active runner.');
        check(typeof body.code==='string'&&body.code.length<=12000&&++user.runs<=25,'Check code size or per-room check limit.');
        const v=pack.variants[snap.level];let pass=true;
        for(const t of v.tests){
          if(await run(body.language,body.code,t.input)!==t.output.replace(/\r\n/g,'\n').trimEnd()){pass=false;break}
        }
        check(r.study.round===snap.round,'Round changed. Your old draft is saved locally.');
        if(!pass)user.needs.add(snap.unit);else user.needs.delete(snap.unit);
        broadcast(r);
        return send({round:snap.round,message:pass?'Your output matches the checked examples.':'One case produced a different result.',steps:pass||!snap.hint?[]:[v.hint,pack.invariant,'Check the boundary condition for '+pack.title+'. Trace your intermediate values against the public example before revising your code.']});
      }
      check(body.consent===true&&++r.generated<=8,'Confirm provider sharing or check the room generation limit.');
      if(url.pathname==='/review')return send(await reviewSource(body));
      const gen=r.generation||0;const p=await generate(body);check(gen===(r.generation||0),'Sources cleared, result discarded.');
      const id=token();
      r.checked.set(id,{...p,language:body.language,rule:String(body.restrictions||'').slice(0,900)});
      send({id,concept:p.concept,changeNote:String(p.changeNote||''),correctedSource:String(p.correctedSource||''),questions:p.variants.map(x=>x.prompt),hints:p.variants.map(x=>x.hint)});
    }catch(e){send({error:e instanceof SyntaxError?'Check request format.':e.message},400)}
    finally{if(lock)lock.pending=false}
  });
  const send=(ws,v)=>{if(ws?.readyState===1)ws.send(JSON.stringify(v))};
  function broadcast(r){
    const active=[...r.users.values()].filter(u=>u.ws);
    const snap=r.study.snapshot();
    const roster=active.map(u=>({name:u.name,owner:u===r.owner}));
    for(const u of active)send(u.ws,{type:'state',...snap,roster,
      ...(u===r.owner?{signal:groupSignals(r.users.values(),snap.unit),bank:[...r.study.bank.values()].map(p=>({id:p.id,title:p.title}))}:{})});
  }
  server.on('upgrade',(req,socket,head)=>{
    if(req.url!=='/live'||!same(req)||!WS.isWebSocket(req)||clients.size>=150)return socket.destroy();
    const ws=new WS(req,socket,head,[],{maxLength:75000});
    clients.add(ws);
    let room,user,budget=60,last=Date.now();
    const pulse=setInterval(()=>{
      if(Date.now()-last>35000||!user){ws.close(4001,'Timed out');return}
      send(ws,{type:'ping'});budget=60;
    },12000);
    ws.on('message',event=>{
      try{
        check(--budget>=0,'Please slow down.');
        const m=JSON.parse(event.data);
        last=Date.now();
        if(m.type==='pong')return;
        if(!user){
          let r,u,key;
          if(m.type==='create'){
            check(rooms.size<100,'Room limit reached.');
            let code;do{code=randomBytes(4).toString('hex').toUpperCase()}while(rooms.has(code));
            r={code,study:new StudyRoom(),users:new Map(),checked:new Map(),files:0,generated:0,expiry:Date.now()+4*3600000};
          }else{
            r=rooms.get(m.code);
            check(r,'Room missing or expired.');
          }
          if(m.type==='resume'){
            key=m.key;u=r.users.get(key);check(u,'Session expired. Rejoin the room.');
            if(u.ws)u.ws.close(4002,'Replaced');
          }else{
            check(['join','create'].includes(m.type)&&r.users.size<40,'Invalid action or room full.');
            check(typeof m.name==='string'&&m.name.trim().length>0&&m.name.length<=40,'Enter a display name.');
            key=token();u={name:m.name.trim(),runs:0,needs:new Set()};
            r.users.set(key,u);
            if(m.type==='create'){r.owner=u;rooms.set(r.code,r)}
          }
          room=r;user=u;u.ws=ws;
          send(ws,{type:'welcome',code:r.code,key,owner:u===r.owner});broadcast(r);return;
        }
        check(user.ws===ws,'Inactive connection.');
        if(m.type==='support'){
          check(m.round===room.study.round,'This question has changed.');
          const id=room.study.pack.id;
          if(m.need)user.needs.add(id);else user.needs.delete(id);
          send(ws,{type:'support',need:!!m.need,round:m.round});broadcast(room);return;
        }
        if(m.type==='erase'){
          check(user===room.owner,'Host only.');
          room.generation=(room.generation||0)+1;room.checked.clear();send(ws,{type:'erased'});return;
        }
        check(user===room.owner,'Only the host can change the session.');
        const {validated,...command}=m;
        if(command.type==='next')command.unit=chooseNext(room.study,room.users.values());
        if(command.checkedId){
          const item=room.checked.get(command.checkedId);
          check(item,'Regenerate or use manual review.');command.validated=item;
        }
        room.study.change(command,user===room.owner);
        broadcast(room);
      }catch(e){send(ws,{type:'error',message:e instanceof SyntaxError?'Invalid message.':e.message});if(room&&user?.ws===ws)broadcast(room)}
    });
    ws.on('close',()=>{
      clients.delete(ws);clearInterval(pulse);
      if(user?.ws===ws){user.ws=null;broadcast(room)}
    });
  });
  const reap=setInterval(()=>{for(const [key,r] of rooms)if(r.expiry<Date.now()){
    rooms.delete(key);for(const u of r.users.values())u.ws?.close(4003,'Expired')
  }},30000);reap.unref();
  server.on('close',()=>clearInterval(reap));
  return server.listen(port,'127.0.0.1');
}
if(require.main===module){const s=start();s.on('listening',()=>console.log('Open http://127.0.0.1:'+s.address().port))}
module.exports={start,extract};
