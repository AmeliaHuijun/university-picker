// Merge research/<id>.json into site/data/details.js
const fs=require('fs'),path=require('path');
const dir=path.join(__dirname); const out={}; const problems=[];
global.window={}; require(path.join(__dirname,'..','data','schools.js'));
const ids=new Set(window.SCHOOLS.map(s=>s.id));
for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.json')).sort()){
  const id=f.replace(/\.json$/,''); let o;
  try{o=JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'));}catch(e){problems.push(f+': bad JSON '+e.message);continue;}
  if(!ids.has(id)){problems.push(f+': unknown id');continue;}
  for(const k of ['pros','cons','location','campus','living','cost','academics','outcomes','money']) if(!(k in o)) problems.push(id+': missing '+k);
  const mk=Object.keys((o.academics||{}).majors||{}); for(const m of ['cs','stats_ds','cogsci','psych','comm','econ']) if(!mk.includes(m)) problems.push(id+': missing major '+m);
  out[id]=o;
}
fs.writeFileSync(path.join(__dirname,'..','data','details.js'),
 '// Generated from research/*.json – sourced decision details per school.\nwindow.DETAILS = '+JSON.stringify(out)+';\n');
console.log('merged',Object.keys(out).length,'schools:',Object.keys(out).join(', '));
if(problems.length) console.log('PROBLEMS:\n'+problems.join('\n'));
