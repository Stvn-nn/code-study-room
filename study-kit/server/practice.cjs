'use strict';
const {units}=require('./catalog.cjs');
const activities=['Implementation','Concept practice','Code tracing','Debugging','Challenge','Mock exam'];
function formatPrompt(prompt,activity){
  const tasks={
    'Concept practice':'Before coding, name the main concept, describe one invariant and give a boundary example. Then solve the exercise.',
    'Code tracing':'Use a short example for this exercise. Write pseudocode and trace each step in a table of inputs, state and output. Predict the result before running it.',
    'Debugging':'Write a candidate solution, then introduce one boundary or initialization defect. Give a minimal failing input and explain and repair the defect.',
    'Challenge':'Solve this exercise and design three edge cases. Explain your time and space costs and justify an alternative approach.',
    'Mock exam':'Solve independently within the room timer. Check your reasoning against one boundary case.'
  };
  return tasks[activity]?prompt+'\n\n'+tasks[activity]:prompt;
}
function groupSignals(users,unit){
  const active=[...users].filter(u=>u.ws);
  const n=active.filter(u=>u.needs?.has(unit)).length;
  return active.length>=4&&n>=3?{review:true,count:n}:null;
}
function chooseNext(room,users){
  const all=[...units.map(u=>u.id),...room.bank.keys()];
  const pool=room.source==='Custom'?all.filter(id=>room.bank.has(id)):room.source==='Curriculum'?units.map(u=>u.id):all;
  const eligible=pool.filter(id=>id!==room.pack.id);
  if(!eligible.length)throw Error('Add another reviewed set or change the question pool.');
  if(room.mode==='Targeted review'){
    const scores=eligible.map(id=>({id,n:[...users].filter(u=>u.ws&&u.needs.has(id)).length}));
    scores.sort((a,b)=>b.n-a.n);
    if(scores[0].n)return scores[0].id;
  }
  if(room.shuffle)return eligible[Math.floor(Math.random()*eligible.length)];
  return pool[(pool.indexOf(room.pack.id)+1)%pool.length];
}
module.exports={activities,formatPrompt,groupSignals,chooseNext};
