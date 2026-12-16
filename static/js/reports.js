/* JAC Cockpit: the patrol / training report of a No. 18 night, checked against the forum.
   Done when the desktop app finds it in the report forum, when the Flight IC (or Night IC) ticked it, or when No. 18 HQ
   or JAC HQ confirmed it (override). A tick the forum contradicts is taken back on the next load of the page, unless
   overridden. JAC HQ sees every override and every taken back tick in Admin. Stored in the night's check entry:
   report[u] = {on, by, at, auto?}, reportOvr[u] = {on, by, at, note, uid (set by the server)}. */
'use strict';
const repFids=d=>fidList(weekOf(d)?.b.kind==='pdt'?'training':'reports');
const repKind=d=>weekOf(d)?.b.kind==='pdt'?'Training':'Patrol';
const repFlightRe=u=>{const l=u.slice(2),n=FLIGHT_NAME[u];return new RegExp(`\\b(${n}|${l} flight|18 ?${l}|no\\. ?18 ${l})\\b`,'i')};
/* The report thread of a night: names the flight, and the night's date (or, without a date, posted in the 4 days after it) */
function repFind(items,d,u){const re=repFlightRe(u);
  return(items||[]).find(i=>re.test(i.title)&&(loaMentions(i.title,i.posted).length?loaCovers(loaRanges(i.title,i.posted),d):i.posted>=d&&i.posted<=loaAdd(d,4)))||null}
const canOverride=()=>!state.viewAs&&(scopes().has('all')||scopes().has('sq:No. 18'));
function repState(d,u){const c=entry('check',d)||{},tick=c.report?.[u]||null,ovr=c.reportOvr?.[u]?.on?c.reportOvr[u]:null,fids=repFids(d),f=feedOf(fids);
  if(NATIVE)feedWant(fids);
  const known=feedReady(fids)&&!!f?.items,found=known?repFind(f.items,d,u):null;
  const st=ovr?'override':found?'forum':tick?.on?(known?'notfound':'ticked'):'open';
  return{st,done:['override','forum','ticked'].includes(st),tick,ovr,found,known,fids,err:f?.err||''}}
const repDone=(d,u)=>repState(d,u).done;

/* A tick the forum contradicts goes on the next page load (not right after ticking: the thread may be on its way) */
const REP_SEEN=new Set();let repBusy=false;
async function repSync(){if(repBusy||state.viewAs||!NATIVE||!nfIn())return;repBusy=true;
  try{for(const d of opNights(iso(new Date(NOW().getTime()-8*DAY)),iso(new Date(NOW().getTime()-DAY)))){const u=FLIGHT_OF_DAY[WD(d)],k=d+'|'+u;
    if(REP_SEEN.has(k))continue;const s=repState(d,u);if(!s.known)continue;REP_SEEN.add(k);
    if(s.st!=='notfound'||!canEdit('check',d))continue;
    const c=JSON.parse(JSON.stringify(entry('check',d)||{}));c.report={...(c.report||{}),[u]:{on:false,auto:true,by:'Forum check',at:new Date().toISOString(),was:s.tick.by||''}};
    if(await saveEntry('check',d,c))toast(`${repKind(d)} report of ${UNIT_LABEL[u]}, ${dayLabel(d)}: not on the forum, the tick was taken back`,7000)}}
  finally{repBusy=false}}
const repSyncSoon=()=>{if(NATIVE)setTimeout(repSync,0)};

async function repSet(d,u,field,val){if(state.viewAs){toast('Preview only');return}
  const c=JSON.parse(JSON.stringify(entry('check',d)||{}));c[field]={...(c[field]||{}),[u]:{...val,by:myName()||ME?.forum_display||ME?.name||'',at:new Date().toISOString()}};
  REP_SEEN.add(d+'|'+u);if(await saveEntry('check',d,c))route(true)}
const fmtWhen=s=>s?new Date(s).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'';

/* The status card on top of Night prep, Report */
function repCard(d,u){const s=repState(d,u),can=canEdit('check',d)&&!state.viewAs,past=d<TODAY();repSyncSoon();
  const forumNote=!NATIVE?'Checked against the forum in the desktop app':!nfIn()?'Log in to the forum in this app to check it against the forum':!s.fids.length?`Set the ${repKind(d).toLowerCase()} reports forum in Setup to check it against the forum`:s.err?`Forum: ${s.err}`:!s.known?'Reading the forum…':'';
  const line={override:`<span class="st ok">Confirmed</span> by ${esc(s.ovr?.by||'No. 18 HQ')} ${esc(fmtWhen(s.ovr?.at))}, without the forum (override)${s.ovr?.note?`: ${esc(s.ovr.note)}`:''}`,
    forum:`<span class="st ok">On the forum</span> <a class="link" href="${esc(s.found?.url)}" target="_blank" rel="noopener">${esc(s.found?.title)}</a>`,
    ticked:`<span class="st ok">Ticked</span> by ${esc(s.tick?.by||'')} ${esc(fmtWhen(s.tick?.at))}`,
    notfound:`<span class="st late">Ticked, not on the forum</span> by ${esc(s.tick?.by||'')} ${esc(fmtWhen(s.tick?.at))}. The tick goes on the next reload unless No. 18 HQ confirms it`,
    open:`<span class="st ${past?'late':'open'}">${past?'Not posted':'After the night'}</span>${s.tick?.auto?` Tick by ${esc(s.tick.was||'someone')} taken back ${esc(fmtWhen(s.tick.at))}: not found on the forum`:''}`}[s.st];
  const acts=[];
  if(can&&s.st==='open')acts.push(`<button class="btn" data-rep="${d}|${u}|tick">Mark as posted</button>`);
  if(can&&['ticked','notfound'].includes(s.st))acts.push(`<button class="link" data-rep="${d}|${u}|untick">Untick</button>`);
  if(canOverride()&&!s.ovr&&s.st!=='forum')acts.push(`<button class="btn" data-rep="${d}|${u}|ovr" title="No. 18 HQ and JAC HQ: count the report as done although the forum does not show it. JAC HQ sees it">Confirm without the forum</button>`);
  if(canOverride()&&s.ovr)acts.push(`<button class="link" data-rep="${d}|${u}|unovr">Remove the override</button>`);
  return `<div class="card list" style="margin-bottom:16px"><div class="row" style="grid-template-columns:minmax(0,1fr) auto"><span><span class="t">${repKind(d)} report, ${esc(UNIT_LABEL[u])}, ${esc(dayLabel(d))}</span><span class="meta" style="display:block">${line}</span>${forumNote?`<span class="meta" style="display:block">${esc(forumNote)}</span>`:''}</span>
    <span class="right" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${acts.join('')}</span></div></div>`}

/* JAC HQ, Admin: every override set or removed, and every tick the forum check took back, last 60 days */
function repEvents(){const prev={},out=[],lo=iso(new Date(NOW().getTime()-60*DAY));
  ENTRY_LIST.forEach(e=>{if(e.type!=='check'||!/^\d{4}-\d\d-\d\d$/.test(e.key))return;const p=e.payload||{},q=prev[e.key]||{};prev[e.key]=p;if(e.key<lo)return;
    new Set([...Object.keys(p.reportOvr||{}),...Object.keys(q.reportOvr||{})]).forEach(u=>{const a=p.reportOvr?.[u],b=q.reportOvr?.[u];
      if(JSON.stringify(a||null)!==JSON.stringify(b||null)&&a)out.push({d:e.key,u,kind:a.on?'set':'removed',by:a.by,at:a.at||e.ts,note:a.note||''})});
    Object.keys(p.report||{}).forEach(u=>{const a=p.report[u],b=q.report?.[u];if(a?.auto&&JSON.stringify(a)!==JSON.stringify(b||null))out.push({d:e.key,u,kind:'untick',by:a.was,at:a.at||e.ts})})});
  return out.sort((x,y)=>String(y.at).localeCompare(String(x.at)))}
function repOverview(){if(!scopes().has('all'))return'';const ev=repEvents();
  return `<section><div class="head"><h2>Report overrides</h2><span class="meta">Reports confirmed by No. 18 HQ without the forum, and ticks the forum check took back. Last 60 days</span></div>
    <div class="card list">${ev.length?ev.map(x=>`<div class="row" style="grid-template-columns:minmax(0,1fr) auto"><span><span class="t">${esc(UNIT_LABEL[x.u]||x.u)}, ${esc(dayLabel(x.d))}</span>
      <span class="meta" style="display:block">${x.kind==='set'?`Confirmed without the forum by ${esc(x.by||'?')}${x.note?`: ${esc(x.note)}`:''}`:x.kind==='removed'?`Override removed by ${esc(x.by||'?')}`:`Tick by ${esc(x.by||'?')} taken back: not on the forum`}</span></span>
      <span class="right"><span class="st ${x.kind==='set'?'open':x.kind==='untick'?'late':''}">${x.kind==='set'?'Override':x.kind==='removed'?'Removed':'Taken back'}</span> <span class="meta">${esc(fmtWhen(x.at))}</span></span></div>`).join('')
      :'<p class="empty" style="margin:0">No overrides</p>'}</div></section>`}

if(typeof document!=='undefined')document.addEventListener('click',e=>{const b=e.target.closest('[data-rep]');if(!b)return;const[d,u,a]=b.dataset.rep.split('|');
  if(a==='tick')repSet(d,u,'report',{on:true});
  else if(a==='untick')repSet(d,u,'report',{on:false});
  else if(a==='ovr'){const note=prompt(`Confirm the ${repKind(d).toLowerCase()} report of ${UNIT_LABEL[u]}, ${dayLabel(d)} without the forum.\nJAC HQ sees this override. Note (optional):`,'');if(note!==null)repSet(d,u,'reportOvr',{on:true,note:note.trim().slice(0,200)})}
  else if(a==='unovr')repSet(d,u,'reportOvr',{on:false})});
