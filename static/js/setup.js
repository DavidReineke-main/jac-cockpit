/* JAC Cockpit: Setup view: cycle, duties, access, arsenal matching. */
'use strict';
/* ===== Setup ===== */
// Night prep is split into its parts (columns 2 to 6), so the casualty and reinsert (MERT) part can go to aircrew ranks
const PERMS=['Attendance','LOA check','Staffing','Logistics','Report','MERT and reinsert','Checklists','Fill-ins','Sign off','Assign tasks'];
const PREP_COLS={staffing:2,logistics:3,reports:4,casualty:5,checklists:6};
const CREW_ROW=r=>/aircrew$/.test(r);
const RANKS={'18':['Flt Lt, Squadron OC','Flt Lt, Flight IC','Fg Off, Flight 3IC','Plt Off, pilot','Off Cdt, pilot trainee','MAcr, Squadron 2IC','FSAcr, Flight 2IC','SAcr, aircrew','A/SAcr, aircrew'],
  '662':['Lt, Squadron IC','2Lt, Squadron IC (probation)','SSgt, Squadron 2IC','Sgt, Flight IC / CPG','Cpl, pilot','Air Tpr, trainee'],'ALIC':['Sgt, Squadron IC','Cpl, Squadron 2IC','LCpl, JTAC / FAC','AS1','AS2']};
const ROLE_DEFAULT={'18':[[1,1,1,1,1,1],[1,1,1,1,1,1],[1,1,1,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0],[1,1,1,1,1,1],[1,1,1,1,0,1],[0,0,0,0,0,0],[0,0,0,0,0,0]],
  '662':[[1,1,1,1,1,1],[1,1,1,1,1,1],[1,1,1,1,1,1],[1,1,1,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]],'ALIC':[[1,1,1,1,1,1],[1,1,1,1,1,1],[0,0,1,0,0,0],[0,0,0,0,0,0],[0,0,0,0,0,0]]};
const widen=m=>m.map(r=>r.length===6?[r[0],r[1],r[2],r[2],r[2],r[2],r[2],r[3],r[4],r[5]]:r);
const roles=u=>widen(entry('roles',u)||ROLE_DEFAULT[u]);
// a crew rank of No. 18 with the MERT and reinsert column ticked gets that part of Night prep in their flight
const myRank18=()=>state.viewAs?(state.viewAs.scopes||[]).some(x=>x.startsWith('crew:'))?'SAcr':null:(ME?.orbat||[]).find(p=>/No\. 18/.test(p.sq||''))?.rank||null;
function rankMay(part){const r=myRank18();if(!r)return false;const i=RANKS['18'].findIndex(x=>x.split(',')[0]===r);return i>=0&&!!roles('18')[i]?.[PREP_COLS[part]]}
/* Setup has three tabs: General, CEFO and Stores (the lines the matcher is unsure about, choices, fixes, and what belongs to each page) */
// with "view as" the viewed post counts: Squadron HQ and above may fix (a member on the access list only as themselves)
// Setup tabs and the Admin page only for those who can change or do something there
const accessUnits=()=>['18','662','ALIC'].filter(u=>canEdit('roles',u)||canEdit('setting','posranks|'+u));
const dutiesOk=()=>['18','662','ALIC'].some(k=>canEdit('setting','sqduty|'+k))||['18A','18B','18C'].some(f=>canEdit('setting','duty|'+f))||canEdit('setting','cefo')||['662','ALIC'].some(k=>canEdit('setting','staff|'+k))||scopes().has('all');
const setupTabs=()=>[['','Cycle',canEdit('cycle')],['duties','Duties',dutiesOk()],['access','Access',accessUnits().length>0],['cefo','CEFO',amCanFix()],['stores','Stores',amCanFix()]].filter(x=>x[2]);
const adminOk=()=>[...scopes()].some(x=>x!=='self')||allTasks().length>0;
const amCanFix=()=>state.viewAs?isLead():!!AM.access?.can_fix;
// Setup sections fold: only what needs a decision is open. State is kept while you work
const SETUP_FOLD={};
document.addEventListener('toggle',e=>{const d=e.target;if(d.matches?.('details[data-fold]'))SETUP_FOLD[d.dataset.fold]=d.open},true);
// every <section> with a heading (.head > h2) becomes a fold: the heading and its note as the summary, the rest inside.
// dflt(title) says which ones start open
function foldify(html,scope,dflt=()=>false,label=''){const t=document.createElement('template');t.innerHTML=html;let idx=0;
  [...t.content.children].forEach(sec=>{if(sec.tagName!=='SECTION'||sec.classList.contains('cre-sec'))return;const h=sec.querySelector(':scope>.head'),h2=h?.querySelector('h2');if(!h2)return;
    const title=h2.textContent.trim(),key=scope+'|'+title,meta=h.querySelector(':scope>.meta'),det=document.createElement('details');
    det.className='fold';det.dataset.fold=key;if(sec.id)det.id=sec.id;const ix=idx++;if(SETUP_FOLD[key]??dflt(title,ix))det.open=true;
    const sm=document.createElement('summary');sm.innerHTML=`<span class="fold-t">${esc(title)}</span>`;if(meta){meta.className='fold-m';sm.append(meta)}
    const tools=[...h.children].filter(x=>x!==h2&&x!==meta),body=document.createElement('div');body.className='fold-body';
    if(tools.length){const tl=document.createElement('div');tl.className='fold-tools';tools.forEach(x=>tl.append(x));body.append(tl)}
    [...sec.children].filter(x=>x!==h).forEach(x=>body.append(x));det.append(sm,body);sec.replaceWith(det)});
  let grp=null;[...t.content.children].forEach(x=>{if(x.matches('details.fold')){if(!grp){grp=document.createElement('div');grp.className='folds';if(label)grp.innerHTML=`<p class="setup-more">${esc(label)}</p>`;x.before(grp)}grp.append(x)}else grp=null});
  return t.innerHTML}
function renderSetup(sub){if(MODE==='server'&&isMember()&&!AM.access&&!AM.aLoading)amAccess();
  // the CEFO and Stores tabs: the lines the matcher is unsure about, the choices and what is fixed, each for its own pages
  // General is split: the cycle and data sources, duties and reminders, access by rank; CEFO and Stores for those who fix the arsenal
  const st=setupTabs();let t=sub==='arsenal'?'cefo':sub||'';if(st.length&&!st.some(x=>x[0]===t))t=st[0][0];
  const am=['cefo','stores'].includes(t)&&amCanFix(),g=['duties','access'].includes(t)?t:'',cur=am?t:g,tabs=st.length>1?`<div class="seg" role="tablist" aria-label="Setup">${st.map(([k,l])=>`<button role="tab" aria-pressed="${cur===k}" data-setuptab="${k}">${l}</button>`).join('')}</div>`:'';
  return am?renderArsenalMatching(tabs,t):foldify(renderSetupGeneral(tabs,g),'g'+g,g==='access'?()=>true:g===''?x=>x==='Deployment cycle':(x,i)=>i===0)}
const AM={access:null,aLoading:false,list:null,loading:false,err:null,pick:{},q:{},found:{},grantQ:'',sel:{},skip:{},extra:{}};
// the classes ticked for a line: the fix, else the matcher's first
function amSel(x){const k=x.key;if(!AM.sel[k]){AM.sel[k]=x.fix?(x.fix.skip?[]:[...x.fix.opts]):[x.opts[0]?.c].filter(Boolean);AM.skip[k]=!!x.fix?.skip}return AM.sel[k]}
async function amAccess(){AM.aLoading=true;try{const r=await fetch('/api/arsenal/access');AM.access=r.ok?await r.json():{uids:[],can_fix:false,can_grant:false}}catch(e){AM.access={uids:[],can_fix:false,can_grant:false}}AM.aLoading=false;if(['setup','stores','cefo'].includes(state.view))route(true)}
async function amLoad(){if(AM.loading)return;AM.loading=true;AM.err=null;busy(1);
  try{const r=await fetch('/api/arsenal/review',{cache:'no-store'});if(!r.ok)throw new Error((await r.json().catch(()=>({}))).detail||r.status);AM.list=await r.json()}
  catch(e){AM.err=String(e.message||e)}AM.loading=false;busy(-1);if(state.view==='setup')route(true)}
function renderArsenalMatching(tabs,kind){
  const head=pageHead('Setup',kind==='stores'?'Change a vehicle\'s stores and copy its column for the sheet. Matching and assignments are below, closed unless something needs you':'Change a role\'s CEFO and copy its column for the sheet. Matching, helmets and what each unit may wear are below, closed unless something needs you',tabs);
  if(!AM.list){if(!AM.loading&&!AM.err)amLoad();return head+`<p class="empty ${AM.err?'':'loading'}">${AM.err?'Could not read: '+esc(AM.err):'Reading all CEFO and stores tabs…'}</p>`}
  const mine=AM.list.filter(x=>!x.kinds||x.kinds.includes(kind)),open=mine.filter(x=>!x.fix&&!x.choice),choices=mine.filter(x=>!x.fix&&x.choice),done=mine.filter(x=>x.fix);
  // a line can get several classes: then the player chooses on the CEFO page (the default first); the stores take the default
  const row=x=>{const k=x.key,q=AM.q[k],sel=amSel(x),skip=!!AM.skip[k];
    const cands=[...x.opts,...(AM.extra?.[k]||[]).filter(e=>!x.opts.some(o=>o.c===e.c)),...(x.fix&&!x.fix.skip?x.fix.opts.filter(c=>!x.opts.some(o=>o.c===c)&&!(AM.extra?.[k]||[]).some(e=>e.c===c)).map(c=>({c,n:x.fix.names?.[c]||c})):[])];
    const where=x.where.length>2?esc(x.where.slice(0,2).join('; '))+` and ${x.where.length-2} more`:esc(x.where.join('; '));
    const why=x.choice?'The player chooses':x.how==='none'?'Not found':x.how==='guess'?'Matched by similar words':x.how==='name'&&x.opts.length>1?'Several classes with this name':'Best guess';
    return `<div class="row" style="grid-template-columns:minmax(0,1fr) minmax(0,1.3fr)"><span><span class="t">${esc(x.text)}</span><span class="meta" title="${esc(x.where.join('\n'))}">${where}</span>
      ${x.fix?`<span class="meta" style="color:var(--pos)">Fixed${x.fix.skip?': not an inventory item':x.fix.opts.length>1?`: player chooses from ${x.fix.opts.length}, default ${esc(x.fix.names?.[x.fix.opts[0]]||x.fix.opts[0])}`:`: ${esc(x.fix.names?.[x.fix.opts[0]]||x.fix.opts[0])}`}</span>`:`<span class="meta" style="color:${x.choice?'var(--fg2)':'var(--caution)'}">${why}${x.note?'. '+esc(x.note):''}</span>`}</span>
      <span style="display:grid;gap:8px"><span class="am-opts ${skip?'off':''}">${cands.map(o=>{const on=sel.includes(o.c);return `<label class="am-opt"><input type="checkbox" data-amopt="${k}|${esc(o.c)}" ${on?'checked':''} ${skip?'disabled':''}>
          <span>${esc(o.n)} <span class="mono meta">${esc(o.c)}</span></span>${on&&sel[0]===o.c&&sel.length>1?'<span class="pill">Default</span>':on&&sel.length>1?`<button class="link" data-amdef="${k}|${esc(o.c)}">Make default</button>`:'<span></span>'}</label>`}).join('')}
        <label class="am-opt"><input type="checkbox" data-amskip="${k}" ${skip?'checked':''}><span class="meta">Not an inventory item, leave it out</span><span></span></label></span>
        <span style="display:flex;gap:12px;flex-wrap:wrap;align-items:center"><button class="link" data-amfind="${k}">Add from the arsenal…</button><span style="flex:1"></span>
          <span class="meta">${skip?'':sel.length>1?`Player chooses from ${sel.length}`:sel.length?'One class':'Tick at least one'}</span>
          <button class="btn ${x.fix||x.choice?'':'primary'}" data-amfix="${k}" ${!skip&&!sel.length?'disabled':''}>${x.fix?'Change':x.choice?'Set for everyone':'Fix for everyone'}</button>${x.fix?`<button class="link" data-amclear="${k}" title="${x.choice?'Leave the choice to the player again':'Back to what the matcher found'}">Undo</button>`:''}</span>
        ${q!=null?`<input type="search" data-amq="${k}" value="${esc(q)}" placeholder="Search the arsenal" style="width:100%">${(AM.found[k]||[]).map(f=>`<button class="link cefo-hit" data-amset="${k}|${esc(f.c)}">${esc(f.n)} <span class="mono">${esc(f.c)}</span></button>`).join('')}`:''}</span></div>`};
  const rest=`
  <section><div class="head"><h2>To decide</h2><span class="meta" style="${open.length?'color:var(--caution)':''}">${open.length?open.length+' open':'Nothing open'}</span></div>
    <div class="card list">${open.map(row).join('')||'<p class="empty" style="margin:0">Nothing open, every line is matched or fixed</p>'}</div></section>
  ${choices.length?`<section><div class="head"><h2>Choices</h2><span class="meta">${choices.length} lines where the player picks on the CEFO page</span></div><p class="note-line" style="margin:0">Set one to give everyone the same</p><div class="card list">${choices.map(row).join('')}</div></section>`:''}
  ${kind==='stores'?amStores():amWear()+amHelmets()}
  ${done.length?`<details class="am-done fold" data-fold="${kind}|Fixed" ${SETUP_FOLD[kind+'|Fixed']?'open':''}><summary><span class="fold-t">Fixed</span><span class="fold-m">${done.length} lines, used for everyone</span></summary><div class="fold-body"><div class="card list">${done.map(row).join('')}</div></div></details>`:''}
  <p class="note-line">Only the Squadron HQs and JAC HQ fix lines here and set the stores (identifiers per vehicle). Lines with “or” stay the player's choice</p>`;
  return head+renderCRE(kind)+foldify(rest,kind,t=>t==='To decide'&&open.length>0||/^Stores: vehicles/.test(t)&&sstMissing()>0,'Matching and assignments')}
// Stores, per tab (A/B Coy: per company) and vehicle: which vehicle to spawn and its identifier. Players never see this
const SST={list:null,loading:false};
// a stores column, always as who (the position in the vehicle list) and what (its vehicle); the sheet's own words as where it is from.
// Two columns of one position (two medical vehicles) keep the sheet's name as who
function colLabel(d,v,n,perCoy){const sp=d.spawn?.veh?.[stVk(v,n)],sheet=[/^stores$/i.test(v.unit)?'':v.unit,v.role].filter(Boolean).join(' / ');
  const one=perCoy&&(d.night?.coys||[]).length?d.night.date:null,fams=[...new Set((sp?.by||[]).filter(r=>!one||new RegExp('\\b'+one+'\\b').test(r.coy.replace('/',' '))).map(r=>r.fam).filter(Boolean))].join(' / ');
  const dup=sp?.pos&&d.vehicles.some((x,m)=>m!==n&&d.spawn?.veh?.[stVk(x,m)]?.pos===sp.pos);
  return {who:sp?.pos&&!dup?sp.pos:v.role,what:fams||(sp?.pos&&!dup?'':''),sheet}}
// what to spawn for a stores column, per company: callsign, position, vehicle, and the class of each mission's spawner
function spawnLines(d,sp,cls){const ms=d.spawn?.missions||[];if(!sp?.by?.length)return sp?.pos?'Nothing for this position':'';
  // the A/B Coy stores as A or B Coy: that company and its callsign ('1/2-1B' is 1-1B for A Coy, 2-1B for B Coy)
  const one=(d.night?.coys||[]).length?d.night.date:null,ix=one?d.night.coys.indexOf(one):-1;
  const coy=r=>one&&/\//.test(r.coy)?one+' Coy':r.coy,cs=r=>one&&/\//.test(r.coy)?r.cs.replace(/(\d)\s*\/\s*(\d)/,(m,a,b)=>[a,b][ix]??m):r.cs;
  return sp.by.map(r=>`<b>${esc(coy(r))}</b> ${esc(cs(r))}: ${esc(r.fam||(r.vehicle||'')+' '+(r.type||''))}${ms.map(m=>r.missions?.[m]?`<br>${esc(missionLabel(m))}: ${cls?`<span class="mono">${esc(r.missions[m].c)}</span>`:esc(r.missions[m].n)}`:`<br>${esc(missionLabel(m))}: <span style="color:var(--caution)">not in the spawner</span>`).join('')}`).join('<br>')}
const missionLabel=m=>{const[a,b]=m.split('.');return a.replace(/^(Operation|Updated)_/i,'').replace(/_/g,' ')+(b?' ('+b.replace(/^.*_/,'').replace(/^./,x=>x.toUpperCase())+')':'')};
async function sstLoad(){if(SST.loading)return;SST.loading=true;busy(1);try{
  const first=await fetch('/api/stores',{cache:'no-store'}).then(r=>r.json()),tabs=first.tabs||[first.tab],out=[];
  for(const t of tabs){const a=await fetch('/api/stores?tab='+encodeURIComponent(t.gid)+'&night=A',{cache:'no-store'}).then(r=>r.ok?r.json():null);if(!a)continue;out.push(a);
    for(const c of (a.night?.coys||[]).slice(1)){const b=await fetch('/api/stores?tab='+encodeURIComponent(t.gid)+'&night='+c,{cache:'no-store'}).then(r=>r.ok?r.json():null);if(b)out.push(b)}}
  SST.list=out}catch(e){SST.list=[]}SST.loading=false;busy(-1);route(true)}
// stores columns not used for now: the FSG ammo and equipment crates
const stOff=v=>/ammo\s*\/\s*equipment|^crates$/i.test(v.role+' '+v.unit)||/^crates$/i.test(v.unit);
const sstMissing=()=>(SST.list||[]).reduce((n,d)=>n+d.vehicles.reduce((m,v,i)=>stOff(v)?m:m+v.lines.filter((ln,j)=>ln.ident&&!d.night?.veh?.[stVk(v,i)]?.picks?.[stLineKeys(v)[j]]).length,0),0);
// Setup lists the stores by company night: A Coy night = A/B Coy stores as A Coy + FSG for A Coy, and so on; the rest after
function sstGroups(){const g={A:[],B:[],C:[]},rest=[];(SST.list||[]).forEach((d,di)=>{const k=(d.night?.coys||[]).length?d.night.date:/^\s*C\s+Coy\b/i.test(d.tab.name)?'C':null;(k&&g[k]?g[k]:rest).push({d,di})});
  return [...['A','B','C'].filter(k=>g[k].length).map(k=>({label:k+' Coy night',tabs:g[k]})),...rest.map(x=>({label:x.d.tab.name,tabs:[x]}))]}
function amStores(){if(!SST.list){if(!SST.loading)sstLoad();return `<section><div class="head"><h2>Stores: vehicles and identifiers</h2></div><p class="empty loading">Reading the stores tabs…</p></section>`}
  const miss=sstMissing(),ms=SST.list[0]?.spawn?.missions||[],fams=Object.keys(SST.list[0]?.spawn?.fams||{});
  return `<section><div class="head"><h2>Stores: vehicles and identifiers</h2><span class="meta" style="${miss?'color:var(--caution)':''}">${miss?miss+' identifier'+(miss>1?'s':'')+' not set':'All identifiers set'}</span></div>
    ${sstGroups().map(g=>`<h3 style="margin:16px 0 8px;font-size:14px;font-weight:500">${esc(g.label)}</h3><div class="card list" style="margin-bottom:12px">
      ${g.tabs.map(({d,di})=>d.vehicles.map((v,n)=>{if(stOff(v))return '';const vk=stVk(v,n),sp=d.spawn?.veh?.[vk]||{},keys=stLineKeys(v);
        return `<div class="row" style="grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);align-items:start">${(()=>{const L=colLabel(d,v,n,true);return `<span style="display:grid"><span class="t">${esc(L.who)}</span>${L.what?`<span class="meta" style="color:inherit">${esc(L.what)}</span>`:''}<span class="meta">Sheet: ${esc(d.tab.name)}${L.sheet?' · '+esc(L.sheet):''}</span></span>`})()}
          <span style="display:grid;gap:4px">${v.lines.map((ln,j)=>ln.ident?(()=>{const c=d.night?.veh?.[vk]?.picks?.[keys[j]];return `<select data-sstid="${di}|${n}|${j}" aria-label="${esc(ln.text)} for ${esc(v.role)}" ${c?'':'style="border-color:var(--caution)"'}><option value="">${esc(ln.text)}: not set</option>${(ln.alts||[]).map(o=>`<option value="${esc(o)}" ${o===c?'selected':''}>${esc(storesItemOf(d,o)?.n||o)}</option>`).join('')}</select>`})():'').join('')||'<span class="meta">No identifier</span>'}</span></div>`}).join('')).join('')}</div>`).join('')}
    <p class="note-line">The Stores page shows each player the vehicle to spawn (the variant of the mission) and puts the identifier into the RLC presets</p></section>
  ${showSec('presets')?renderPresets():''}${showSec('vehicles')?renderVehList():''}`}
// the 4IB vehicle list as read from its document, and what each line resolves to
function amVehDoc(){const d=SST.list?.[0];if(!d?.spawn)return '';const sp=d.spawn,ms=sp.missions||[];
  return `<section><div class="head"><h2>Vehicle list</h2><a class="link" href="${esc(sp.doc)}" target="_blank" rel="noopener">Open the document</a></div>
    <div class="card"><div class="tbl"><table><thead><tr><th>Company</th><th>Callsign</th><th>Position</th><th>Vehicle</th>${ms.map(m=>`<th>${esc(missionLabel(m))}</th>`).join('')}</tr></thead>
    <tbody>${(sp.rows||[]).map(r=>`<tr><td>${esc(r.coy)}</td><td class="mono">${esc(r.cs)}</td><td>${esc(r.pos)}</td><td>${r.fam?esc(r.fam):`${esc(r.vehicle||'')} ${esc(r.type||'')}<br><span class="meta" style="color:var(--caution)">Not found in the mod</span>`}</td>
      ${ms.map(m=>`<td>${r.missions?.[m]?`<span class="mono">${esc(r.missions[m].c)}</span>${r.missions[m].known===false&&/^4IB_/i.test(r.missions[m].c)?'<br><span class="meta" style="color:var(--caution)">Not in the 4IB mod: a typo in the mission?</span>':''}`:`<span class="meta" style="color:var(--caution)">Not in the spawner</span>${r.classes?.length?`<br><span class="mono meta">${r.classes.map(esc).join(', ')}</span>`:''}`}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${4+ms.length}" class="meta">Could not read the document</td></tr>`}</tbody></table></div>
    <div class="foot">Edit it under <a class="link" href="#admin">Admin, Vehicle list</a> (No. 18 Squadron HQ and JAC HQ). Each stores column above is one of its positions</div></div></section>`}
const storesItemOf=(d,c)=>d.items?.[c]||STORES.extra?.[c];
document.addEventListener('change',async e=>{const t=e.target;if(!t.matches('[data-sstspawn],[data-sstid]')||!SST.list)return;
  if(t.dataset.sstspawn){const[di,n]=t.dataset.sstspawn.split('|').map(Number),d=SST.list[di],v=d.vehicles[n],vk=stVk(v,n);
    if(await saveEntry('setting',`stspawn|${d.tab.gid}|${vk}`,t.value)){SST.list=null;STORES.data=null;route(true)}return}
  const[di,n,j]=t.dataset.sstid.split('|').map(Number),d=SST.list[di],v=d.vehicles[n],vk=stVk(v,n),veh=JSON.parse(JSON.stringify(d.night?.veh||{})),x=veh[vk]=veh[vk]||{picks:{},off:[]};
  x.picks=x.picks||{};const lk=stLineKeys(v)[j];if(t.value)x.picks[lk]=t.value;else delete x.picks[lk];
  if(await saveEntry('setting',`stnight|${d.tab.gid}|${d.night.date}`,{veh})){d.night={...d.night,veh};STORES.data=null;route(true)}});
// Helmets and uniforms a unit may wear: a matrix per kind; a unit with nothing set may wear everything
const WEAR={tab:'helmet'};
const WEAR_KINDS=[['helmet','Helmets'],['uniform','Uniforms'],['vest','Vests'],['backpack','Backpacks'],['beret','Berets']];
// pilot helmets (the personal 4IB ones and the CEFO's pilot helmet lines) and each unit's own CEFO helmets (ALIC: the Revision Batlskin)
const pilotHelmets=()=>{const d=CEFO.data,o=new Set();d.roles.forEach(r=>r.lines.forEach(l=>{if(l.personal)l.opts.forEach(c=>o.add(c))}));(d.helmets||[]).forEach(h=>o.add(h.c));return o};
const cefoHelmets=u=>{const o=new Set();(CEFO.data?.roles||[]).filter(r=>r.unit===u).forEach(r=>r.lines.forEach(l=>{if(!l.personal&&cefoItem(l.opts[0])?.s==='headgear'&&!/beret|cap|hat|boonie/i.test(l.text))l.opts.forEach(c=>o.add(c))}));return o};
// pilot helmets do not count for ALIC: there it is the CEFO's helmet
const wearNa=(kind,u,c)=>kind==='helmet'&&/ALIC/i.test(u)&&pilotHelmets().has(c)&&!cefoHelmets(u).has(c);
function wearRows(kind){const d=CEFO.data,o=[];
  if(kind==='helmet'){pilotHelmets().forEach(c=>o.push(c));[...new Set(d.roles.map(r=>r.unit))].filter(wearUnit).forEach(u=>cefoHelmets(u).forEach(c=>o.push(c)))}
  else if(kind==='beret'){(d.berets||[]).forEach(x=>o.push(x.c));(d.info||[]).filter(x=>x.kind==='softcap').forEach(x=>(x.pick||[]).forEach(c=>o.push(c)))}
  else{d.roles.filter(r=>wearUnit(r.unit)).forEach(r=>r.lines.forEach(l=>{if(l.how==='free'||cefoItem(l.opts[0])?.s===kind)l.opts.forEach(c=>{if(cefoItem(c)?.s===kind)o.push(c)})}));(d.free?.[kind]||[]).forEach(x=>o.push(x.c))}
  return [...new Set(o)]}
function amWear(){if(!CEFO.data)return '';const d=CEFO.data,units=[...new Set(d.roles.map(r=>r.unit))].filter(wearUnit),kind=WEAR.tab,rows=wearRows(kind),cur=d.wear?.[kind]||{};
  const owner=c=>(d.helmets||[]).find(h=>h.c===c)?.owner;
  return `<section><div class="head"><h2>What each unit may wear</h2><div class="seg" role="tablist">${WEAR_KINDS.map(([k,l])=>`<button aria-pressed="${kind===k}" data-weartab="${k}">${l}</button>`).join('')}</div></div>
    <div class="card"><div class="tbl"><table class="matrix"><thead><tr><th>${WEAR_KINDS.find(x=>x[0]===kind)[1]}</th>${units.map(u=>`<th>${esc(u)}<br><span class="meta">${cur[u]?cur[u].length+' allowed':'not set: all'}</span><br><button class="link" data-wearall="${esc(u)}">all</button> · <button class="link" data-wearnone="${esc(u)}">none</button></th>`).join('')}</tr></thead>
    <tbody>${rows.map(c=>`<tr><td><span class="t">${esc(itName(c))}</span>${owner(c)?` <span class="meta">${esc(owner(c))}</span>`:''}<br><span class="mono meta">${esc(c)}</span></td>${units.map(u=>wearNa(kind,u,c)?`<td class="meta" title="Pilot helmets do not count for ${esc(u)}">–</td>`:kind==='helmet'&&cefoHelmets(u).has(c)?`<td><input type="checkbox" checked disabled aria-label="${esc(u)}: the CEFO's helmet"> <span class="meta">CEFO</span></td>`:`<td><input type="checkbox" data-wear="${esc(u)}|${esc(c)}" ${!cur[u]||cur[u].includes(c)?'checked':''} aria-label="${esc(u)} may wear ${esc(itName(c))}"></td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <div class="foot">On the CEFO page each role is offered only what its unit may wear; what the CEFO itself names stays. A unit with nothing set may wear everything. Changes count for everyone at once</div></div></section>
  ${kind==='beret'?amBeretRanks():''}`}
// the beret by rank (all units): what the basic CEFO and the step pick for someone of that rank, if the unit may wear it
function amBeretRanks(){const d=CEFO.data,m=d.wear?.rank||{},seen=new Set(PEOPLE.map(p=>p.rank).filter(Boolean)),ranks=[...ALL_RANKS.filter(r=>seen.has(r)),...[...seen].filter(r=>!ALL_RANKS.includes(r)).sort()],opts=wearRows('beret');
  return `<section><div class="head"><h2>Beret by rank</h2><span class="meta">Empty: by unit and rank (officer, warrant officer, other ranks)</span></div><div class="card list">${ranks.map(r=>`<div class="row" style="grid-template-columns:minmax(0,1fr) minmax(0,1.4fr)"><span class="t">${esc(r)}</span>
    <select data-beretrank="${esc(r)}" aria-label="Beret for ${esc(r)}"><option value="">By unit and rank</option>${opts.map(c=>`<option value="${esc(c)}" ${m[r]===c?'selected':''}>${esc(itName(c))}</option>`).join('')}</select></div>`).join('')}</div></section>`}
document.addEventListener('change',e=>{const t=e.target;if(!t.matches('[data-beretrank]')||!CEFO.data)return;const m={...(CEFO.data.wear?.rank||{})};if(t.value)m[t.dataset.beretrank]=t.value;else delete m[t.dataset.beretrank];
  saveEntry('setting','allowedwear|rank',m).then(ok=>{if(ok){CEFO.data.wear.rank=m;toast('Saved');route(true)}})});
async function wearSave(kind,map){if(await saveEntry('setting','allowedwear|'+kind,map)){CEFO.data.wear=CEFO.data.wear||{};CEFO.data.wear[kind]=map;route(true)}}
document.addEventListener('click',e=>{const b=e.target.closest('[data-weartab],[data-wearall],[data-wearnone]');if(!b||!CEFO.data)return;const d=b.dataset,kind=WEAR.tab,map={...(CEFO.data.wear?.[kind]||{})};
  if(d.weartab){WEAR.tab=d.weartab;route(true);return}
  if(d.wearall!=null){delete map[d.wearall];wearSave(kind,map);return}
  if(d.wearnone!=null){map[d.wearnone]=[];wearSave(kind,map);return}});
document.addEventListener('change',e=>{const t=e.target;if(!t.matches('[data-wear]')||!CEFO.data)return;const i=t.dataset.wear.indexOf('|'),u=t.dataset.wear.slice(0,i),c=t.dataset.wear.slice(i+1),kind=WEAR.tab,map={...(CEFO.data.wear?.[kind]||{})};
  const l=new Set(map[u]||wearRows(kind));t.checked?l.add(c):l.delete(c);map[u]=[...l];wearSave(kind,map)});
// Personal helmets (4IB mod): who owns which; the CEFO step and the basic CEFO give everyone their own
function amHelmets(){if(!CEFO.data){if(!CEFO.loading&&!CEFO.err)cefoLoad();return ''}const hs=CEFO.data.helmets||[];if(!hs.length)return '';
  const names=[...new Set(PEOPLE.map(p=>p.name).filter(Boolean))].sort((a,b)=>a.split(' ').pop().localeCompare(b.split(' ').pop()));
  return `<section><div class="head"><h2>Personal helmets</h2><span class="meta">From the 4IB mod. Whose is whose, for the CEFO page</span></div><div class="card list">${hs.map(h=>`<div class="row" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr)"><span><span class="t">${esc(h.n)}</span><span class="mono meta">${esc(h.c)}</span></span>
    <select data-amhelm="${esc(h.c)}" aria-label="Owner of ${esc(h.n)}"><option value="__auto" ${h.set?'':'selected'}>${!h.set&&h.owner?`By the name: ${esc(h.owner)}`:'By the name: nobody found'}</option><option value="__none" ${h.set&&!h.owner?'selected':''}>Nobody</option>${names.map(n=>`<option ${h.set&&h.owner===n?'selected':''}>${esc(n)}</option>`).join('')}${h.set&&h.owner&&!names.includes(h.owner)?`<option selected>${esc(h.owner)}</option>`:''}</select></div>`).join('')}</div></section>`}
document.addEventListener('change',async e=>{const t=e.target;if(!t.matches('[data-amhelm]'))return;const v=t.value;
  if(await saveEntry('setting','helmetowner|'+t.dataset.amhelm.toLowerCase(),v==='__auto'?null:v==='__none'?'':v)){toast('Saved');CEFO.data=null;cefoLoad()}});
async function amFix(k,payload){const ok=await saveEntry('setting',k,payload);if(!ok)return;CEFO.data=null;CEFO.pending=null;setTimeout(cefoChecks,500);STORES.data=null;delete AM.pick[k];delete AM.q[k];delete AM.sel[k];delete AM.skip[k];toast(payload?'Fixed for everyone':'Undone');await amLoad()}
document.addEventListener('click',async e=>{const b=e.target.closest('[data-setuptab],[data-amfix],[data-amclear],[data-amset],[data-amdef],[data-amfind]');if(!b)return;const d=b.dataset;
  if(d.amdef){const i=d.amdef.lastIndexOf('|'),k=d.amdef.slice(0,i),c=d.amdef.slice(i+1);AM.sel[k]=[c,...AM.sel[k].filter(x=>x!==c)];route(true);return}
  if(d.amfind){AM.q[d.amfind]='';route(true);setTimeout(()=>document.querySelector(`[data-amq="${d.amfind}"]`)?.focus(),0);return}
  if(d.setuptab!=null){location.hash=d.setuptab?'setup-'+d.setuptab:'setup';return}
  if(d.amfix){const k=d.amfix,x=AM.list.find(x=>x.key===k),sel=amSel(x);if(!AM.skip[k]&&!sel.length)return;b.disabled=true;await amFix(k,AM.skip[k]?{skip:true,text:x.text}:{opts:sel,text:x.text});return}
  if(d.amclear){b.disabled=true;await amFix(d.amclear,null);return}
  if(d.amset){const i=d.amset.lastIndexOf('|'),k=d.amset.slice(0,i),c=d.amset.slice(i+1),f=(AM.found[k]||[]).find(x=>x.c===c);
    if(f&&!(AM.extra[k]=AM.extra[k]||[]).some(e=>e.c===c))AM.extra[k].push(f);amSel(AM.list.find(x=>x.key===k));if(!AM.sel[k].includes(c))AM.sel[k].push(c);delete AM.q[k];route(true);return}
});
document.addEventListener('change',e=>{const t=e.target;
  if(t.matches('[data-amskip]')){AM.skip[t.dataset.amskip]=t.checked;route(true);return}
  if(!t.matches('[data-amopt]'))return;const i=t.dataset.amopt.lastIndexOf('|'),k=t.dataset.amopt.slice(0,i),c=t.dataset.amopt.slice(i+1),sel=amSel(AM.list.find(x=>x.key===k));
  AM.sel[k]=t.checked?[...sel.filter(x=>x!==c),c]:sel.filter(x=>x!==c);route(true)});
document.addEventListener('input',e=>{const t=e.target;
  if(!t.matches('[data-amq]'))return;const k=t.dataset.amq;AM.q[k]=t.value;
  clearTimeout(t._t);t._t=setTimeout(async()=>{if(t.value.trim().length<2){AM.found[k]=[];route(true);return}
    const r=await fetch(`/api/arsenal/search?q=${encodeURIComponent(t.value)}`);AM.found[k]=r.ok?(await r.json()).slice(0,12):[];
    route(true);const n=document.querySelector(`[data-amq="${k}"]`);if(n){n.focus();n.setSelectionRange(n.value.length,n.value.length)}},250)});
function renderSetupGeneral(tabs,G){if(G==='access'&&!accessUnits().includes(state.roleUnit))state.roleUnit=accessUnits()[0];const bl=cycleBlocks(),u=state.roleUnit,m=roles(u),wn=weekOf(NOW());
  return pageHead('Setup','Maintained by JAC HQ and the squadron HQs. What you can change follows your post',tabs)+`
${G==='duties'?`  ${['18','662','ALIC'].some(k=>canEdit('setting','sqduty|'+k))?`<section><div class="head"><h2>Squadron duties</h2><span class="meta">Who does the Unit Attendance. Handed to the 2IC, the IC reminds them once it is overdue; kept by the IC, JAC HQ does</span></div>
    <div class="card list">${['18','662','ALIC'].filter(k=>canEdit('setting','sqduty|'+k)).map(k=>`<div class="row" style="grid-template-columns:minmax(0,1fr) minmax(0,1.2fr)"><label for="sqd-${k}"><span class="t">${SQ_NAME[k]}, Unit Attendance</span></label>
      <select id="sqd-${k}" data-sqduty="${k}" ${canEdit('setting','sqduty|'+k)?'':'disabled'}>${[SQ_IC[k],'Squadron 2IC'].map(o=>`<option ${sqDuty(k)===o?'selected':''}>${o}</option>`).join('')}</select></div>`).join('')}</div></section>`:''}
${(['18A','18B','18C'].some(f=>canEdit('setting','duty|'+f))||canEdit('setting','cefo'))?`  <section><div class="head"><h2>Flight settings, No. 18</h2><span class="meta">Each Flight IC sets their own</span></div>
    <div class="card list">${['18A','18B','18C'].filter(f=>canEdit('setting','duty|'+f)).map(f=>`<div class="row" style="grid-template-columns:minmax(0,1fr)"><span class="t">${UNIT_LABEL[f]}, who does what in Night prep</span>
      <div class="fields g2" style="margin-top:8px">${SUBS.map(([k,l])=>`<label>${l}<select data-duty="${f}|${k}" ${canEdit('setting','duty|'+f)?'':'disabled'}>${dutyPosts(k).map(o=>`<option value="${o}" ${dutyOf(f)[k]===o?'selected':''}>${o==='Crew'?'Crew (any aircrew rank)':o}</option>`).join('')}</select></label>`).join('')}</div></div>`).join('')}
${canEdit('setting','cefo')?`      ${[['courses','Course postings forum','New course threads open here with the post filled in'],['reports','Patrol reports forum','The patrol report of an operation week opens a new thread here'],['training','Training reports forum','The training report of a PDT week opens a new thread here'],['loa','LOA forum','Night prep, LOAs reads it in the desktop app, per flight and night. Several forums (e.g. one per flight): separate with commas']].map(([k,t,m])=>`<div class="row" style="grid-template-columns:minmax(0,1fr) minmax(0,1.2fr)"><label for="forum-${k}"><span class="t">${t}</span><span class="meta">${m}. The number in the forum link, e.g. forum-30.html is 30</span></label><input type="text" inputmode="numeric" id="forum-${k}" data-forum="${k}" value="${esc(forumFid(k))}" placeholder="Forum number" ${canEdit('setting','forum|'+k)?'':'disabled'}></div>`).join('')}
      <div class="row" style="grid-template-columns:minmax(0,1fr) minmax(0,1.2fr)"><label for="cefo-def"><span class="t">Default CEFO link</span><span class="meta">Prefills the mission summary</span></label><input type="url" id="cefo-def" value="${esc(entry('setting','cefo')||'')}" placeholder="Link to the current CEFO" ${canEdit('setting','cefo')?'':'disabled'}></div>`:''}</div></section>
`:''}
${['662','ALIC'].some(k=>canEdit('setting','staff|'+k))?`  <section><div class="head"><h2>Staffing, 662 and ALIC</h2><span class="meta">Set by the squadron lead. Applies to nights not staffed yet</span></div>
    <div class="card list">${['662','ALIC'].filter(k=>canEdit('setting','staff|'+k)).map(k=>{const c=staffCfg(k),ed=canEdit('setting','staff|'+k)?'':'disabled';
      return `<div class="row" style="grid-template-columns:minmax(0,1fr) minmax(0,1.2fr)"><span><span class="t">${esc(unitTitle(k))}</span><span class="meta">${k==='ALIC'?'Each position has its own callsign. A second team gets 2 after it':`Further ${c.crew.toLowerCase()}s get -2, -3 after the callsign`}</span></span>
        <div class="fields g2" style="padding:0;border:0">${k==='ALIC'?`<label>JTAC callsign<input type="text" data-staffcfg="ALIC|jtac" value="${esc(c.roleCall.JTAC)}" ${ed}></label><label>FAC callsign<input type="text" data-staffcfg="ALIC|fac" value="${esc(c.roleCall.FAC)}" ${ed}></label>`:`<label>Callsign<input type="text" data-staffcfg="${k}|call" value="${esc(c.call(1))}" placeholder="Not set yet" ${ed}></label>`}<label>${c.crew}s per night<input type="number" min="1" max="4" data-staffcfg="${k}|crews" value="${c.crews}" ${ed}></label><label class="full">LR channel<input type="text" data-staffcfg="${k}|ch" value="${esc(c.ch(1))}" placeholder="None yet, leave empty" ${ed}></label></div></div>`}).join('')}</div></section>
`:''}
${scopes().has('all')?`  <section id="reminders"><div class="head"><h2>Reminders</h2><span class="meta">An overdue task goes to the first post above whoever does it; still open after the reminder time, to the next. Set by JAC HQ</span></div>
    <div class="card list">${REM_KINDS.map(([kk,l,o])=>{const c=remCfg(kk),ed=scopes().has('all');return `<div class="row" style="grid-template-columns:minmax(0,1fr) minmax(0,1.6fr)"><span><span class="t">${l}</span><span class="meta">Done by: ${o}</span></span>
      <span style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">${c.chain.map((p,i)=>`<span class="pill">${i+1}. ${p==='Squadron IC'?'Squadron IC/OC':p}${ed?` <button class="link" data-remdel="${kk}|${i}" aria-label="Remove">×</button>`:''}</span>`).join('→')}
        ${ed?`<select data-remadd="${kk}" aria-label="Add a post"><option value="">Add…</option>${REM_POSTS.filter(p=>!c.chain.includes(p)).map(p=>`<option value="${p}">${p==='Squadron IC'?'Squadron IC/OC':p}</option>`).join('')}</select>`:''}
        <label style="display:flex;gap:6px;align-items:center">every <input type="number" min="1" max="336" data-remwait="${kk}" value="${c.wait}" style="width:64px" ${ed?'':'disabled'}> h</label></span></div>`}).join('')}</div></section>`:''}
`:G==='access'?`  <section class="head" style="align-items:end;margin:0"><div><h2 style="font-size:20px;line-height:26px">Access by rank</h2><p class="sub">Each squadron HQ sets what its ranks can do. Ranks from SOP 9-7</p></div>
    <select id="roleunit" aria-label="Squadron">${[['18','No. 18 Squadron'],['662','No. 662 Squadron'],['ALIC','ALIC']].filter(o=>accessUnits().includes(o[0])).map(o=>`<option value="${o[0]}" ${o[0]===u?'selected':''}>${o[1]}</option>`).join('')}</select></section>
  <section><div class="card"><div class="tbl"><table class="matrix"><thead><tr><th></th><th colspan="2"></th><th colspan="5" class="grp">Night prep</th><th colspan="3"></th></tr><tr><th>Rank</th>${PERMS.map(p=>`<th>${p}</th>`).join('')}</tr></thead>
    <tbody>${RANKS[u].map((r,ri)=>`<tr><td>${esc(r)}</td>${PERMS.map((p,pi)=>{const lock=u==='18'&&CREW_ROW(r)&&pi>=2&&pi<=6&&pi!==5;
      return `<td><input type="checkbox" id="perm-${u}-${ri}-${pi}" aria-label="${esc(r)}, ${esc(p)}" data-perm="${ri}-${pi}" ${m[ri][pi]?'checked':''} ${canEdit('roles',u)&&!lock?'':'disabled'} ${lock?'title="Aircrew ranks can be given the MERT and reinsert part only"':''}></td>`}).join('')}</tr>`).join('')}</tbody></table></div>
    <div class="foot">Only the squadron HQ and JAC HQ can change this. MERT and reinsert ticked for SAcr or A/SAcr: they get that part of Night prep in their own flight</div></div></section>
  ${(()=>{const pr=posRanks(u),pos=Object.keys(pr),ed=canEdit('setting','posranks|'+u)?'':'disabled',seen=new Set(PEOPLE.filter(p=>baseSq(p)===SQ_OF[u==='18'?'18':u]).map(p=>p.rank).filter(Boolean)),rows=[...ALL_RANKS.filter(r=>seen.has(r)||Object.values(pr).some(a=>a.includes(r))),...[...seen].filter(r=>!ALL_RANKS.includes(r))];
    return `<section><div class="head"><h2>Positions by rank, ${esc(unitTitle(u==='18'?'18A':u).replace(/^\w+ Flight$/,'No. 18 Squadron'))}</h2><span class="meta">Who can be put in a position in the staffing, fill-ins too</span></div>
    <div class="card"><div class="tbl"><table class="matrix"><thead><tr><th>Rank</th>${pos.map(p=>`<th>${esc(p)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r=>`<tr><td>${esc(r)}</td>${pos.map(p=>`<td><input type="checkbox" aria-label="${esc(r)} as ${esc(p)}" data-posr="${esc(p)}|${esc(r)}" ${pr[p].includes(r)?'checked':''} ${ed}></td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <div class="foot">Set by the squadron HQ. Positions added by hand (Shadow, Medic, …) are open to everyone. Someone outside the ORBAT has no rank to check and can be put anywhere${u==='18'?'. Night IC and Night 2IC hold that post for their night only, for its admin':''}</div></div></section>`})()}`:`  <section><div class="head"><h2>Deployment cycle</h2><span class="meta">Week labels, op nights and deadlines come from here</span></div>
    <div class="card"><div class="tbl"><table><thead><tr><th>Type</th><th>Name</th><th>Weeks</th><th>Dates</th><th></th></tr></thead><tbody>
    ${bl.map((b,i)=>`<tr><td><select id="ck-${b.id}" data-cyc-kind="${i}" aria-label="Type" ${canEdit('cycle')?'':'disabled'}>${[['op','Operation'],['admin','Admin'],['pdt','PDT']].map(([k,l])=>`<option value="${k}" ${k===b.kind?'selected':''}>${l}</option>`).join('')}</select></td>
      <td><input type="text" id="cn-${b.id}" data-cyc-name="${i}" value="${esc(b.name)}" aria-label="Name" style="width:100%;min-width:140px" ${canEdit('cycle')?'':'disabled'}></td>
      <td><input type="number" id="cw-${b.id}" data-cyc-weeks="${i}" value="${b.weeks}" min="1" max="20" aria-label="Weeks" style="width:64px" ${canEdit('cycle')?'':'disabled'}></td>
      <td class="mono" style="white-space:nowrap">${shortDate(b.start)} – ${shortDate(b.end)}${wn?.b.id===b.id?' <span style="color:var(--accent-ink)">now</span>':''}</td>
      <td style="text-align:right;white-space:nowrap">${canEdit('cycle')?`<button class="link" data-cyc-ins="${i}">Add week after</button><button class="link" data-cyc-del="${i}" style="margin-left:16px">Remove</button>`:''}</td></tr>`).join('')}
    </tbody></table></div><div class="foot" style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><label for="anchor">Cycle starts Monday</label><input type="date" id="anchor" value="${CYCLE().anchor}" ${canEdit('cycle')?'':'disabled'}><span>To shift an admin week, change its weeks. Everything after it moves along</span></div></div></section>
  <section><div class="head"><h2>Data sources</h2><span class="meta">Read live in the background, refreshed every 10 minutes</span></div>
    <div class="card list">${Object.entries(SHEETS).map(([k,s])=>`<div class="row" style="grid-template-columns:minmax(0,1fr) auto"><span><span class="t">${esc(s.name)}</span><span class="meta">${D.errors[k]?'Could not be read':D[k]?`Read ${new Date(D.read).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}`:'Loading'}</span></span><span class="right"><a class="link" href="${sheetUrl(s)}" target="_blank" rel="noopener">Open</a></span></div>`).join('')}
      <div class="row" style="grid-template-columns:minmax(0,1fr)"><span><span class="t">Forum: attendance tracker, LOAs, patrol reports</span><span class="meta">${NATIVE?(NF.st?.loggedIn?`Read in the desktop app with your forum login (${esc(NF.st.name||'user '+NF.st.uid)})`:'Read in the desktop app once you log in to the forum there'):'Read in the desktop app with your own forum login'}</span></span></div>
      <div class="row" style="grid-template-columns:minmax(0,1fr)"><span><span class="t">Entries: staffing, checklists, settings</span><span class="meta">Stored on the cockpit server</span></span></div></div></section>
`}`}
