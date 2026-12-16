/* JAC Cockpit: Night prep: staffing, reports, casualty and reinsert, checklists. */
'use strict';
/* ===== Night prep ===== */
/* Checklist ticks are stored by item text. Old entries were arrays in the order of OLD_CHECKS */
const CHECKS={'18':['Logistics orders checked','Staffing set','Mission summary posted','Briefing or orders posted','LOAs checked'],
  '662':['Staffing set','Slotting posted','Briefing posted','LOAs checked'],'ALIC':['FAC and JTAC slots filled','Team list posted','Radio plan set','Briefing posted','LOAs checked']};
const OLD_CHECKS={'18':['Logistics orders checked','Staffing set','Mission summary posted','J3 taskings received','Briefing or orders posted','LOAs checked'],
  '662':['Slotting posted','J3 taskings received','Briefing posted','LOAs checked'],'ALIC':['FAC and JTAC slots filled','Radio plan set','Briefing posted']};
// Ticked when the mission summary is copied for Discord
const AUTO_CHECKS=new Set(['Staffing set','Mission summary posted','Slotting posted','FAC and JTAC slots filled','Team list posted']);
const colOf=u=>u.startsWith('18')?'18':u;
function checkVal(checks,col,text){const v=checks?.[col];if(!v)return false;if(Array.isArray(v)){const i=(OLD_CHECKS[col]||[]).indexOf(text);return i>=0&&!!v[i]}return!!v[text]}
function checkMap(checks,col){const v=checks?.[col];if(!v)return{};if(!Array.isArray(v))return{...v};const m={};(OLD_CHECKS[col]||[]).forEach((t,i)=>{if(v[i])m[t]=true});return m}
// a flight only sees its own nights; HQ and squadron leads see all
function prepNights(){const mf=myFlight()||myCrewFlight(),own=d=>fullAccess()||!mf||FLIGHT_OF_DAY[WD(d)]===mf||scopes().has('fl:'+FLIGHT_OF_DAY[WD(d)])||!!actPost(FLIGHT_OF_DAY[WD(d)],d);
  const past=opNights(iso(new Date(NOW().getTime()-8*DAY)),iso(new Date(NOW().getTime()-DAY))).filter(own),next=opNights(TODAY(),iso(new Date(NOW().getTime()+42*DAY))).filter(own).slice(0,3);return[...past,...next]}
/* Which unit's staffing is open: picked in the tab, else your own 662 / ALIC, else the flight of the night */
function staffUnitFor(d){if(non18())return myUnit();const opts=[FLIGHT_OF_DAY[WD(d)],'662','ALIC'];if(opts.includes(state.staffUnit))return state.staffUnit;const mu=myUnit();return mu==='662'||mu==='ALIC'?mu:opts[0]}
/* Not set, draft (saved in the cockpit) or posted (mission summary copied for Discord, or ticked by hand) */
function staffState(d,u){const st=entry('staffing',d+'|'+u),col=colOf(u),c=entry('check',d);
  const named=!!st?.crews?.some(x=>x.slots?.some(s=>s.who));
  if(named&&st.postedAt)return'posted';return named?'draft':'none'}
/* Staffing is saved as you type: a copy on this device always, and on the server when your post allows it. */
const draftKey=k=>'jac-staff-draft-'+k;
function currentStaffing(d,u){const k=d+'|'+u;if(state.draft?.key===k)return state.draft.st;
  const local=store(draftKey(k)),server=entry('staffing',k);
  if(local&&(!server||(local.savedAt||'')>(server.savedAt||'')))return local;
  return server||{crews:CREW_DEFAULT(u),warno:'',opo:'',cefo:'',notes:''}}
function lastStaffing(d,u){const prev=Object.keys(entriesOf('staffing')).filter(k=>k.endsWith('|'+u)&&k.split('|')[0]<d).sort().pop();return prev?{key:prev,st:entry('staffing',prev)}:null}
const fillNote=(who,u)=>{if(!who||who==='GAPPED'||inFlight(who,u))return'';const p=findPerson(who),home=p?homeFlight(p):null;
  return p?` (Fill in from ${home?FLIGHT_NAME[home]+' Flight':p.sq.replace(/^No\. /,'')})`:' (Fill in, outside JAC)'};
const nightOrders=(d,u)=>u.startsWith('18')&&!pdtOff(d,'logistics')?(D.logi||[]).filter(o=>o.eta===d&&o.flight===FLIGHT_NAME[u]):[];
const orderLine=o=>`${o.ref} - ${o.coy||'?'}: ${o.pcs&&o.pcs!=='1'?o.pcs+'x ':''}${(o.type||'order').toLowerCase()}${o.from?` from ${o.from}`:''} to ${o.to||'?'}${o.link?` (${o.link})`:''}`;
function missionSummary(d,u,st){const is18=u.startsWith('18'),fl=FLIGHT_NAME[u],cfg=staffCfg(u),orders=nightOrders(d,u),L=[];
  const crews=st.crews.filter(c=>c.slots.some(s=>s.who)),letter=i=>String.fromCharCode(65+i);
  L.push(is18?`@No. 18 ${fl} Flight`:u==='662'?'@No. 662 Squadron':'@ALIC','','Mission Summary',`Date: ${longDate(d)}`,`Sortie: ${is18?`${fl} Flight – No. 18`:unitTitle(u)}`,`Week: ${weekLabel(d)}`,...(is18&&st.ic?[`Night IC: ${st.ic}`]:[]),...(is18&&st.ic2?[`Night 2IC: ${st.ic2}`]:[]),'','Communications Plan');
  crews.forEach((c,i)=>L.push(`${letter(i)} ${cfg.crew} ${c.call?`Callsign: ${c.call}`:'Callsign: TBC'}${c.ch?` Radio Net: ${c.ch}`:''}`));
  L.push('',`${cfg.crew} Details`);crews.forEach((c,i)=>{L.push(`${letter(i)} ${cfg.crew}`);c.slots.forEach(({role,who})=>{if(!who&&!cfg.roles.includes(role))return;
    const p=findPerson(who),rc=roleCall(cfg,role,i);L.push(`${role}${rc?` (${rc})`:''}: ${who?whoLabel(who):'GAPPED'}${fillNote(who,u)}`)});L.push('')});
  if(orders.length){L.push('Logistics');orders.forEach(o=>L.push(orderLine(o)));L.push('')}
  if(st.cefo)L.push(`CEFO: ${st.cefo}`,'');
  L.push('Orders and Briefing');if(st.warno)L.push(`WARNO: ${st.warno}`);if(st.opo)L.push(`Operation Orders: ${st.opo}`);if(!st.warno&&!st.opo)L.push('To follow');if(st.notes)L.push('',st.notes);
  return L.join('\n')}
function reportText(d,u,st){const pdt=weekOf(d)?.b.kind==='pdt',fl=FLIGHT_NAME[u],rein=(D.reinsert||[]).filter(r=>r.date===d);const L=[];
  L.push(`${pdt?'Training':'Patrol'} Report – No. 18 ${fl} Flight`,`Date: ${longDate(d)}`,`${weekLabel(d)}`,'');
  st.crews.filter(c=>c.slots.some(s=>s.who&&s.who!=='GAPPED')).forEach(c=>{L.push(`${c.call}`);c.slots.forEach(({role,who})=>{if(who&&who!=='GAPPED')L.push(`  ${role}: ${whoLabel(who)}`)});
    const r=rein.find(x=>x.call===c.call);if(r)L.push(`  Reinserts: ${r.reinserts}, casualties extracted: ${r.extracted}`);L.push('')});
  if(pdt)L.push('Training objectives:','  (set by the squadron lead for this PDT)','');
  L.push('Summary:','','Lessons learned:','','Airframe losses: none');return L.join('\n')}
/* Night prep holds the Flight IC's jobs, one sub-tab each */
const SUBS=[['staffing','Staffing'],['logistics','Logistics'],['reports','Report'],['casualty','Casualty and reinsert'],['loa','LOAs'],['checklists','Checklists']];
// jobs for before the night: once it is over they are no task any more (report and casualty only start after it)
const PRE_NIGHT=new Set(['staffing','checklists','loa','logistics']);
const DUTY_POSTS=['Flight IC','Flight 2IC'];
// the casualty and reinsert (MERT) reports can also go to the crew: every aircrew rank of the flight
const dutyPosts=k=>k==='casualty'?[...DUTY_POSTS,'Crew']:DUTY_POSTS;
const dutyOf=u=>{const d=entry('setting','duty|'+u)||{};return Object.fromEntries(SUBS.map(([k])=>[k,d[k]||(k==='casualty'?(entry('setting','cas|'+u)||'Flight 2IC'):'Flight IC')]))};
const fullAccess=()=>{const s=scopes();return s.has('all')||s.has('sq:No. 18')};
// the post you hold in that flight: from the ORBAT role title, or the previewed post
function myPostIn(u,d){if(state.viewAs)return scopes().has('fl:'+u)?state.viewAs.post:scopes().has('crew:'+u)?'Crew':null;
  const r=(ME?.roles||[]).find(x=>x.scope==='fl:'+u);return r?(/Flight 2IC$/.test(r.title)?'Flight 2IC':'Flight IC'):(d&&actPost(u,d))||(scopes().has('crew:'+u)?'Crew':null)}
// Night IC / Night 2IC named in the staffing of a No. 18 night: that post for that night, its admin only (not staffing, not settings)
const actPost=(u,d)=>state.viewAs?null:(ME?.roles||[]).find(r=>r.scope===`act:${u}:${d}`)?.post||null;
const actParts=(u,d)=>{const p=actPost(u,d);if(!p)return[];const du=dutyOf(u);return SUBS.map(x=>x[0]).filter(k=>k!=='staffing'&&(p==='Flight IC'||du[k]===p))};
const myCrewFlight=()=>[...scopes()].find(x=>x.startsWith('crew:'))?.slice(5)||null;
const isIC=(u,d)=>fullAccess()||(ME?.roles||[]).some(x=>x.scope==='fl:'+u)&&myPostIn(u)==='Flight IC'||state.viewAs&&myPostIn(u)==='Flight IC';
// every post sees only the parts the Flight IC gave to it in Setup; the IC sees all
// 662 (Night IC) and ALIC (JTAC of the night) only staff and tick their checklist. Logistics, reports and casualty are No. 18 jobs
const NON18_SUBS=['staffing','loa','checklists'];
const non18=()=>!fullAccess()&&!myFlight()&&['662','ALIC'].includes(myUnit());
// no logistics and no casualty or reinsert reports in PDT
const pdtOff=(d,k)=>weekOf(d)?.b.kind==='pdt'&&['logistics','casualty'].includes(k);
/* When a night's part shows up as a task, UK time: the checklists from 16:00 that day; the report and the casualty and reinsert report only after the night, from 21:30 (PDT) or 23:00 (operation) */
const londonAt=(d,hm)=>{const t=new Date(`${d}T${hm}:00Z`),off=new Date(t.toLocaleString('en-US',{timeZone:'Europe/London'}))-new Date(t.toLocaleString('en-US',{timeZone:'UTC'}));return new Date(t.getTime()-off)};
const reportFrom=d=>londonAt(d,weekOf(d)?.b.kind==='pdt'?'21:30':'23:00');
const taskFrom=(d,k)=>k==='checklists'||k==='loa'?londonAt(d,'16:00'):['reports','casualty'].includes(k)?reportFrom(d):null;
const notYet=(d,k)=>{const t=taskFrom(d,k);return!!t&&NOW()<t};
function visibleSubs(d,u){return visibleSubs0(d,u).filter(([k])=>!(k==='loa'&&pol().hide.includes('loa')))}
function visibleSubs0(d,u){if(non18())return SUBS.filter(([k])=>NON18_SUBS.includes(k));if(isIC(u,d))return SUBS;const ap=actParts(u,d);if(ap.length)return SUBS.filter(([k])=>k==='staffing'||ap.includes(k));
  const p=myPostIn(u),du=dutyOf(u);return p?SUBS.filter(([k])=>du[k]===p||p==='Crew'&&k==='casualty'&&rankMay('casualty')):[]}
function renderPrep(sub){
  sub=SUBS.some(s=>s[0]===sub)?sub:'staffing';
  const nights=prepNights(),mf=myFlight();
  if(!state.night||!nights.includes(state.night))state.night=nights.find(d=>d>=TODAY()&&(!mf||FLIGHT_OF_DAY[WD(d)]===mf))||nights.find(d=>d>=TODAY())||nights[0];
  const d=state.night;
  if(!d)return pageHead('Night prep','No op nights in the next three weeks of the deployment cycle');
  const u=FLIGHT_OF_DAY[WD(d)],fl=FLIGHT_NAME[u];
  const vs=visibleSubs(d,u).filter(([k])=>k==='logistics'||!pdtOff(d,k));if(!vs.length)return pageHead('Night prep',`${dayLabel(d)}, ${fl} Flight`)+'<p class="empty">Nothing is assigned to your post for this flight. The Flight IC sets this in Setup</p>';
  if(!vs.some(x=>x[0]===sub))sub=vs[0][0];
  const body={staffing:prepStaffing,logistics:prepLogistics,reports:prepReports,casualty:prepCasualty,loa:prepLoa,checklists:prepChecklists}[sub](d,u);
  return `
  ${pageHead('Night prep',`${dayLabel(d)}, ${esc(weekLabel(d))}, step off 1900Z. ${non18()?esc(unitTitle(myUnit())):`No. 18 ${fl} Flight${fullAccess()?', 662 and ALIC':''}`}`,`<div class="seg" role="group" aria-label="Night">${nights.map(n=>`<button aria-pressed="${n===d}" data-night="${n}">${dayLabel(n)}</button>`).join('')}</div>`)}
    <nav class="subtabs" aria-label="Night prep jobs">${vs.map(([k,l])=>`<a href="#prep-${k}" ${k===sub?'aria-current="page"':''}>${l}${subBadge(k,d,u)}</a>`).join('')}</nav>
  ${body}`}
function subBadge(k,d,u){
  if(k==='staffing')return staffState(d,staffUnitFor(d))==='none'?'<span class="dot" title="Not set"></span>':'';
  if(k==='logistics'){const n=nightOrders(d,u).length;return n?`<span class="mono">${n}</span>`:''}
  if(k==='loa')return loaBadge(d,u);
  if(k==='reports')return d<TODAY()&&!repDone(d,u)?'<span class="dot" title="Report not posted"></span>':'';
  if(k==='casualty'){const r=d<TODAY()?reinsertStatus(u,d):null;return r?.need&&r.missing.length?'<span class="dot" title="Reinsert report missing"></span>':''}
  return''}

function prepStaffing(d,fu){
  const u=staffUnitFor(d),units=[fu,'662','ALIC'].filter(x=>fullAccess()||inScope(x)),cfg=staffCfg(u),k=d+'|'+u,st=currentStaffing(d,u),edit=canEdit('staffing',k),title=unitTitle(u),is18=u.startsWith('18');
  const saved=entry('staffing',k),prev=!saved&&edit?lastStaffing(d,u):null,dis=edit?'':'disabled',sst=staffState(d,u);
  const orders=nightOrders(d,u);loaWant();
  const slotRow=(ci,si,s)=>{const id=`sl-${ci}-${si}`,note=fillNote(s.who,u),base=cfg.roles.includes(s.role)&&si<cfg.roles.length;
    return `<div class="slot">${base?`<label for="${id}" class="meta">${esc(s.role)}${roleCall(cfg,s.role,ci)?` <span class="mono">${esc(roleCall(cfg,s.role,ci))}</span>`:''}</label>`:`<input type="text" class="role" list="roles-list" data-role="${ci}|${si}" value="${esc(s.role)}" aria-label="Position" ${dis}>`}
      <div style="display:flex;gap:8px;min-width:0"><input type="text" id="${id}" data-pick="${esc(s.role)}" data-who="${ci}|${si}" value="${esc(s.who)}" placeholder="Name, or GAPPED" autocomplete="off" style="flex:1;min-width:0" ${dis}>${!base&&edit?`<button class="link" data-delslot="${ci}|${si}" aria-label="Remove position">Remove</button>`:''}</div>
      ${note?`<span class="fill">${esc(note.replace(/^ \(|\)$/g,''))}, logs it in the <a class="link" href="${LINKS.fillInForm}" target="_blank" rel="noopener">fill-in form</a></span>`:''}${loaSlotNote(s.who,d)}</div>`};
  const L=i=>String.fromCharCode(65+i);
  const channel=is18?`#no-18-${FLIGHT_NAME[u].toLowerCase()}-announcements`:u==='662'?'the No. 662 announcements channel':'the ALIC announcements channel';
  return `
  <datalist id="roles-list">${cfg.extra.map(r=>`<option value="${esc(r)}">`).join('')}</datalist>
  ${units.length>1?`<div class="seg" role="group" aria-label="Unit">${units.map(x=>`<button aria-pressed="${x===u}" data-staffunit="${x}">${esc(unitTitle(x))}${staffState(d,x)==='none'?'':staffState(d,x)==='posted'?' ✓':' ·'}</button>`).join('')}</div>`:''}
  <section class="staff">
    <div><div class="head"><h2>Staffing, ${esc(title)}</h2><span class="meta" id="save-state">${edit?(state.saveMsg||(saved?`Saved ${new Date(saved.savedAt||Date.now()).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}`:'Saves as you type')):'Read only for your post'}</span></div>
      ${prev?`<div class="banner" style="margin-bottom:12px">No staffing yet. <button class="link" data-copyprev="${prev.key}">Start from ${esc(dayLabel(prev.key.split('|')[0]))}</button></div>`:''}
      <div class="card">${is18?`<div class="crew"><div class="ch2"><h3>Night command</h3><span class="meta">Their post for this night only: checklists, report, MERT and reinsert, receipts. Not the staffing or settings</span></div>
        ${[['ic','Night IC'],['ic2','Night 2IC']].map(([f,l])=>`<div class="slot"><label for="nic-${f}" class="meta">${l}</label><input type="text" id="nic-${f}" data-pick="${l}" data-nic="${f}" value="${esc(st[f]||'')}" placeholder="Name" autocomplete="off" ${dis}></div>`).join('')}</div>`:''}${st.crews.map((c,ci)=>`<div class="crew"><div class="ch2"><h3>${L(ci)} ${cfg.crew}</h3>${edit?`<span style="display:flex;gap:8px"><input type="text" data-call="${ci}" value="${esc(c.call)}" placeholder="Callsign" aria-label="Callsign" style="width:120px"><input type="text" data-ch="${ci}" value="${esc(c.ch)}" aria-label="Radio net" placeholder="Radio net" style="width:130px"></span>`:`<span class="mono" style="color:var(--fg3)">${esc(c.call)}${c.ch?` · ${esc(c.ch)}`:''}</span>`}</div>
        ${c.slots.map((s,si)=>slotRow(ci,si,s)).join('')}
        ${edit?`<div><button class="link" data-addslot="${ci}">Add position</button> <span class="note-line">${esc(cfg.extra.slice(0,2).join(', '))} or your own</span></div>`:''}</div>`).join('')}
        ${edit?`<div class="crew" style="display:flex;gap:16px;flex-wrap:wrap">${st.crews.length<4?`<button class="link" data-addcrew>Add ${L(st.crews.length)} ${cfg.crew}</button>`:''}${st.crews.length>1?`<button class="link" data-delcrew>Remove ${L(st.crews.length-1)} ${cfg.crew}</button>`:''}</div>`:''}
        <div class="fields"><label>WARNO link<input type="url" id="f-warno" value="${esc(st.warno)}" placeholder="Paste when the WARNO is out" ${dis}></label>
          <label>Operation orders link<input type="url" id="f-opo" value="${esc(st.opo)}" placeholder="OPO from the company" ${dis}></label>
          <label>CEFO link<input type="url" id="f-cefo" value="${esc(st.cefo||entry('setting','cefo')||'')}" placeholder="Current CEFO" ${dis}></label>
          <label>Notes for the summary<input type="text" id="f-notes" value="${esc(st.notes)}" placeholder="Optional" ${dis}></label></div></div></div>
    <div style="display:grid;gap:24px;align-content:start">
      ${is18&&!pdtOff(d,'logistics')?`<div><div class="head"><h2>Logistics this night</h2><a class="link" href="#prep-logistics">Receipts and order check</a></div>
        <div class="card list">${!ready('logi')?'<p class="empty" style="margin:0">Loading Requested Logistics</p>':orders.length?orders.map(o=>logiRow(o)).join(''):`<p class="empty" style="margin:0">No orders for ${esc(FLIGHT_NAME[u])} Flight on ${shortDate(d)}. The mission summary leaves logistics out</p>`}</div></div>`:''}
      <div><div class="head"><h2>Mission summary</h2><span class="meta">${orders.length?`${orders.length} logistics order${orders.length>1?'s':''} included`:''}</span></div>
      <div class="card out"><textarea id="ms" rows="24" readonly aria-label="Mission summary text">${esc(missionSummary(d,u,st))}</textarea>
        <div class="acts"><button class="btn primary" data-postsummary>Copy for Discord</button><span class="note-line">${sst==='posted'?`Posted. Copying again updates the checklist`:`Paste into ${esc(channel)}. Copying ticks the staffing in the checklist`}</span></div></div></div></div>
  </section>`}

function prepCasualty(d,u){
  const st=currentStaffing(d,u),pdt=weekOf(d)?.b.kind==='pdt',past=d<=TODAY(),owner=casOwner(u);
  const calls=st.crews.filter(c=>c.slots.some(s=>s.who&&s.who!=='GAPPED')).map(c=>c.call),got=(D.reinsert||[]).filter(x=>x.date===d),list=calls.length?calls:['Vortex 1-1','Vortex 1-2'];
  const ok=canSubmit()||canForm()&&canEdit('check','casualty'),nums=`<label class="meta">Reinserts <input type="number" min="0" max="99" data-casf="reinserts" style="width:64px"></label> <label class="meta">Extracted <input type="number" min="0" max="99" data-casf="extracted" style="width:64px"></label>`;
  return `<section><div class="head"><h2>Casualty and reinsert reports</h2><a class="link" href="${LINKS.casualtyForm}" target="_blank" rel="noopener">Open the form</a></div>
    <p class="note-line lead">One entry per callsign, sent straight to the Extracted Casualties Report form for ${shortDate(d)}. The ${esc(owner)} makes sure, set in Setup</p>
    <div class="card list">${list.map(c=>{const x=got.find(g=>g.call===c);
      return `<div class="row" data-cas="${esc(c)}" style="grid-template-columns:minmax(0,1fr) auto"><span><span class="t">${esc(c)}</span><span class="meta">${x?`${x.reinserts} reinserts, ${x.extracted} casualties extracted`:pdt?'PDT week, usually nothing to report':past?'No report yet':'After the night'}</span></span>
        <span class="right">${x?'<span class="st ok">Filed</span>':ok&&CALLS.includes(c)?`${nums} <button class="btn primary" data-casgo="${esc(c)}|${d}">Send</button>`:`<span class="st ${past&&!pdt?'late':''}">Missing</span>`}</span></div>`}).join('')}
      ${ok?`<div class="row" data-cas="other" style="grid-template-columns:minmax(0,1fr) auto"><span class="t">Another callsign</span><span class="right"><select data-casf="call" aria-label="Callsign"><option value="">Choose</option>${CALLS.map(c=>`<option>${esc(c)}</option>`).join('')}</select> ${nums} <button class="btn primary" data-casgo="other|${d}">Send</button></span></div>`:''}</div></section>`}
function prepReports(d,u){
  const st=currentStaffing(d,u),pdt=weekOf(d)?.b.kind==='pdt',past=d<TODAY();
  return `${repCard(d,u)}<section class="staff">
    <div><div class="head"><h2>${pdt?'Training':'Patrol'} report</h2>${(()=>{const t=`${pdt?'Training':'Patrol'} Report – No. 18 ${FLIGHT_NAME[u]} Flight – ${shortDate(d)}`,url=forumNewThread(forumFid(pdt?'training':'reports'),t,reportText(d,u,st));
        return url?`<span style="display:flex;gap:12px;align-items:center">${nfPostBtn(forumFid(pdt?'training':'reports'),t,reportText(d,u,st))}<a class="link" href="${esc(url)}" target="_blank" rel="noopener">New thread on the forum</a></span>`:`<a class="link" href="${esc(forumSearch(`${pdt?'Training':'Patrol'} Report ${FLIGHT_NAME[u]}`))}" target="_blank" rel="noopener">Earlier reports on the forum</a>`})()}</div>
      <div class="card out"><textarea id="rep" rows="20" readonly aria-label="Report text">${esc(reportText(d,u,st))}</textarea>
        <div class="acts"><button class="btn" data-copy="rep">Copy</button><span class="note-line">${past?'Built from the staffing and the reinsert reports':'Fills in after the night'}</span></div></div></div>
  </section>`}

function prepChecklists(d,u){
  const fl=FLIGHT_NAME[u],checks=entry('check',d)||{},canCheck=canEdit('check',d);
  const col=(key,su,label,items0)=>{const items=items0.filter(t=>!(t==='Logistics orders checked'&&pdtOff(d,'logistics'))),ss=staffState(d,su),val=t=>AUTO_CHECKS.has(t)?ss==='posted':checkVal(checks,key,t),dn=items.filter(val).length;
    return `<div class="card col"><div class="ch"><div><h2>${esc(label)}</h2><span class="mono" style="color:var(--fg3)">${dn} of ${items.length}</span></div><div class="prog" aria-hidden="true"><i style="width:${Math.round(dn/items.length*100)}%"></i></div></div>
      ${items.map((it,i)=>{const id=`chk-${d}-${key}-${i}`,auto=AUTO_CHECKS.has(it);return `<div class="check"><input type="checkbox" id="${id}" data-check="${key}|${esc(it)}" ${val(it)?'checked':''} ${!canCheck||auto?'disabled':''}><label for="${id}">${esc(it)}${auto?`<small>${val(it)?'Mission summary copied for Discord':`${ss==='draft'?'Staffing saved as a draft. ':'Not staffed in the cockpit yet. '}Ticks itself when you press Copy for Discord in Staffing`}</small>`:''}</label></div>`}).join('')}</div>`};
  return `<section><div class="head"><h2>Checklists</h2><span class="meta">${canCheck?'Each unit ticks its own column: the No. 18 Flight IC, the 662 Night IC (CPG of the night), the ALIC JTAC of the night':'Read only for your post'}</span></div>
    <div class="cols">${inScope(u)||actPost(u,d)?col('18',u,`${fl} Flight`,CHECKS['18']):''}${fullAccess()||inScope('662')?col('662','662','662',CHECKS['662']):''}${fullAccess()||inScope('ALIC')?col('ALIC','ALIC','ALIC',CHECKS.ALIC):''}</div></section>`}
