'use strict';
const {activities,formatPrompt}=require('./practice.cjs');
const {randomUUID}=require('node:crypto');
const {levels,units}=require('./catalog.cjs');
const check=(v,m)=>{if(!v)throw Error(m)};
const text=(s,max=5000)=>typeof s==='string'&&s.trim()&&s.length<=max;
function standard(unit){
  const u=units.find(x=>x.id===unit);
  check(u,'Unknown unit.');
  return {id:u.id,title:u.title,kind:'Curriculum',questions:u.questions,hints:levels.map(()=>u.hint),rule:''};
}
function validatePack(p){
  check(text(p?.title,250)&&Array.isArray(p.questions)&&p.questions.length===4&&p.questions.every(q=>text(q)),'Enter four complete level prompts.');
  check(new Set(p.questions.map(q=>q.trim().toLowerCase())).size===4,'Use a different question for each level.');
  check(p.reviewed===true,'Review the pack before sharing.');
  return {id:randomUUID(),title:p.title,kind:'Host reviewed',questions:p.questions.map(q=>q.trim()),rule:String(p.rule||'').slice(0,900),
    hints:levels.map((_,i)=>String(p.hints?.[i]||'').slice(0,500))};
}
class StudyRoom{
  constructor(){
    this.revision=0;this.level=0;this.pack=standard('u1');this.bank=new Map();this.round=1;
    this.mode='Practice';this.hints=true;this.end=0;this.seen=new Set();this.source='Mixed';this.activity='Implementation';this.shuffle=false;this.position=1;this.count=10;
  }
  snapshot(){
    const p=this.pack,i=this.level;
    return {revision:this.revision,round:this.round,level:i,difficulty:levels[i],unit:p.id,title:p.title,
      prompt:formatPrompt(p.questions[i],this.activity),activity:this.activity,position:this.position,count:this.count,source:this.source,shuffle:this.shuffle,rule:p.rule,kind:p.kind,mode:this.mode,end:this.end,
      hint:this.hints&&this.mode!=='Exam simulation'?p.hints[i]:'',language:p.language||'',runner:Boolean(p.variants)};
  }
  change(msg,owner){
    check(owner,'Only the host can change the session.');
    check(text(msg.id,100),'Missing action ID.');
    if(this.seen.has(msg.id))return this.snapshot();
    check(msg.base===this.revision,'The room changed. Review the latest question and try again.');
    const prev=this.pack;
    let next=prev,l=this.level;
    switch(msg.type){
      case 'difficulty':
        check(Number.isInteger(msg.level)&&levels[msg.level]&&msg.level!==l,'Choose another level.');
        l=msg.level;break;
      case 'next':
        check(this.position<this.count,'Session complete. Apply settings to start another set.');
        next=this.bank.get(msg.unit)||standard(msg.unit);this.position++;break;
      case 'select':
        next=this.bank.get(msg.unit)||standard(msg.unit);break;
      case 'publish':
        check(this.bank.size<60,'Remove an old custom pack first.');
        next=validatePack(msg.pack);
        if(msg.validated){
          const v=msg.validated;
          check(next.questions.every((q,i)=>q===v.variants[i].prompt.trim())&&next.rule===v.rule,'The validated questions were edited. Regenerate or use manual review.');
          next.invariant=v.invariant;next.variants=v.variants;next.language=v.language;next.kind='Sandbox checked';
        }
        this.bank.set(next.id,next);break;
      case 'remove':
        check(this.bank.has(msg.unit),'Unknown question set.');
        this.bank.delete(msg.unit);
        if(msg.unit===prev.id)next=standard('u1');break;
      case 'settings':
        check(['Practice','Exam simulation','Targeted review'].includes(msg.mode)&&Number.isInteger(msg.minutes)&&msg.minutes>=0&&msg.minutes<=240,'Invalid settings.');
        check(activities.includes(msg.activity||'Implementation')&&['Mixed','Curriculum','Custom'].includes(msg.source||'Mixed')&&Number.isInteger(msg.count??10)&&(msg.count??10)>=1&&(msg.count??10)<=100,'Check question count or format.');
        if(this.activity!==(msg.activity||'Implementation'))this.round++;
        this.position=1;this.count=msg.count??10;this.source=msg.source||'Mixed';this.activity=msg.activity||'Implementation';this.shuffle=!!msg.shuffle;
        this.mode=msg.mode;this.hints=Boolean(msg.hints);this.end=msg.minutes?Date.now()+msg.minutes*60000:0;break;
      default:throw Error('Unknown room change.');
    }
    if(prev!==next||l!==this.level)this.round++;
    this.pack=next;this.level=l;this.revision++;
    this.seen.add(msg.id);
    if(this.seen.size>512)this.seen.delete(this.seen.values().next().value);
    return this.snapshot();
  }
}
module.exports={StudyRoom,standard,validatePack,check};
