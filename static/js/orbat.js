/* JAC Cockpit: The tabs and the ORBAT view. */
'use strict';
/* ---------- views ---------- */
const shownViews=()=>Object.entries(VIEWS).filter(([k])=>!pol().hide.includes(k)&&(!isMember()||MODE!=='server'||(k!=='setup'||setupTabs().length>0)&&(k!=='admin'||adminOk()))&&(k!=='adverts'||adOk()));
function renderTabs(cur){const over=isMember()?myTasks().length:0;
  $('#tabs').innerHTML=shownViews().map(([k,[l]])=>`<a href="#${k}" ${k===cur?'aria-current="page"':''}>${l}${k==='admin'&&over?`<span class="n" aria-label="${over} open">${over}</span>`:''}</a>`).join('')}
const loadingBlock=what=>`<div class="card"><p class="empty" style="margin:0">Loading ${esc(what)} from the sheet</p><div class="skel" style="width:60%"></div><div class="skel" style="width:40%"></div></div>`;
const pageHead=(title,sub='',right='')=>`<section class="page-head"><div><h1>${title}</h1>${sub?`<p class="sub">${sub}</p>`:''}</div>${right}</section>`;
const secHead=(title,right='',lead='')=>`<div class="head"><h2>${title}</h2>${right}</div>${lead?`<p class="note-line lead">${lead}</p>`:''}`;
const failBlock=k=>D.errors[k]?`<div class="banner">Could not read ${esc(SHEETS[k].name)}. <a class="link" href="${sheetUrl(SHEETS[k])}" target="_blank" rel="noopener">Open the sheet</a></div>`:'';

/* ===== ORBAT ===== */
const RANK_ORDER={'No. 18':['Wg Cdr','Sqn Ldr','Flt Lt','Fg Off','Plt Off','Off Cdt','AS2','MAcr','FSAcr','SAcr','A/SAcr','SuT'],'No. 662':['Maj','Capt','Lt','2Lt','SSgt','Sgt','Cpl','Air Tpr'],'ALIC':['Sgt','Cpl','LCpl','AS1','AS2','SuT']};
const isCmd=p=>/\b(IC|2IC|3IC|OC|In Command|Commander)\b/i.test(p.pos||'');
const orbatSort=(list,sq)=>{const o=RANK_ORDER[baseSq({sq})]||RANK_ORDER[sq]||[],ix=p=>{const i=o.indexOf(p.rank);return i<0?99:i};
  return list.map((p,n)=>({p,n})).sort((a,b)=>(isCmd(b.p)-isCmd(a.p))||(ix(a.p)-ix(b.p))||(a.n-b.n)).map(x=>x.p)};
const orbatCols='<div class="orbat-cols"><span>Position</span><span>Rank</span><span>Name</span><span>Courses</span></div>';
function personRow(p){const g=progress(p);let txt='',cls='';
  if(!g.k)txt='';else if(g.unknown){txt='Rank not in SOP';cls='warn'}else if(g.acting&&g.acting.length){txt=`${g.acting.length} to SAcr`;cls='warn'}
  else if(g.curMiss.length){txt=`${g.curMiss.length} behind`;cls='warn'}else if(!g.next)txt='';
  else if(g.step==='direct'&&!/Reserve/.test(p.sq)){txt=g.ready?`Ready for ${g.next}`:`${g.nextMiss.length} to ${g.next}`;cls=g.ready?'ready':''}
  else if(g.step==='position'&&g.opening){txt=g.ready?`Can apply, ${g.post} open`:`${g.post} open`;cls='post'}
  return `<button class="person ${isCmd(p)?'cmd':''}" data-person="${p.id}"><span class="ps">${esc(p.pos||'')}</span><span class="rk">${esc(p.rank||'–')}</span><span class="nm">${esc(p.name)}</span><span class="gap ${cls}" title="${esc(txt)}">${esc(txt)}</span></button>`}
function passes(p){const g=progress(p);if(state.filter==='gaps')return g.k&&!/Reserve/.test(p.sq)&&(g.unknown||(g.acting&&g.acting.length)||g.curMiss?.length);if(state.filter==='ready')return g.promotable;return true}
function flightBlock(list){const m=new Map();list.forEach(p=>{const k=p.fl||'Unassigned';if(!m.has(k))m.set(k,[]);m.get(k).push(p)});
  return orbatCols+[...m].map(([fl,ps])=>{const night=(fl.match(/\((\w+)\)/)||[])[1];return `<div class="flight-label"><span>${esc(flName(fl))}</span><span>${night?esc(night)+' · ':''}${ps.length} ${ps.length===1?'member':'members'}</span></div>${orbatSort(ps,ps[0].sq).map(personRow).join('')}`}).join('')}
function treeMember(p,post){const g=progress(p);let c='',t='';
  if(g.k&&!g.unknown){if(g.promotable){c='ready';t='Ready for promotion'}else if(!/Reserve/.test(p.sq)&&((g.acting&&g.acting.length)||g.curMiss.length)){c='';t='Behind on courses'}}
  const dot=t?`<i class="d ${c}" title="${t}"></i>`:'';
  return `<li><button class="${isCmd(p)?'cmd':''}" data-person="${p.id}"><span class="rk">${esc(p.rank||'–')}</span><span>${esc(p.name)}</span>${post?`<em class="po">${esc(post)}</em>`:''}${dot}</button></li>`}
const treeList=(list,sq)=>list.length?`<ul>${orbatSort(list,sq).map(p=>treeMember(p)).join('')}</ul>`:'';
const treeBox=(title,sub,list,sq,kids='')=>`<li><div class="onode ${list.length?'':'group'}"><h3>${esc(title)}${sub?`<small>${esc(sub)}</small>`:''}</h3>${treeList(list,sq)}</div>${kids?`<ul>${kids}</ul>`:''}</li>`;
const SQ_POSTS={'No. 18':['Squadron OC','Squadron 2IC'],'No. 662':['Squadron IC','Squadron 2IC'],'ALIC':['Squadron IC','Squadron 2IC']};
function squadronNode(list,sq,name,role){const ids=new Set(list.map(p=>p.id)),m=new Map();list.forEach(p=>{const k=flName(p.fl)||'Unassigned';if(!m.has(k))m.set(k,[]);m.get(k).push(p)});
  const hq=[],vacant=[];(SQ_POSTS[sq]||[]).forEach(po=>{const h=holders(sq,po).filter(p=>ids.has(p.id));if(h.length)h.forEach(p=>hq.push(treeMember(p,po.replace('Squadron ','Sqn '))));else if(state.filter==='all')vacant.push(`<li><span class="vac">${esc(po)}: vacant</span></li>`)});
  const flights=[...m].map(([k,ps])=>`<div class="onode"><h3>${esc(k)}</h3>${treeList(ps,sq)}</div>`).join('');
  return `<li><div class="onode"><h3>${esc(name)}<small>${esc(role)}</small></h3>${hq.length||vacant.length?`<ul>${hq.join('')}${vacant.join('')}</ul>`:''}</div><div class="ostack">${flights}</div></li>`}
function orbatTree(vis){const act=k=>vis.filter(p=>p.sq===k),hq=vis.filter(p=>p.sq==='JAC HQ');
  const branch=(name,node)=>node?treeBox(name,'',[],'',node):'';
  const mk=(k,name,role)=>act(k).length?squadronNode(act(k),k,name,role):'';
  const kids=[branch('Army Air Corps',mk('No. 662','No. 662 Squadron','Apache')),branch('Royal Air Force',mk('No. 18','No. 18 Squadron','Chinook')),branch('Royal Air Force Regiment',mk('ALIC','Air Land Integration Cell','FAC and JTAC'))].join('');
  return `<div class="otree"><ul>${treeBox('Joint Aviation Command','',hq,'JAC HQ',kids)}</ul></div>`}
function renderOrbat(){
  if(!ready('orbat'))return pageHead('ORBAT','Joint Aviation Command, from the ORBAT and Course Tracker')+`${failBlock('orbat')||loadingBlock('the ORBAT')}`;
  const P=PEOPLE,vis=P.filter(passes),hq=vis.filter(p=>p.sq==='JAC HQ');
  const sqs=[['No. 18','No. 18 Squadron, RAF','Chinook'],['No. 662','No. 662 Squadron, AAC','Apache'],['ALIC','Air Land Integration Cell, RAF Regiment','FAC and JTAC']];
  const dem={};P.filter(p=>!/Reserve|ELOA/.test(p.sq)).forEach(p=>{const g=progress(p);if(!g.k)return;[...(g.acting||[]),...(g.curMiss||[]),...(g.step==='direct'?g.nextMiss:[])].forEach(c=>dem[c]=(dem[c]||0)+1)});
  const top=Object.entries(dem).sort((a,b)=>b[1]-a[1]).slice(0,6),max=top[0]?top[0][1]:1;
  const readyL=P.filter(p=>progress(p).promotable&&!/ELOA/.test(p.sq));
  const vac=vacancies().map(v=>({...v,cands:P.filter(p=>{const g=progress(p);return g.step==='position'&&g.post===v.post&&p.sq===v.sq&&(!v.fl||p.fl===v.fl)})}));
  const behind=P.filter(p=>{if(/Reserve/.test(p.sq))return false;const g=progress(p);return g.k&&((g.acting&&g.acting.length)||g.curMiss?.length)});
  const active=P.filter(p=>!/Reserve|ELOA/.test(p.sq)&&p.sq!=='JAC HQ').length;
  return `
  ${pageHead('ORBAT',`Joint Aviation Command, ${active} active members. ${esc(weekLabel(NOW()))}`,`<div class="controls"><div class="seg" role="group" aria-label="View">${[['chart','Chart'],['list','List']].map(([k,l])=>`<button aria-pressed="${state.oview===k}" data-oview="${k}">${l}</button>`).join('')}</div></div>`)}
  <div class="legend meta" style="margin:-8px 0 0"><span><i class="dot" style="background:var(--pos)"></i>Ready for promotion</span><span><i class="dot" style="background:var(--caution)"></i>Behind on courses for their rank</span><span><i class="dot" style="background:var(--accent)"></i>Post open in their line</span></div>
  <section class="orbat ${state.oview==='chart'?'chart':''}">
    <div class="units-col">
      ${state.oview==='chart'?`<div class="card">${orbatTree(vis)}</div>`:''}
      ${state.oview==='chart'?'':`${hq.length?`<div class="card sqn"><div class="sh"><h2>JAC HQ</h2><span class="meta">Air Wing command</span></div>${orbatCols}${orbatSort(hq,'JAC HQ').map(personRow).join('')}</div>`:''}
      ${sqs.map(([k,name,role])=>{const act=vis.filter(p=>p.sq===k),res=vis.filter(p=>baseSq(p)===k&&p.sq!==k);if(!act.length&&!res.length)return'';
        return `<div class="card sqn"><div class="sh"><h2>${esc(name)}</h2><span class="meta">${esc(role)} · ${act.length} active${res.length?`, ${res.length} reserve`:''}</span></div>${flightBlock(act)}
        ${res.length?`<details class="res" ${state.filter!=='all'?'open':''}><summary class="meta">Reserves (${res.length})</summary>${flightBlock(res)}</details>`:''}</div>`}).join('')}
      ${(()=>{const e=vis.filter(p=>/ELOA/.test(p.sq));return e.length?`<details class="card res"><summary class="meta" style="border-top:0">ELOA and ARC (${e.length})</summary>${orbatCols}${e.map(personRow).join('')}</details>`:''})()}`}
    </div>
    <aside class="side">
      <div class="card"><h2>Open positions</h2><p class="note-line" style="margin:0">Posts nobody holds. Filled by advert and promotion board</p>
        ${vac.length?`<ul style="gap:12px">${vac.map(v=>`<li><span>${esc(v.sq)} ${esc(v.post)}${v.fl?`, ${esc(flName(v.fl))}`:''}</span><span class="meta" style="display:block">${v.cands.length?v.cands.map(p=>`<button data-person="${p.id}" style="padding:0;color:inherit;font-size:13px">${esc(pname(p))}${progress(p).ready?'':` (${progress(p).nextMiss.length} cse missing)`}</button>`).join(', '):'No one in line'}</span></li>`).join('')}</ul>`:'<p class="note-line" style="margin:0">All posts are filled</p>'}</div>
      <div class="card"><h2>Ready for promotion</h2><p class="note-line" style="margin:0">Below NCO, all courses done</p>${readyL.length?`<ul>${readyL.map(p=>`<li><button data-person="${p.id}">${esc(pname(p))} <span class="meta">to ${esc(progress(p).next)}</span></button></li>`).join('')}</ul>`:'<p class="note-line" style="margin:0">Nobody right now</p>'}</div>
      <div class="card"><h2>Courses most needed</h2><p class="note-line" style="margin:0">For current rank or next step, active members. Pick a course to see who is missing it</p><div class="demand">${top.map(([c,n])=>`<div><span><button class="link" data-course="${esc(c)}" style="font-size:14px;color:var(--fg)">${esc(c)}</button></span><b>${n}</b><div class="meter"><i style="width:${Math.round(n/max*100)}%"></i></div></div>`).join('')}</div>
        <select id="course-pick" aria-label="Any course"><option value="">Any other course…</option>${(D.orbat.courses||[]).map(c=>`<option>${esc(c)}</option>`).join('')}</select></div>
      <div class="card"><h2>Behind for their rank</h2>${behind.length?`<ul>${behind.map(p=>`<li><button data-person="${p.id}">${esc(pname(p))}</button></li>`).join('')}</ul>`:'<p class="note-line" style="margin:0">Everyone holds the courses for their rank</p>'}</div>
      <a class="link" href="${sheetUrl(SHEETS.orbat)}" target="_blank" rel="noopener">Open the course tracker</a>
    </aside>
  </section>`}
/* Rank ladder: every rank from the current one up, with the courses it adds, what is held and how the step is made */
function ladderBreakdown(p,g,reqRow){const L=LADDERS[g.k],ci=L.ranks.indexOf(p.rank),cur=g.acting?L.ranks.indexOf('SAcr'):ci;let prev=[];const out=[];
  const below=[];L.ranks.forEach((rk,i)=>{const req=L.req[rk]||[],nw=req.filter(c=>!prev.includes(c)),carried=req.filter(c=>prev.includes(c));prev=req;
    if(i<ci){below.push(...nw);return}
    const have=req.filter(c=>p.done.has(c)).length,missOld=i===ci||(g.acting&&i===cur)?below.filter(c=>req.includes(c)&&!p.done.has(c)):[];
    const how=i===ci?(g.acting?'Acting rank. SAcr courses within 3 months (SOP 9-7)':'Current rank'):{direct:'Promoted by the chain of command once all courses are done',position:`A post (${L.post[rk]||'post'}): advert for 48h, then promotion board (SOP 9-5)`,nco:'NCO rank: on recommendation by the chain of command'}[L.step[rk]]||'';
    let extra='';if(i===ci+1&&g.step==='position'){const held=holders(baseSq(p),g.post,FLIGHT_POSTS.includes(g.post)?p.fl:null);
      extra=`<p class="note-line" style="margin:0">${g.opening?'The post is open now':p.sq!==baseSq(p)?'Reserves do not hold posts':`Held by ${held.map(h=>esc(pname(h))).join(', ')}. Only when it becomes vacant`}</p>`}
    const tag=i===ci?'<span class="tag cur">Now</span>':i===ci+1?'<span class="tag nxt">Next</span>':'';
    out.push(`<div class="rung ${i>ci+1?'later':''}"><div class="rh2"><b>${esc(rk)}</b>${tag}<span class="mono">${have} of ${req.length} courses</span></div><p class="note-line" style="margin:0">${esc(how)}</p>${extra}
      ${missOld.length?`<p class="note-line" style="margin:4px 0 0;color:var(--caution)">Still missing from earlier ranks</p>${missOld.map(reqRow).join('')}`:''}
      ${nw.length?`${i===ci&&missOld.length?'<p class="note-line" style="margin:4px 0 0">Added at this rank</p>':''}${nw.map(reqRow).join('')}`:'<p class="note-line" style="margin:0">No new courses at this rank</p>'}
      ${carried.length&&i>ci?`<p class="note-line" style="margin:0">Plus ${carried.length} course${carried.length>1?'s':''} from the ranks below</p>`:''}</div>`)});
  return out.join('')}
/* Who is missing a course: needed for their current rank, or for the next rank */
function courseNeeds(c){const rank=[],next=[];PEOPLE.filter(p=>!/ELOA/.test(p.sq)).forEach(p=>{const g=progress(p);if(!g.k||g.unknown||p.done.has(c))return;
  if((g.acting||[]).includes(c)||(g.curMiss||[]).includes(c))rank.push(p);else if((g.nextMiss||[]).includes(c))next.push(p)});
  const seen=new Set(),uniq=a=>a.filter(p=>{const k=pname(p);if(seen.has(k))return false;seen.add(k);return true});return{rank:uniq(rank),next:uniq(next)}}
const coursePostData=c=>({date:'',time:'1900Z',instructor:myName(),form:'',notes:'',...((store('jac-course-post')||{})[c]||{})});
function coursePost(c){const f=coursePostData(c),n=courseNeeds(c),line=p=>`[*]${pname(p)} (${p.sq}${p.fl?', '+flName(p.fl):''})`;
  const L=[`[b]${c} course[/b]`,'',`Date: ${f.date?`${WD(f.date)} ${longDate(f.date)}`:'TBC'}${f.time?`, ${f.time}`:''}`,`Instructor: ${f.instructor||'TBC'}`,
    `Sign up: ${f.form?`[url=${f.form}]sign-up form[/url]`:'sign-up form to follow'}`];
  if(f.notes)L.push('',f.notes);
  if(n.rank.length)L.push('','[b]Needed for their current rank[/b]','[list]',...n.rank.map(line),'[/list]');
  if(n.next.length)L.push('','[b]Needed for their next rank[/b]','[list]',...n.next.map(line),'[/list]');
  L.push('','Places go first to members who need the course for their current rank.');return L.join('\n')}
const courseSubject=c=>`${c} course${coursePostData(c).date?' – '+shortDate(coursePostData(c).date):''}`;
const courseThreadUrl=c=>forumNewThread(forumFid('courses'),courseSubject(c),coursePost(c));
function renderCourseSheet(c){const n=courseNeeds(c),f=coursePostData(c),url=courseThreadUrl(c);
  const who=(list,why)=>list.length?list.map(p=>{const g=progress(p);return `<div class="who"><button class="link" data-person="${p.id}" style="font-size:13px;color:var(--fg);text-align:left">${esc(pname(p))}<span class="meta" style="display:block">${esc(p.sq)}${p.fl?', '+esc(flName(p.fl)):''}</span></button><span class="meta">${esc(why(g))}</span></div>`}).join(''):'<p class="note-line" style="margin:0">Nobody</p>';
  return `<datalist id="people-list2">${PEOPLE.filter((p,i,a)=>a.findIndex(x=>pname(x)===pname(p))===i).map(p=>`<option value="${esc(pname(p))}">`).join('')}</datalist><div><span class="mono" style="color:var(--fg3)">Course</span><h2 id="sheet-title">${esc(c)}</h2></div>
    <p class="note-line" style="margin:0">${n.rank.length+n.next.length} member${n.rank.length+n.next.length===1?'':'s'} without it. ELOA not counted</p>
    <div><h3>Needed for their current rank (${n.rank.length})</h3>${who(n.rank,g=>g.acting?'Acting, for SAcr':'Behind')}</div>
    <div><h3>Needed for their next rank (${n.next.length})</h3>${who(n.next,g=>`For ${g.next}`)}</div>
    <div style="display:grid;gap:12px"><h3>Post the course</h3>
      <div class="fields" style="padding:0;border:0"><label>Date<input type="date" data-cp="date" value="${esc(f.date)}"></label><label>Time<input type="text" data-cp="time" value="${esc(f.time)}"></label>
        <label>Instructor<input type="text" data-cp="instructor" list="people-list2" value="${esc(f.instructor)}"></label>
        <label>Sign-up form link<input type="url" data-cp="form" value="${esc(f.form)}" placeholder="https://forms.gle/…"></label><label>Notes<input type="text" data-cp="notes" value="${esc(f.notes)}" placeholder="Optional, e.g. meet at the JAC hangar"></label></div>
      <textarea id="course-post" rows="12" readonly aria-label="Course post">${esc(coursePost(c))}</textarea>
      <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><button class="btn primary" data-coursepost>Copy post</button>${url?nfPostBtn(forumFid('courses'),courseSubject(c),coursePost(c)):''}
        ${url?`<a class="${NATIVE?'link':'btn'}" id="course-open" href="${esc(url)}" target="_blank" rel="noopener">${NATIVE?'New thread on the forum':'Post on the forum'}</a>`:`<a class="link" href="${esc(forumSearch(c+' course'))}" target="_blank" rel="noopener">Find earlier ${esc(c)} posts</a>`}</div>
      <p class="note-line" style="margin:0">${url?(NATIVE?'Post on the forum posts it straight away with your forum login, after you confirm it. New thread on the forum opens it as a preview':'Opens the course forum with subject and text filled in, as a preview: check it and press Post Thread there. You need to be logged in to the forum'):'Set the course forum in Setup to open a new thread with the post filled in'}</p></div>`}
function renderSheet(){const root=$('#sheet-root'),p=PEOPLE.find(x=>x.id===state.open);
  if(!p&&state.course){root.innerHTML=`<div class="scrim" data-close></div><aside class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title"><button class="btn x" data-close aria-label="Close">Close</button>${renderCourseSheet(state.course)}</aside>`;root.querySelector('.x').focus();return}
  if(!p){root.innerHTML='';return}
  const g=progress(p),can=canManage(p),L=g.k?LADDERS[g.k]:null;
  const reqRow=c=>{const ok=p.done.has(c);return `<div class="req ${ok?'ok':''}"><span class="ic" aria-hidden="true"></span><span><button class="link" data-course="${esc(c)}" style="font-size:14px;color:inherit" title="Who else is missing ${esc(c)}">${esc(c)}</button></span><span>${!ok&&can?`<button class="link" data-course="${esc(c)}" data-coursego="post" title="Write the forum post for a ${esc(c)} course">Post course</button>`:''}</span></div>`};
  let body='';
  if(!g.k)body=`<p class="note-line">No rank ladder in SOP 9-7 for ${esc(p.sq)}</p>`;
  else if(g.unknown)body=`<p class="note-line">${esc(p.rank)} is not part of the ${esc(L.label)} ladder in SOP 9-7. The sheet may still show a rank from before the restructure</p>`;
  else body=`<div><h3>Rank requirements, ${esc(L.label)}</h3><div class="legend meta" style="margin:4px 0 0"><span><i class="dot" style="background:var(--pos);width:8px;height:8px"></i>Course held</span><span><i class="dot" style="box-shadow:inset 0 0 0 1px var(--line-strong);width:8px;height:8px"></i>Missing</span></div>${ladderBreakdown(p,g,reqRow)}</div>`;
  const promo=can&&g.promotable?`<button class="btn primary" data-promote="${p.id}">Promote to ${esc(g.next)}</button>`:'';
  root.innerHTML=`<div class="scrim" data-close></div><aside class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
    <button class="btn x" data-close aria-label="Close">Close</button>
    <div><span class="mono" style="color:var(--fg3)">${esc(p.rank||'No rank')}</span><h2 id="sheet-title">${esc(p.name)}</h2></div>
    <dl class="kv2"><dt>Unit</dt><dd>${esc(p.sq)}</dd><dt>Flight</dt><dd>${esc(p.fl||'–')}</dd><dt>Position</dt><dd>${esc(p.pos||'–')}</dd>${p.wings?`<dt>Wings</dt><dd class="mono">${esc(p.wings)}</dd>`:''}</dl>
    ${body}<div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">${promo}${p.uid?`<a class="link" href="${FORUM}/user-${esc(p.uid)}.html" target="_blank" rel="noopener">Forum profile</a><a class="link" href="${FORUM}/search.php?${qs({action:'finduserthreads',uid:p.uid})}" target="_blank" rel="noopener">Their threads</a>`:''}</div>
    <p class="note-line">${can?'Course results are entered in the course tracker. Promotions are posted in the forum Admin Centre. Post course opens that course: who is missing it and the forum post to announce it':isMember()?'Read only. Managing this member needs their squadron or flight command':'Sign in to manage members'}</p></aside>`;
  root.querySelector('.x').focus()}
