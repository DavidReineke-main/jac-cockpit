/* JAC Cockpit: Admin view. */
'use strict';
/* ===== Admin ===== */
function cycleStrip(){const bl=cycleBlocks(),w=weekOf(NOW()),i=w?bl.findIndex(b=>b.id===w.b.id):0,win=bl.slice(Math.max(0,i-1),i+3),kn={op:'Operation',admin:'Admin',pdt:'PDT'};
  return `<div class="head"><h2>Deployment cycle</h2><a class="link" href="#setup">Edit cycle</a></div><div class="cyc">${win.map(b=>{const now=w&&b.id===w.b.id,past=b.end<NOW();
    return `<div class="${now?'now':past?'past':''}" style="--w:${Math.max(b.weeks,1.6)}"><b title="${esc(b.name)}">${esc(b.name||kn[b.kind])}</b>${(b.name||kn[b.kind]).toLowerCase()===kn[b.kind].toLowerCase()?'<span class="kind" aria-hidden="true">&nbsp;</span>':`<span class="kind">${kn[b.kind]}</span>`}<span class="mono">${past?'ended':'from'} ${shortDate(past?b.end:b.start)}</span>
      <span class="wk">${now?`Week ${w.n} of ${b.weeks}`:`${b.weeks} week${b.weeks>1?'s':''}`}</span><i class="ticks">${Array.from({length:b.weeks},(_,k)=>`<em class="${now&&k<w.n?'on':''}"></em>`).join('')}</i></div>`}).join('')}</div>`}
function nightCard(d){const over=deadline48(d)<NOW(),fl=FLIGHT_OF_DAY[WD(d)];
  const line=u=>{const s=uaStatus(u,d),r=u.startsWith('18')?reinsertStatus(u,d):null,miss=[];
    if(s==='missing'||s==='partial')miss.push('unit sheet');if(r?.need&&r.missing.length)miss.push('reinserts');
    const fo=D.fillin?fillIns().filter(f=>f.date===d&&f.u===u&&fillStatus(f)==='missing').length:0;if(fo)miss.push(fo===1?'1 fill-in':fo+' fill-ins');
    const cls=!D.ua?'':miss.length?(over?'late':'open'):'ok';return `<div class="u ${cls}"><i aria-hidden="true"></i><span>${UNIT_LABEL[u]}</span><span>${!D.ua?'…':miss.length?esc(miss.join(', ')):'Done'}</span></div>`};
  return `<div class="card night"><div class="d"><b>${dayLabel(d)}</b>${isLead()?`<span class="meta">${esc(weekLabel(d))}</span>`:''}</div><div class="units">${[fl,'662','ALIC'].filter(inScope).map(line).join('')}</div></div>`}
// JAC HQ: every op night of the last four weeks whose Unit Attendance is not complete, per squadron
function uaOverview(shown){if(!D.ua)return '';const from=iso(new Date(NOW().getTime()-28*DAY)),rows=[];
  opNights(from,iso(new Date(NOW().getTime()-DAY))).filter(d=>!shown.includes(d)).forEach(d=>[FLIGHT_OF_DAY[WD(d)],'662','ALIC'].forEach(u=>{const st=uaStatus(u,d);if(st!=='missing'&&st!=='partial')return;
    const S=D.ua.sections[uaSec(u,d)],k=sqKey(u),late=deadline48(d)<NOW(),e=entry('setting','esc|ua-'+d+'-'+u)?.steps||{};
    rows.push({d,u,k,st,n:S.cols[d],m:S.members,late,rem:Object.entries(e).map(([p,x])=>`${p==='Squadron IC'?SQ_IC[k]:p} reminded ${fmtAt(x.at)}`).join(', ')})}));
  const by={};rows.forEach(r=>(by[r.k]=by[r.k]||[]).push(r));
  if(!rows.length)return '';
  return `<section><div class="head"><h2>Older nights, Unit Attendance not complete</h2><span class="meta">The Squadron HQs fill it in within 48h of the night. Last four weeks</span></div>
    <div class="card list">${rows.length?Object.entries(by).map(([k,rs])=>`<div class="row" style="grid-template-columns:minmax(0,220px) minmax(0,1fr)"><span><span class="t">${SQ_NAME[k]}</span><span class="meta">${sqDuty(k)==='Squadron 2IC'?'Squadron 2IC':SQ_IC[k]}</span></span>
      <span style="display:grid;gap:4px">${rs.map(r=>`<span><b style="color:var(${r.late?'--neg':'--caution'})">${dayLabel(r.d)}</b> · ${UNIT_LABEL[r.u]} · ${r.st==='missing'?'nobody entered':`${r.n} of ${r.m} entered`}${r.late?' · past 48h':''}${r.rem?` <span class="meta">· ${esc(r.rem)}</span>`:''}</span>`).join('')}</span></div>`).join('')
      :'<p class="empty" style="margin:0">All entered</p>'}</div><p class="note-line" style="margin:8px 0 0"><a class="link" href="${sheetUrl(SHEETS.ua)}" target="_blank" rel="noopener">Open the Unit Attendance sheet</a></p></section>`}
function renderAdmin(){
  const L=adminLists(),open=L.open,arch=L.arch,shown=state.showAll?open:open.slice(0,8);
  const mine=d=>[FLIGHT_OF_DAY[WD(d)],'662','ALIC'].some(inScope);
  const past=opNights(iso(new Date(NOW().getTime()-21*DAY)),iso(new Date(NOW().getTime()-DAY))).filter(mine).slice(-3);
  const next=opNights(TODAY(),iso(new Date(NOW().getTime()+14*DAY))).filter(d=>isLead()?true:inScope(FLIGHT_OF_DAY[WD(d)])).slice(0,2);
  return `
  ${pageHead(NOW().toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'}),`${isLead()?esc(weekLabel(NOW()))+'. ':''}${open.length} open${isLead()?' across No. 18, 662 and ALIC':' for you'}`)}
  ${showSec('cycle')?`<section>${cycleStrip()}</section>`:''}
  ${showSec('nights')?`<section><div class="head"><h2>Op nights</h2><span class="meta">Unit Attendance, reinsert reports and fill-ins, 48h after each night</span></div>
    ${failBlock('ua')}<div class="strip">${past.map(nightCard).join('')||'<p class="note-line">No op nights in the last three weeks</p>'}
    ${next.map((d,i)=>`<a class="card night ${i===0?'next':''}" href="#prep" data-gonight="${d}"><div class="d"><b>${dayLabel(d)}</b><span class="meta">${i===0?'Next':'Upcoming'}</span></div>
      <div class="units">${[FLIGHT_OF_DAY[WD(d)],'662','ALIC'].map(u=>{const st=staffState(d,u);return `<div class="u ${st==='posted'?'ok':st==='draft'?'open':''}"><i aria-hidden="true"></i><span>${UNIT_LABEL[u]} staffing</span><span>${st==='posted'?'Posted':st==='draft'?'Draft':'Not set'}</span></div>`}).join('')}</div></a>`).join('')}</div>
    <div class="legend meta"><span><i style="background:var(--pos)"></i>Done, or summary posted</span><span><i style="background:var(--caution)"></i>Open, or staffing in draft</span><span><i style="background:var(--neg)"></i>Past 48h</span><span><i style="background:var(--raised);box-shadow:inset 0 0 0 1px var(--line-strong)"></i>Not started</span></div>
    <p class="note-line" style="margin:8px 0 0">The forum attendance tracker and patrol reports are not read yet. <a class="link" href="${LINKS.forumAttendance}" target="_blank" rel="noopener">Check the forum</a></p></section>
    ${scopes().has('all')?uaOverview(past):''}`:''}
  ${showSec('roster')?renderRoster():''}
  <section id="needs"><div class="head"><h2>Needs you</h2><span><span class="meta">${open.length} open. Tick a task once it is done</span>${showSec('fillins')?` ${canSubmit()?'<button class="btn" data-send="fill">Fill-in form here</button> ':''}<a class="link" href="${LINKS.fillInForm}" target="_blank" rel="noopener">Fill-in form</a> <a class="link" href="${sheetUrl(SHEETS.fillin)}" target="_blank" rel="noopener">Responses</a>`:''}</span></div>
    <div class="legend meta" style="margin:-4px 0 12px"><span><i style="background:var(--neg)"></i>Overdue</span><span><i style="background:var(--caution)"></i>Due within 24h</span><span><i style="background:var(--line-strong)"></i>Due later</span><span><i style="background:var(--accent)"></i>No deadline, when you can</span></div>
    <div class="card list">${D.ua||D.roster?shown.map(taskRow).join('')||'<p class="empty" style="margin:0">Nothing open</p>':'<div class="skel" style="width:50%"></div><div class="skel" style="width:70%"></div>'}
      ${open.length>8?`<div class="more"><button class="link" data-more>${state.showAll?'Show fewer':`Show ${open.length-8} more`}</button></div>`:''}
      ${state.showArch?arch.map(taskRow).join(''):''}
      ${arch.length?`<div class="more"><button class="link" data-arch>${state.showArch?'Hide archive':`Archive (${arch.length})`}</button></div>`:''}</div></section>
`}
// The vehicle list: which vehicle each position of a company drives. The Stores page shows it to the players (with the class
// of each mission's spawner) and Setup links each stores column to a position. No. 18 Squadron HQ and JAC HQ edit it
const VL={d:null,loading:false,draft:null,err:null};
async function vlLoad(){if(VL.loading)return;VL.loading=true;try{const r=await fetch('/api/vehicles',{cache:'no-store'});if(!r.ok)throw new Error(r.status);VL.d=await r.json();VL.err=null}catch(e){VL.err=String(e.message||e)}VL.loading=false;route(true)}
const vlRows=()=>VL.draft||(VL.d?.rows||[]).map(r=>({coy:r.coy||'',cs:r.cs||'',pos:r.pos||'',fam:r.fam||''}));
function renderVehList(){const head=`<div class="head"><h2>Vehicle list</h2><span class="meta">Which vehicle each position drives, by company</span></div>`;
  if(!VL.d){if(!VL.loading&&!VL.err)vlLoad();return `<section id="vehicles">${head}<p class="empty ${VL.err?'':'loading'}">${VL.err?'Could not read the vehicle list':'Reading the vehicle list…'}</p></section>`}
  const d=VL.d,ms=d.missions||[],rows=vlRows(),ed=d.can_edit&&!state.viewAs,fams=Object.keys(d.fams||{}),dirty=!!VL.draft;
  const cell=(m,f)=>{const c=d.fams?.[f]?.missions?.[m];return c?`<span class="mono">${esc(c)}</span>`:f?'<span class="meta" style="color:var(--caution)">Not in the spawner</span>':''};
  return `<section id="vehicles">${head}
    ${d.source==='doc'?`<p class="note-line">Read from the <a class="link" href="${esc(d.doc)}" target="_blank" rel="noopener">Google Doc</a>. ${ed?'Once you save here, the cockpit keeps its own list and the document is no longer read':''}</p>`:''}
    <div class="card"><div class="tbl"><table><thead><tr><th>Company</th><th>Callsign</th><th>Position</th><th>Vehicle</th>${ms.map(m=>`<th>${esc(missionLabel(m))}</th>`).join('')}${ed?'<th></th>':''}</tr></thead>
    <tbody>${rows.map((r,i)=>ed?`<tr><td><input type="text" data-vl="${i}|coy" value="${esc(r.coy)}" style="width:7em" aria-label="Company"></td><td><input type="text" data-vl="${i}|cs" value="${esc(r.cs)}" style="width:8em" aria-label="Callsign"></td>
        <td><input type="text" data-vl="${i}|pos" value="${esc(r.pos)}" aria-label="Position"></td>
        <td><select data-vl="${i}|fam" aria-label="Vehicle"><option value="">Choose…</option>${fams.map(f=>`<option value="${esc(f)}" ${f===r.fam?'selected':''}>${esc(f)}${Object.keys(d.fams[f].missions||{}).length?'':' (in no spawner)'}</option>`).join('')}</select></td>
        ${ms.map(m=>`<td>${cell(m,r.fam)}</td>`).join('')}<td><button class="link" data-vldel="${i}" aria-label="Remove ${esc(r.pos)}">Remove</button></td></tr>`
      :`<tr><td>${esc(r.coy)}</td><td class="mono">${esc(r.cs)}</td><td>${esc(r.pos)}</td><td>${esc(r.fam||'')}</td>${ms.map(m=>`<td>${cell(m,r.fam)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    ${ed?`<div class="foot" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><button class="link" data-vladd>Add a row</button><span style="flex:1"></span>${dirty?'<button class="link" data-vlundo>Undo</button>':''}<button class="btn primary" data-vlsave ${dirty||d.source==='doc'?'':'disabled'}>Save for everyone</button></div>`
      :'<div class="foot">No. 18 Squadron HQ and JAC HQ edit this list</div>'}</div></section>`}
document.addEventListener('input',e=>{const t=e.target;if(!t.matches('input[data-vl]'))return;const[i,k]=t.dataset.vl.split('|');VL.draft=vlRows();VL.draft[+i][k]=t.value;
  const b=document.querySelector('[data-vlsave]');if(b)b.disabled=false});
document.addEventListener('change',e=>{const t=e.target;if(!t.matches('select[data-vl]'))return;const[i,k]=t.dataset.vl.split('|');VL.draft=vlRows();VL.draft[+i][k]=t.value;route(true)});
document.addEventListener('click',async e=>{const b=e.target.closest('[data-vladd],[data-vldel],[data-vlundo],[data-vlsave]');if(!b||!VL.d)return;
  if('vladd'in b.dataset){const r=vlRows();r.push({coy:r[r.length-1]?.coy||'',cs:'',pos:'',fam:''});VL.draft=r;route(true);return}
  if(b.dataset.vldel){const r=vlRows();r.splice(+b.dataset.vldel,1);VL.draft=r;route(true);return}
  if('vlundo'in b.dataset){VL.draft=null;route(true);return}
  const rows=vlRows().map(r=>({coy:r.coy.trim(),cs:r.cs.trim(),pos:r.pos.trim(),fam:r.fam})).filter(r=>r.pos);
  if(rows.some(r=>!r.fam)){toast('Choose a vehicle for every position');return}
  if(await saveEntry('setting','vehlist',{rows})){VL.draft=null;VL.d=null;SST.list=null;STORES.data=null;toast('Saved. The Stores page shows it now');route(true)}});
function taskRow(t){const d=t.logged||state.done.has(t.id),id='t-'+t.id.replace(/[^\w-]/g,'');
  const act={ua:`<a class="link" href="${sheetUrl(SHEETS.ua)}" target="_blank" rel="noopener">Open sheet</a>`,cas:`${canSubmit()&&t.cas?t.cas.missing.map(c=>`<button class="btn" data-send="casualty" data-pre="${pre({date:t.cas.date,call:CALLS.includes(c)?c:''})}">Report ${CALLS.includes(c)?esc(c):'for me'}</button>`).join(' ')+' ':''}<a class="link" href="${sheetUrl(SHEETS.reinsert)}" target="_blank" rel="noopener">Open responses</a>`,
    fill:`${canSubmit()&&t.fill?`<button class="btn" data-send="fill" data-pre="${pre({name:t.fill.name,date:t.fill.date,from:fillFrom(t.fill.name),at:'JAC'})}">Log for me</button> `:''}<a class="link" href="${LINKS.fillInForm}" target="_blank" rel="noopener">Fill-in form</a>`,logi:`<a class="link" href="${sheetUrl(SHEETS.logi)}" target="_blank" rel="noopener">Open sheet</a>`,
    roster:'<button class="link" data-scroll="roster">Review</button>',cefo:'<a class="btn" href="#cefo">Open</a>',amfix:`<a class="btn" href="#setup-${t.tab||'cefo'}">Open</a>`,esc:t.esc?`<button class="btn" data-escdo="${esc(t.esc.id)}|${esc(t.post)}">Reminder sent</button>`:'',presets:'<a class="btn" href="#setup-stores">Open</a>',prep:`<button class="btn" data-gotoprep="${t.pd}|${t.pk}">Open</button>`,custom:t.cx?customAct(t):'',advert:t.ad?adTaskAct(t.ad):''}[t.act]||'';
  const sv=sevOf(t);
  return `<div class="row ${d?'done':'sev-'+sv}"><input type="checkbox" id="${id}" data-done="${esc(t.id)}" ${d?'checked':''} ${t.logged?'disabled':''} aria-label="Mark done">
    <label for="${id}" style="min-width:0;cursor:pointer"><span class="t">${esc(t.title)}</span><span class="meta">${esc(t.ctx)}</span>${d?'':`<span class="how">${esc(t.how||'')}</span>`}</label>
    <div class="right">${d?`<span class="pill">${t.logged?'In sheet':'Done'}</span>`:`<span class="pill ${sv==='later'?'':sv}" ${t.due?`title="Deadline ${dtg(t.due)}"`:''}>${esc(dueText(t))}</span>`}${t.due?`<span class="mono due ${isOver(t)&&!d?'over':''}">${dtg(t.due)}</span>`:''}${d?'':act}</div></div>`}
const canSubmit=()=>MODE==='server'&&canEdit('check','submit')&&!pol().deny.includes('submit');
const canForm=()=>MODE==='server'&&isMember()&&!pol().deny.includes('submit');
const PRE=[];const pre=o=>{PRE.push(o);return PRE.length-1};
// the nights whose fill-ins you look after: a Flight IC their last op night (tonight's once it is today), leads the last three
function fillNights(){const past=opNights(iso(new Date(NOW().getTime()-28*DAY)),TODAY()).filter(d=>[FLIGHT_OF_DAY[WD(d)],'662','ALIC'].some(inScope));return past.slice(isLead()?-3:-1)}
function renderRoster(){if(!ready('roster')||!PEOPLE.length)return'';const d=rosterDiff(),U=u=>UNIT_LABEL[u]||u;if(!d.length)return'';
  const line=x=>({rank:[x.name,U(x.unit),`${x.from||'no rank'} → ${x.to}`],add:[x.name,`Add to ${U(x.to)}`,x.rank],move:[x.name,`Move ${U(x.from)} → ${U(x.to)}`,x.rank],remove:[x.name,`Remove from ${U(x.unit)}`,`${x.rank}, not in the JAC ORBAT`]}[x.kind]);
  return `<section id="roster"><div class="head"><h2>Unit roster</h2><a class="link" href="${sheetUrl(SHEETS.roster)}" target="_blank" rel="noopener">Open ORBAT 2.0</a></div>
    <p class="note-line" style="margin:-4px 0 12px">Unit Attendance takes its names and ranks from ORBAT 2.0. JAC HQ keeps the JAC part in line with the course tracker</p>
    <div class="card list">${d.length?d.map(x=>{const[a,b,c]=line(x);return `<div class="row" style="grid-template-columns:minmax(0,1fr) auto"><span><span class="t">${esc(a)}</span><span class="meta">${esc(b)}</span></span><span class="right mono" style="color:var(--fg2)">${esc(c)}</span></div>`}).join(''):'<p class="empty" style="margin:0">ORBAT 2.0 matches the course tracker</p>'}</div></section>`}
