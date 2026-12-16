/* JAC Cockpit: App state, sending Google Forms for the member, the Needs you tasks and reminders. */
'use strict';
/* ---------- app state ---------- */
const state={view:'orbat',done:new Set(store('jac-done-v1')||[]),showAll:false,night:null,viewer:'jac2ic',filter:'all',oview:'chart',open:null,roleUnit:'18',viewAs:null,viewPol:null,rules:null};
const saveDone=()=>store('jac-done-v1',[...state.done]);


/* ---------- send to the Google Forms for the member ---------- */
const CALLS=['Vortex 1-1','Vortex 1-2'];
const FORM_UNITS={from:['JAC','1 Platoon','2 Platoon','3 Platoon','4 Platoon','5 Platoon','6 Platoon','7 Platoon','1 Troop','9 Platoon','3 MED','12 MI','Coy HQ/BGHQ','ARC 1/ELOA'],at:['JAC','1 Platoon','2 Platoon','3 Platoon','4 Platoon','5 Platoon','6 Platoon','7 Platoon','1 Troop','9 Platoon','3 MED','Coy HQ/BGHQ','J2 (32 MI)','12 MI']};
/* Where a fill-in comes from: our own active members are JAC; for reserves and outsiders the cockpit remembers what was sent last time */
function fillFrom(name){const p=findPerson(name||'');if(p&&!/Reserve$|^ELOA/.test(p.sq)&&/^(No\. 18|No\. 662|ALIC|JAC HQ)$/.test(p.sq))return'JAC';
  const k=squash(p?p.name:name||'').toLowerCase();return entry('setting','fillfrom|'+k)||entry('setting','fillfrom|'+squash(name||'').toLowerCase())||''}
const DAYNAME=d=>['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][new Date(d+'T12:00:00Z').getUTCDay()];
function openSend(kind,p){const dlg=$('#dlg'),opts=(a,v,ph)=>`${ph?'<option value="">Choose</option>':''}${a.map(o=>`<option ${o===v?'selected':''}>${esc(o)}</option>`).join('')}`;
  const f=kind==='fill'?`<h2>Log a fill-in</h2><p class="note-line">Sent to the Fill in Submission form. It shows up in the sheet within seconds</p>
    <label>Name<input name="name" value="${esc(p.name||'')}" data-pick="" autocomplete="off" required></label><label>Date<input type="date" name="date" value="${esc(p.date||'')}" required></label>
    <label>Where are they from?<select name="from" required>${opts(FORM_UNITS.from,p.from,true)}</select></label><label>Where did they fill in?<select name="at" required>${opts(FORM_UNITS.at,p.at,true)}</select></label>`
  :`<h2>Casualty and reinsert report</h2><p class="note-line">Sent to the Extracted Casualties Report form</p>
    <label>Date of operation<input type="date" name="date" value="${esc(p.date||'')}" required></label>
    <label>Callsign<select name="call" required>${opts(CALLS,p.call,true)}</select></label>
    <label>Reinsert number<input type="number" name="reinserts" min="0" max="99" required></label><label>Extracted casualty number<input type="number" name="extracted" min="0" max="99" required></label>`;
  dlg.innerHTML=`<form method="dialog" id="sendf" data-kind="${kind}">${f}<p class="err" id="senderr" hidden></p><div class="acts"><button type="button" class="btn" data-dlg-close>Cancel</button><button class="btn primary" id="sendgo">Send</button></div></form>`;
  dlg.showModal();
  if(kind==='fill'){const n=dlg.querySelector('[name=name]'),fr=dlg.querySelector('[name=from]');n.addEventListener('change',()=>{const v=fillFrom(n.value);if(v&&!fr.value)fr.value=v})}}
// what was just sent shows as done at once and stays so (also through a full reload) until its responses sheet confirms it
const SENT=[];
const SENT_SHEET={fill:'fillin',casualty:'reinsert'};
const sentRow=(kind,fd)=>kind==='fill'?{date:fd.date,name:fd.name,from:fd.from,at:fd.at}:{date:fd.date,call:fd.call,reinserts:+fd.reinserts||0,extracted:+fd.extracted||0};
const inSheet=(kind,row)=>(D[SENT_SHEET[kind]]||[]).some(r=>r.date===row.date&&(kind==='fill'?sameName(r.name,row.name):r.call===row.call));
function keepSent(){SENT.forEach(x=>{const k=SENT_SHEET[x.kind];if(D[k]&&!inSheet(x.kind,x.row))D[k].push(x.row)})}
function sentLocally(kind,fd){const x={kind,row:sentRow(kind,fd)};SENT.push(x);keepSent();route(true);confirmSent(x)}
// read only that one sheet again: right away, then after 1s and 3s; a toast if it is still not there
async function confirmSent(x){const k=SENT_SHEET[x.kind],waits=[0,1000,3000];
  for(const w of waits){if(w)await new Promise(r=>setTimeout(r,w));
    try{const r=await fetch(sourceUrl(k)+'?fresh=1',{cache:'no-store'});if(!r.ok)throw new Error(r.status);
      const sheet=PARSERS[k](parseCSV(await r.text())),found=sheet.some(r=>r.date===x.row.date&&(x.kind==='fill'?sameName(r.name,x.row.name):r.call===x.row.call));
      if(found){SENT.splice(SENT.indexOf(x),1);D[k]=sheet;delete D.errors[k];route(true);return}}
    catch(e){}}
  SENT.splice(SENT.indexOf(x),1);
  if(D[k]){const i=D[k].indexOf(x.row);if(i>=0)D[k].splice(i,1)}route(true);
  toast(x.kind==='fill'?`Fill-in for ${x.row.name} is not in the sheet. Check the responses or send it with the form`:`Report for ${x.row.call} is not in the sheet. Check the responses`,8000)}
async function doSend(form){if(state.viewAs){toast('Preview only, nothing is sent');return}
  if(form.dataset.busy)return;
  if(form.dataset.kind==='cform')return doCForm(form);const kind=form.dataset.kind,fd=Object.fromEntries(new FormData(form)),btn=$('#sendgo'),err=$('#senderr');
  if(kind==='casualty')fd.day=DAYNAME(fd.date);
  if(kind!=='fill'&&!confirm(`Send to the Extracted Casualties Report form?\n\n${fd.date} (${fd.day}), ${fd.call}\nReinserts: ${fd.reinserts}, extracted casualties: ${fd.extracted}`))return;
  // one send at a time: the button stays off until the answer, the server refuses a second fill-in for the same person and night
  form.dataset.busy='1';btn.disabled=true;err.hidden=true;
  try{const r=await sendJSON('/api/submit/'+(kind==='fill'?'fill':'casualty'),fd);
    if(!r.ok){const j=await r.json().catch(()=>({}));throw new Error(j.detail||r.status)}
    if(kind==='fill')ENTRY_LIST.push({ts:new Date().toISOString(),type:'setting',key:'fillfrom|'+squash(fd.name).toLowerCase(),payload:fd.from});
    $('#dlg').close();toast('Sent. Checking the sheet');sentLocally(kind,fd)}
  catch(e){err.textContent='Not sent: '+e.message;err.hidden=false;btn.disabled=false;delete form.dataset.busy}}

/* ---------- tasks ---------- */
/* Each task says what to do (title), where it comes from (ctx) and how to close it (how) */
function buildTasks(){const t=[],today=TODAY(),from=iso(new Date(NOW().getTime()-28*DAY)),ddmm=d=>d.slice(8,10)+'/'+d.slice(5,7);
  if(D.ua){opNights(from,iso(new Date(NOW().getTime()-DAY))).forEach(d=>{[FLIGHT_OF_DAY[WD(d)],'662','ALIC'].forEach(u=>{const s=uaStatus(u,d),sec=uaSec(u,d),S=D.ua.sections[sec];
    if(s==='missing')t.push({u,id:`ua-${d}-${u}`,title:`Fill in Unit Attendance for ${UNIT_LABEL[u]}, ${dayLabel(d)}`,ctx:`Unit Attendance · ${UNIT_LABEL[u]}`,how:`JAC tab, block ${sec.replace('-',' ')}, column ${ddmm(d)}: nobody is entered yet. Mark every member Present, Excused or Absent within 48h of the night`,due:deadline48(d),act:'ua'});
    if(s==='partial')t.push({u,id:`ua-${d}-${u}`,title:`Finish Unit Attendance for ${UNIT_LABEL[u]}, ${dayLabel(d)}`,ctx:`Unit Attendance · ${UNIT_LABEL[u]}`,how:`JAC tab, block ${sec.replace('-',' ')}, column ${ddmm(d)}: ${S.cols[d]} of ${S.members} members entered. Fill in the empty cells`,due:deadline48(d),act:'ua'})})});
    const fut={};D.ua.future.forEach(f=>{const k=f.sec+f.date;(fut[k]=fut[k]||{...f,n:0,who:[]}).n++;fut[k].who.push(f.who)});
    Object.values(fut).forEach(f=>t.push({u:f.sec.split('-')[0],id:`uaf-${f.sec}-${f.date}`,title:`Check the ${f.sec.replace('-',' ')} column for ${dayLabel(f.date)}`,ctx:'Unit Attendance · entries before the night',how:`${f.n} entr${f.n>1?'ies are':'y is'} already in for a night that has not happened (${f.who.slice(0,4).join(', ')}${f.who.length>4?', …':''}). Usually the wrong column: move them to the right date`,due:null,act:'ua'}));
    const d=NOW();for(let s=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1));s<d;s=new Date(s.getTime()+DAY)){if(s.getUTCDay()!==0)continue;
      const wk=Math.ceil(s.getUTCDate()/7),wkStart=iso(new Date(s.getTime()-6*DAY));if(!['op','pdt'].includes(weekOf(wkStart)?.b.kind))continue;
      const v=D.ua.hq[wk]||[];if(v.some(x=>!x))t.push({u:'HQ',id:`uahq-${iso(s)}`,title:`Enter JAC HQ attendance for week ${wk}`,ctx:`Unit Attendance · JAC HQ · week ending ${shortDate(s)}`,how:`JAC tab, the JAC HQ rows at the top, week ${wk}: ${v.filter(x=>!x).length} of ${v.length} HQ members have no entry`,due:new Date(s.getTime()+2*DAY),act:'ua'})}}
  if(D.reinsert)opNights(from,iso(new Date(NOW().getTime()-DAY))).forEach(d=>{const u=FLIGHT_OF_DAY[WD(d)],r=reinsertStatus(u,d);
    if(r?.need&&r.missing.length)t.push({u,id:`rein-${d}-${u}`,title:`Get the reinsert report for ${r.missing.join(', ')}`,ctx:`Casualty and reinsert form · ${UNIT_LABEL[u]} · ${dayLabel(d)}`,how:`The loadmaster of each crewed callsign files one report in the casualty and reinsert form. The ${casOwner(u)} makes sure it is in within 48h`,due:deadline48(d),act:'cas',cas:{date:d,missing:r.missing}})});
  fillIns().filter(f=>f.date<=today&&f.date>=from&&fillStatus(f)!=='in').forEach(f=>t.push({u:f.u,who:f.who,id:`fill-${f.date}-${f.u}-${f.who}`,title:`Log the fill-in: ${f.who} for ${UNIT_LABEL[f.u]}`,ctx:`Fill-in form · ${dayLabel(f.date)} · from ${f.from}`,how:`${f.who} flew ${f.slot} on ${f.call}. They fill in the fill-in form with date, flight and position, so it counts for their attendance`,due:deadline48(f.date),act:'fill',fill:f}));
  if(D.logi)D.logi.filter(o=>!o.status&&o.eta&&o.eta<today).forEach(o=>t.push({u:{Alpha:'18A',Bravo:'18B',Charlie:'18C'}[o.flight]||'HQ',id:'logi-'+o.ref,title:`Close logistics order ${o.ref}`,ctx:`Requested Logistics · ${o.flight||'no flight'} · ETA ${shortDate(o.eta)}`,how:`${o.coy||'Company'} ${(o.type||'order').toLowerCase()} to ${o.to||'?'}: the ETA has passed and Status is empty. Set it to Completed or Rejected`,due:null,act:'logi'}));
  const rd=rosterDiff();if(rd.length){const n=k=>rd.filter(x=>x.kind===k).length,parts=[['add','to add'],['move','to move'],['remove','to remove'],['rank','rank changes']].filter(([k])=>n(k)).map(([k,l])=>`${n(k)} ${l}`);
    t.push({u:'HQ',id:'roster-'+rd.length,title:`Update the unit roster: ${rd.length} change${rd.length>1?'s':''}`,ctx:'ORBAT 2.0 · feeds the Unit Attendance names',how:`${parts.join(', ')}. Unit Attendance takes its names from ORBAT 2.0, so it has to match the course tracker. Details under Unit roster below`,due:null,act:'roster'})}
  const wk=iso(new Date(mon(today).getTime()-((mon(today).getUTCDay()+6)%7)*DAY));
  pol().tasks.forEach(c=>{const per=c.every==='night'?(opNights(today,iso(new Date(NOW().getTime()+28*DAY)))[0]||today):c.every==='week'?wk:'once';
    t.push({u:'ME',mine:true,id:`cx-${c.id}-${per}`,title:c.title,ctx:`${c.required?'Required':'Asked of you'} · ${{night:'every op night',week:'every week',once:'once'}[c.every]}${c.note?' · '+c.note:''}`,due:null,act:'custom',cx:c})});
  // parts the Flight IC handed to another post show up for the holder of that post
  opNights(iso(new Date(NOW().getTime()-7*DAY)),iso(new Date(NOW().getTime()+10*DAY))).forEach(d=>{const u=FLIGHT_OF_DAY[WD(d)],ap=actParts(u,d),p=ap.length&&!(ME?.roles||[]).some(x=>x.scope==='fl:'+u)?actPost(u,d):myPostIn(u);if(!p||p==='Flight IC'&&!state.viewAs&&!ap.length)return;
    const du=dutyOf(u);SUBS.forEach(([k,l])=>{if(!(ap.includes(k)||du[k]===p&&p!=='Flight IC'||p==='Crew'&&k==='casualty'&&rankMay('casualty'))||pdtOff(d,k)||notYet(d,k)||PRE_NIGHT.has(k)&&d<TODAY()||k==='loa'&&pol().hide.includes('loa'))return;
      const done=k==='staffing'?staffState(d,u)==='posted':k==='checklists'?checklistDone(d,u):k==='loa'?checkVal(entry('check',d),'18','LOAs checked'):k==='reports'?repDone(d,u):k==='casualty'?(weekOf(d)?.b.kind!=='op'||(d<=TODAY()&&!!reinsertStatus(u,d)&&!reinsertStatus(u,d).missing.length)):false;
      if(!done)t.push({u,mine:true,id:`prep-${d}-${u}-${k}`,title:`${l} for ${UNIT_LABEL[u]}`,ctx:`Night prep · ${dayLabel(d)} · ${p}`,due:k==='casualty'||k==='reports'?deadline48(d):null,how:`Open Night prep for ${dayLabel(d)} and do the ${l.toLowerCase()} tab. ${ap.length?`You are ${p==='Flight IC'?'Night IC':'Night 2IC'} of this night`:`The Flight IC handed this part to the ${p}`}`,act:'prep',pd:d,pk:k})})});
  // the CEFO you saved (or copied) changed; arsenal lines wait to be decided by those who fix them
  const ca=cefoAlert();if(ca)t.push({u:'ME',mine:true,id:'cefo-'+hashStr(cefoKey(ca.role)+JSON.stringify(snapOf(ca.role))),title:`Update your CEFO loadout: ${ca.role.unit} ${ca.role.role}`,ctx:`CEFO · ${CEFO.data.tab.name}`,how:`${ca.d.n?ca.d.n+' change'+(ca.d.n>1?'s':''):'A new changelog entry'} since you saved it. The CEFO page shows what changed and walks you through what to adjust`,due:null,act:'cefo'});
  if(amCanFix()&&!SST.list&&!SST.loading&&MODE==='server')setTimeout(sstLoad,0);
  if(scopes().has('all')&&MODE==='server'&&!state.viewAs){if(!PR.d&&!PR.loading&&!PR.err)setTimeout(prLoad,0);
    Object.entries(PR.d?.requests||{}).forEach(([id,r])=>{const p=PR.d.list.find(x=>x.id===id);if(p)t.push({u:'ME',mine:true,id:'presetreq-'+id+'-'+hashStr(r.ts||''),title:`Approve a change to the ${p.name} preset`,ctx:`Admin · RLC presets · asked by ${r.by||'No. 18 Squadron HQ'}`,how:prDiff(p.items,r.items).slice(0,4).join('; '),act:'presets'})});
    (PR.d?.list||[]).filter(p=>p.sheet&&prVsSheet(p)?.n).forEach(p=>{const d=prVsSheet(p);t.push({u:'ME',mine:true,id:'presetsheet-'+p.id+'-'+hashStr(JSON.stringify(d)),title:`The stores sheet changed the ${p.name}`,ctx:'Setup · Stores · RLC presets',how:[...d.sheet.map(x=>'+ '+x),...d.ours.map(x=>'− '+x),...d.qty].slice(0,5).join('; '),act:'presets'})})}
  if(SST.list&&sstMissing()&&amCanFix())t.push({u:'ME',mine:true,id:'stident-'+sstMissing(),title:`Set ${sstMissing()} vehicle identifier${sstMissing()>1?'s':''} for the stores`,ctx:'Setup',how:'Each stores vehicle needs its identifier for the RLC presets',act:'amfix',tab:'stores'});
  if(CEFO.pending?.length&&amCanFix())t.push({u:'ME',mine:true,id:'cefofix-'+hashStr(CEFO.pending.map(x=>x.key).join()),title:`Decide ${CEFO.pending.length} CEFO or stores line${CEFO.pending.length>1?'s':''} for everyone`,ctx:'Setup',how:`The matcher is not sure about: ${CEFO.pending.slice(0,3).map(x=>x.text).join('; ')}${CEFO.pending.length>3?' …':''}. Usually a CEFO or stores tab changed`,due:null,act:'amfix'});
  t.push(...adTasks());
  return t.sort((a,b)=>(a.due||Infinity)-(b.due||Infinity));
}
const hashStr=x=>{let h=0;for(const ch of x)h=(h*31+ch.charCodeAt(0))|0;return(h>>>0).toString(36)};
// a task is its owner's (No. 18 Squadron HQ for the No. 18 Unit Attendance, the flight, the person who flew a fill-in);
// once it is overdue the owner's superior gets a reminder to give: JAC HQ for a Squadron HQ, No. 18 Squadron HQ for a flight or a pilot
const inScopeOwn=u=>{const s=new Set([...scopes()].filter(x=>x!=='all'));if(!u)return false;if(u.startsWith('18'))return s.has('sq:No. 18')||s.has('fl:'+u);return s.has('sq:'+(SQ_OF[u]||u))||s.has('night:'+u)};
// who does a squadron's Unit Attendance: the IC or the 2IC it was handed to (Setup)
const SQ_IC={'18':'Squadron OC','662':'Squadron IC','ALIC':'Squadron IC'},SQ_NAME={'18':'No. 18 Squadron','662':'No. 662 Squadron','ALIC':'ALIC'};
const sqDuty=k=>entry('setting','sqduty|'+k)?.ua||SQ_IC[k];
const sqKey=u=>(u||'').startsWith('18')?'18':u;
// Reminders: an overdue task goes to the direct superior of whoever does it; if it is still open after the reminder time
// it cascades to the next one up. The chain and the time are set per task kind in Setup (setting 'reminders')
const REM_POSTS=['Flight 2IC','Flight IC','Squadron 2IC','Squadron IC','JAC HQ'],REM_LEVEL={Crew:0,'Flight 2IC':1,'Flight IC':2,'Squadron 2IC':3,'Squadron IC':4,'Squadron OC':4,'JAC HQ':5};
const REM_KINDS=[['ua','Unit Attendance','The Squadron IC, or the 2IC it is handed to (Squadron duties)',['Squadron IC','JAC HQ']],
  ['cas','Casualty and reinsert reports','Flight IC, 2IC or the crew (Flight settings)',['Flight IC','Squadron IC','JAC HQ']],
  ['fill','Fill-in forms','The pilot who flew as a fill-in',['Flight IC','Squadron IC']],
  ['logi','Logistics orders','Who does logistics in the flight (Flight settings)',['Flight IC','Squadron IC','JAC HQ']]];
const remCfg=k=>{const d=REM_KINDS.find(x=>x[0]===k),c=(entry('setting','reminders')||{})[k]||{};return{chain:c.chain||d[3],wait:+c.wait||24}};
const postLabel=(post,u)=>{const k=sqKey(u);return post==='JAC HQ'?'JAC HQ':post.startsWith('Flight')?`${post} of ${UNIT_LABEL[u]||u}`:post==='Squadron IC'?`${SQ_NAME[k]} ${SQ_IC[k].split(' ')[1]}`:`${SQ_NAME[k]} 2IC`};
const postSup=(post,u)=>post==='JAC HQ'?{scope:'all'}:post.startsWith('Flight')?{scope:'fl:'+u,rx:post==='Flight IC'?/Flight IC$/:/Flight 2IC$/}:{scope:'sq:'+SQ_OF[sqKey(u)],rx:post==='Squadron IC'?/Squadron (OC|IC)$/:/Squadron 2IC$/};
function taskOwnerPost(t){const u=t.u||'';if(t.act==='ua'){const h=sqDuty(sqKey(u));return h==='Squadron 2IC'?h:'Squadron IC'}
  if(t.act==='cas')return casOwner(u);if(t.act==='fill')return'Crew';if(t.act==='logi')return dutyOf(u).logistics||'Flight IC';return null}
function taskChain(t){const u=t.u||'',own=taskOwnerPost(t);if(!own||!REM_KINDS.some(x=>x[0]===t.act))return null;const c=remCfg(t.act);
  return{owner:t.act==='fill'&&t.who?t.who:own==='Crew'?`the aircrew of ${UNIT_LABEL[u]||u}`:postLabel(own,u),wait:c.wait,
    chain:c.chain.filter(p=>REM_LEVEL[p]>REM_LEVEL[own]&&(sqKey(u)==='18'||!p.startsWith('Flight')))}}
// reminders started on 3 Dec 2026: older overdue tasks get none
const REM_FROM=new Date('2026-12-03T00:00:00Z');
const amSup=sup=>scopes().has(sup.scope)&&(!sup.rx||!!state.viewAs||(ME?.roles||[]).some(r=>r.scope===sup.scope&&sup.rx.test(r.title)));
const fmtAt=x=>new Date(x).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
function escTasks(all){const out=[];
  all.filter(t=>t.due&&t.due<NOW()&&t.due>=REM_FROM&&t.u&&t.u!=='HQ'&&t.u!=='ME').forEach(t=>{const c=taskChain(t);if(!c||!c.chain.length)return;const e=entry('setting','esc|'+t.id)||{},steps={...(e.remind?{[c.chain[0]]:e.remind}:{}),...(e.steps||{})};
    let start=t.due.getTime();const hist=[];
    c.chain.forEach((post,i)=>{if(start>NOW().getTime())return;const sent=steps[post],late=Math.round((NOW()-t.due)/36e5);
      if(!sent&&amSup(postSup(post,t.u)))out.push({u:'ME',mine:true,esc:t,post,id:`esc-${t.id}-${post}`,title:`Remind ${c.owner}: ${t.title}`,ctx:`${t.ctx} · overdue ${late<48?late+'h':Math.round(late/24)+'d'}${i?' · escalated':''}`,
        how:i?`Still not done. ${hist.join('; ')}. You are next up: remind them, then tick Reminder sent`:`Not done within the deadline. You are their superior: remind them, then tick Reminder sent. Still open ${c.wait}h later, it goes to ${c.chain[1]?postLabel(c.chain[1],t.u):'nobody else'}`,sev:'over',act:'esc',step:'remind'});
      hist.push(sent?`${postLabel(post,t.u)} reminded ${fmtAt(sent.at)}`:`${postLabel(post,t.u)} did not remind them`);
      start=(sent?new Date(sent.at).getTime():start)+c.wait*3600e3})});
  return out}
// Unit Attendance is the Squadron HQ's job: not the flights'
const ownsTask=t=>t.act==='ua'?scopes().has('sq:'+SQ_OF[sqKey(t.u)])||(t.u==='HQ'&&scopes().has('all')):inScopeOwn(t.u);
// a fill-in is yours also when it names you with another rank (AS2. L. Noble for A/SAcr. L. Noble)
const isMe=v=>!!v&&!!ME?.orbat?.[0]&&(v===myName()||findPerson(v)?.uid===ME.orbat[0].uid&&!!ME.orbat[0].uid);
const allTasks=()=>{const b=buildTasks();return [...b.filter(t=>t.mine||ownsTask(t)||isMe(t.who)),...escTasks(b)]};
// newest first; once the deadline has passed a task moves to the archive
const byNewest=(a,b)=>(b.due||Infinity)-(a.due||Infinity);
const myTasks=()=>adminLists().open;
const archTasks=()=>adminLists().arch;
// Admin › Needs you: open tasks, freshest first. Fill-ins still to log from the nights you look after stay in it past their deadline.
// One archive below it: overdue tasks, ticked ones and the fill-ins already in the sheet (last four weeks)
const tKey=t=>t.due?+t.due:t.pd?+new Date(t.pd+'T23:00:00Z'):Infinity;
function adminLists(){const b=buildTasks(),nights=fillNights(),seen=new Set(),from=iso(new Date(NOW().getTime()-28*DAY));
  const all=[...b.filter(t=>t.mine||ownsTask(t)||isMe(t.who)||t.act==='fill'&&inScope(t.u)&&nights.includes(t.fill.date)),...escTasks(b)].filter(t=>!seen.has(t.id)&&seen.add(t.id));
  const keep=t=>t.act==='advert'||t.act==='fill'&&(nights.includes(t.fill.date)||isMe(t.who));
  const open=all.filter(t=>!state.done.has(t.id)&&(!isOver(t)||keep(t))).sort((a,b)=>tKey(b)-tKey(a));
  const logged=fillIns().filter(f=>f.date<=TODAY()&&f.date>=from&&(inScope(f.u)||isMe(f.who))&&fillStatus(f)==='in')
    .map(f=>({u:f.u,logged:true,id:`filled-${f.date}-${f.u}-${f.who}`,title:`Fill-in logged: ${f.who} for ${UNIT_LABEL[f.u]}`,ctx:`Fill-in form · ${dayLabel(f.date)} · ${f.slot} on ${f.call}, from ${f.from}`,due:deadline48(f.date)}));
  return{open,arch:[...all.filter(t=>!open.includes(t)),...logged].sort((a,b)=>tKey(b)-tKey(a))}}
function checklistDone(d,u){const c=entry('check',d)||{},ss=staffState(d,u);
  return CHECKS['18'].filter(t=>!(t==='Logistics orders checked'&&pdtOff(d,'logistics'))).every(t=>AUTO_CHECKS.has(t)?ss==='posted':checkVal(c,'18',t))}
document.addEventListener('click',async e=>{const b=e.target.closest('[data-remdel]');if(!b)return;const[kk,i]=b.dataset.remdel.split('|'),all=entry('setting','reminders')||{},c=remCfg(kk);c.chain=c.chain.filter((_,j)=>j!==+i);
  if(await saveEntry('setting','reminders',{...all,[kk]:c}))toast('Saved');route(true)});
document.addEventListener('click',async e=>{const b=e.target.closest('[data-escdo]');if(!b)return;const i=b.dataset.escdo.lastIndexOf('|'),id=b.dataset.escdo.slice(0,i),step=b.dataset.escdo.slice(i+1);
  const cur=entry('setting','esc|'+id)||{},p={...cur,steps:{...(cur.steps||{}),[step]:{at:new Date().toISOString(),by:myName()}}};
  b.disabled=true;if(await saveEntry('setting','esc|'+id,p)){toast('Reminder noted');route(true)}else b.disabled=false});
function customAct(t){const c=t.cx,it=pol().integrations.find(i=>i.id===c.integration),url=it?.url||c.url;
  return `${it?.schema&&canForm()?`<button class="btn" data-cform="${esc(it.id)}">Fill in</button> `:''}${url?`<a class="link" href="${esc(url)}" target="_blank" rel="noopener">${it?.kind==='sheet'?'Open sheet':'Open'}</a>`:''}`}
/* Colour code: red overdue, amber due within 24h, grey due later, blue no deadline */
function sevOf(t){if(t.sev)return t.sev;if(!t.due)return'info';const h=(t.due-NOW())/36e5;return h<0?'over':h<24?'soon':'later'}
function dueText(t){if(t.step)return 'Remind';if(!t.due)return'No deadline';const h=Math.round((t.due-NOW())/36e5);if(h<0)return h>-48?`Overdue ${-h}h`:`Overdue ${Math.round(-h/24)}d`;return h<48?`Due in ${h}h`:`Due in ${Math.round(h/24)}d`}
const isOver=t=>t.due&&t.due<NOW();
