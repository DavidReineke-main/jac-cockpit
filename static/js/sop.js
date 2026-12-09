/* JAC Cockpit: Ranks and courses (SOP Section 09, 9-7) and the checks against the sheets. */
'use strict';
/* ---------- ranks, SOP Section 09, 9-7 Joint Aviation Command Ranks ---------- */
const add=(base,...c)=>[...base,...c];
const R18C={SuT:[],'A/SAcr':['Phase 1']};R18C.SAcr=['Phase 1','DTT','JAC Signals','Basic Medical','Land Navigation','SERE A','Air Navigation','Advanced Medical','Cargo Handling','SERE B','Aerial Gunnery','Doctors Course'];R18C.FSAcr=add(R18C.SAcr,'DIT');R18C.MAcr=R18C.FSAcr;
// No. 18 pilots as in the course tracker (No. 18 tab), not SOP 9-7: AS2 is the first pilot rank, Off Cdt needs the first block of courses
const R18P={AS2:['Phase 1']};R18P['Off Cdt']=add(R18P.AS2,'DTT','Land Navigation','Air Navigation','JAC Signals','SERE A');R18P['Plt Off']=add(R18P['Off Cdt'],'Basic Medical','SERE B','Aerial Gunnery','Wings','Initial CC');R18P['Fg Off']=add(R18P['Plt Off'],'DIT','Advanced CC');R18P['Flt Lt']=R18P['Fg Off'];
const R662={'Air Tpr':['Phase 1']};R662.Cpl=['Phase 1','JAC Signals','Land Navigation','Air Navigation','Basic Medical','Wings','Initial AC'];R662.Sgt=add(R662.Cpl,'DIT','Aircraft Denial','SERE B','Advanced AC');R662.SSgt=R662.Sgt;R662['2Lt']=R662.Sgt;R662.Lt=R662.Sgt;
const RAL={SuT:[],AS2:['Phase 1','Basic Medical','UGL','Land Navigation','JAC Signals','Driving']};RAL.AS1=add(RAL.AS2,'Helicopter Handling','ECAS','Air Navigation','UAV');RAL.LCpl=add(RAL.AS1,'SERE A','JTAC','Forward Air Controller');RAL.Cpl=add(RAL.LCpl,'SAA','DIT');RAL.Sgt=RAL.Cpl;
/* direct: chain of command promotes once courses are done (below NCO, no post)
   position: the rank is a post, only via advertised vacancy and promotion board
   nco: NCO rank without a post, recommendation by the chain of command */
const LADDERS={
  crew18:{label:'No. 18 aircrew',ranks:['SuT','A/SAcr','SAcr','FSAcr','MAcr'],req:R18C,step:{'A/SAcr':'direct',SAcr:'direct',FSAcr:'position',MAcr:'position'},post:{FSAcr:'Flight 2IC',MAcr:'Squadron 2IC'}},
  pilot18:{label:'No. 18 pilots',ranks:['AS2','Off Cdt','Plt Off','Fg Off','Flt Lt'],req:R18P,step:{'Off Cdt':'direct','Plt Off':'direct','Fg Off':'position','Flt Lt':'position'},post:{'Fg Off':'Flight IC','Flt Lt':'Squadron OC'}},
  sq662:{label:'No. 662',ranks:['Air Tpr','Cpl','Sgt','SSgt','2Lt','Lt'],req:R662,step:{Cpl:'nco',Sgt:'position',SSgt:'position','2Lt':'position',Lt:'position'},post:{Sgt:'Flight IC',SSgt:'Squadron 2IC','2Lt':'Squadron IC',Lt:'Squadron IC'}},
  alic:{label:'ALIC',ranks:['SuT','AS2','AS1','LCpl','Cpl','Sgt'],req:RAL,step:{AS2:'direct',AS1:'direct',LCpl:'nco',Cpl:'position',Sgt:'position'},post:{Cpl:'Squadron 2IC',Sgt:'Squadron IC'}}
};
const FLIGHT_POSTS=['Flight IC','Flight 2IC'];
const baseSq=p=>p.sq.replace(/ (Crew |Pilots )?Reserve$/,'');
const flName=fl=>fl?fl.replace(/\s*\(\w+\)/,''):'';
const pname=p=>`${p.rank?p.rank+'. ':''}${p.name}`;
function unitOf(p){if(p.sq==='JAC HQ')return'HQ';if(p.sq==='No. 18'){const m=(p.fl||'').match(/^([ABC]) Flight/);return m?'18'+m[1]:null}
  if(p.sq==='No. 662')return'662';if(p.sq==='ALIC')return'ALIC';return null}
function holders(sq,post,fl){
  const act=PEOPLE.filter(p=>p.sq===sq),inFl=p=>!FLIGHT_POSTS.includes(post)||p.fl===fl;
  const by={'No. 18':{'Flight IC':p=>['Fg Off','Flt Lt'].includes(p.rank),'Flight 2IC':p=>p.rank==='FSAcr','Squadron 2IC':p=>p.rank==='MAcr','Squadron OC':p=>p.pos==='In Command'},
    'No. 662':{'Flight IC':p=>p.rank==='Sgt','Squadron 2IC':p=>p.rank==='SSgt','Squadron IC':p=>['2Lt','Lt'].includes(p.rank)},
    'ALIC':{'Squadron 2IC':p=>p.rank==='Cpl','Squadron IC':p=>p.rank==='Sgt'||p.pos==='In Command'}}[sq]?.[post];
  return by?act.filter(p=>inFl(p)&&by(p)):[];
}
function vacancies(){const out=[],fls=sq=>[...new Set(PEOPLE.filter(p=>p.sq===sq&&p.fl).map(p=>p.fl))];
  [['No. 18',['Squadron OC','Squadron 2IC'],['Flight IC','Flight 2IC']],['No. 662',['Squadron IC','Squadron 2IC'],['Flight IC']],['ALIC',['Squadron IC','Squadron 2IC'],[]]].forEach(([sq,sp,fp])=>{
    sp.forEach(po=>{if(!holders(sq,po).length)out.push({sq,post:po,fl:null})});fp.forEach(po=>fls(sq).forEach(fl=>{if(!holders(sq,po,fl).length)out.push({sq,post:po,fl})}))});return out}
function ladderOf(p){const b=baseSq(p);if(p.rank==='Sqn Ldr')return null;
  if(b==='No. 18')return LADDERS.crew18.ranks.includes(p.rank)?'crew18':'pilot18';if(b==='No. 662')return'sq662';if(b==='ALIC')return'alic';return null}
function progress(p){const k=ladderOf(p);if(!k)return{k:null};const L=LADDERS[k],i=L.ranks.indexOf(p.rank);if(i<0)return{k,unknown:true};
  const miss=c=>(L.req[c]||[]).filter(x=>!p.done.has(x)),next=L.ranks[i+1]||null,target=p.rank==='A/SAcr'?'SAcr':null;
  const curMiss=target?[]:miss(p.rank),nextReq=next?L.req[next]:[],nextMiss=next?miss(next):[];
  const step=next?L.step[next]:null,post=next?L.post[next]||null:null,ready=!!next&&nextMiss.length===0;let opening=null;
  if(step==='position'){const sq=baseSq(p),flp=FLIGHT_POSTS.includes(post);opening=p.sq===sq&&!holders(sq,post,flp?p.fl:null).length?{post}:null}
  return{k,next,step,post,curMiss,acting:target?miss(target):null,nextReq,nextMiss,ready,opening,promotable:ready&&step==='direct'&&!/Reserve/.test(p.sq),
    pct:next?Math.round((nextReq.length-nextMiss.length)/nextReq.length*100):100}}

/* ---------- checks against the sheets ---------- */
const uaSec=(u,date)=>u.startsWith('18')?u:`${u}-${WD(date)}`;
function uaStatus(u,date){const s=D.ua?.sections[uaSec(u,date)];if(!s)return'none';const c=s.cols[date];if(c===undefined)return'nocol';if(c===0)return'missing';return c<s.members?'partial':'done'}
const normRank=r=>(r||'').toLowerCase().replace(/[^a-z0-9\/]/g,'');
function rosterDiff(){if(!D.roster||!PEOPLE.length)return[];
  const act=PEOPLE.map(p=>({p,u:unitOf(p)})).filter(x=>x.u),inAct=(u,n)=>act.some(a=>a.u===u&&a.p.name===n),out=[];
  act.forEach(({p,u})=>{const r=D.roster.find(r=>r.unit===u&&r.name===p.name);
    if(!r){const o=D.roster.find(r=>r.name===p.name&&!inAct(r.unit,r.name));out.push(o?{kind:'move',name:p.name,rank:p.rank,from:o.unit,to:u}:{kind:'add',name:p.name,rank:p.rank,to:u});return}
    if(normRank(r.rank)!==normRank(p.rank))out.push({kind:'rank',name:p.name,unit:u,from:r.rank,to:p.rank})});
  D.roster.forEach(r=>{if(!inAct(r.unit,r.name)&&!out.some(o=>o.kind==='move'&&o.name===r.name))out.push({kind:'remove',name:r.name,rank:r.rank,unit:r.unit})});return out}
/* Reinsert and casualty reports: the loadmasters file them, the Flight IC or 2IC makes sure (setting per flight) */
const casOwner=u=>entry('setting','duty|'+u)?.casualty||entry('setting','cas|'+u)||'Flight 2IC';
function reinsertStatus(u,date){if(!D.reinsert)return null;if(weekOf(date)?.b.kind!=='op')return{need:false};
  const st=entry('staffing',date+'|'+u),calls=st?st.crews.filter(c=>c.slots.some(s=>s.who&&s.who!=='GAPPED')).map(c=>c.call):null;
  const got=D.reinsert.filter(r=>r.date===date).map(r=>r.call);
  const missing=calls?calls.filter(c=>!got.includes(c)):(got.length?[]:['at least one callsign']);
  return{need:true,got,missing}}
