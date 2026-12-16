/* JAC Cockpit: Router, page-wide events and start. */
'use strict';
/* ---------- router and events ---------- */
/* The views, each [tab label, render(sub)]; their renderers live in the files loaded before this one */
const VIEWS={orbat:['ORBAT',renderOrbat],admin:['Admin',renderAdmin],prep:['Night prep',renderPrep],cefo:['CEFO',renderCefo],stores:['Stores',renderStores],adverts:['Advertising',renderAdverts],setup:['Setup',renderSetup]};
document.getElementById('sync').addEventListener('click',()=>loadAll(true));
const OPEN_VIEWS=new Set(['orbat','cefo','stores']);
function route(soft){let[k,sub]=location.hash.slice(1).split('-');if(!VIEWS[k]||!shownViews().some(v=>v[0]===k))k='orbat';state.view=k;
  const y=window.scrollY,active=document.activeElement?.id;renderTabs(k);
  $('#view').innerHTML=viewBanner()+(OPEN_VIEWS.has(k)||isMember()?VIEWS[k][1](sub):renderGate(k));renderSheet();
  if(!OPEN_VIEWS.has(k)&&!isMember()&&MODE==='server'&&!ME)mountGoogle();
  if(soft){window.scrollTo(0,y);if(active){const el=document.getElementById(active);if(el){el.focus();if(el.setSelectionRange&&el.type==='text'){const n=el.value.length;try{el.setSelectionRange(n,n)}catch(e){}}}}}}
window.addEventListener('hashchange',()=>{state.open=null;state.course=null;route();window.scrollTo(0,0)});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&(state.open||state.course)){const id=state.open;state.open=null;state.course=null;renderSheet();document.querySelector(`[data-person="${id}"]`)?.focus()}});
function draftFor(){const d=state.night,u=staffUnitFor(d),key=d+'|'+u;if(state.draft?.key!==key)state.draft={key,st:JSON.parse(JSON.stringify(currentStaffing(d,u)))};return state.draft.st}
/* Autosave: every change is written to this device at once and to the server shortly after typing stops */
function staffChanged(rerender){const st=draftFor(),key=state.draft.key;st.savedAt=new Date().toISOString();store(draftKey(key),st);
  const d=state.night,u=staffUnitFor(d),ms=$('#ms');if(ms)ms.value=missionSummary(d,u,st);
  state.saveMsg='Saving…';const ss=$('#save-state');if(ss)ss.textContent=state.saveMsg;
  clearTimeout(staffChanged.t);staffChanged.t=setTimeout(async()=>{const ok=await saveEntry('staffing',key,st);
    state.saveMsg=ok?`Saved ${new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}`:'Saved on this device only';const s2=$('#save-state');if(s2)s2.textContent=state.saveMsg},800);
  if(rerender)route(true)}
document.addEventListener('submit',e=>{if(e.target.id==='sendf'){e.preventDefault();doSend(e.target)}});
/* Copying the mission summary for Discord marks the staffing as posted: saved at once, and ticked in the checklist */
async function postSummary(){const d=state.night,u=staffUnitFor(d),st=draftFor(),key=state.draft.key,col=colOf(u);
  clearTimeout(staffChanged.t);st.postedAt=st.savedAt=new Date().toISOString();store(draftKey(key),st);
  const ok=await saveEntry('staffing',key,JSON.parse(JSON.stringify(st)));state.saveMsg=ok?`Saved ${new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}`:'Saved on this device only';
  if(!canEdit('check',d))return;const c=JSON.parse(JSON.stringify(entry('check',d)||{}));c[col]=checkMap(c,col);
  (CHECKS[col]||[]).filter(t=>AUTO_CHECKS.has(t)).forEach(t=>c[col][t]=true);await saveEntry('check',d,c)}
// Staffing buttons keep the focus in the name field: otherwise its change event re-renders the page between mousedown and click
document.addEventListener('mousedown',e=>{if(e.target.closest('[data-postsummary],[data-addslot],[data-delslot],[data-addcrew],[data-delcrew],[data-staffunit],[data-copyprev]')&&document.activeElement?.matches?.('[data-who],[data-role]'))e.preventDefault()});
document.addEventListener('submit',async e=>{if(e.target.id!=='link-start')return;e.preventDefault();
  const v=$('#link-name').value.trim(),p=PEOPLE.find(x=>pname(x)===v||x.name===v),err=$('#lerr');
  if(!p?.uid){err.hidden=false;err.textContent='Pick your name from the list';return}
  const r=await sendJSON('/auth/forum/start',{uid:p.uid});
  const j=await r.json().catch(()=>({}));if(!r.ok){err.hidden=false;err.textContent=j.detail||'Could not start';return}state.link=j;route()});
document.addEventListener('click',async e=>{
  const g=e.target.closest('[data-gonight]');if(g){state.night=g.dataset.gonight;return}
  const b=e.target.closest('button,.scrim');if(!b)return;const d=b.dataset;
  if('logout'in d){await fetch('/auth/logout',{method:'POST'});ME=null;ENTRY_LIST=[];adReset();['ua','roster','rosterAll','logi','reinsert','fillin','receipt','limits'].forEach(k=>D[k]=null);store('jac-cache-v1',{orbat:D.orbat,read:D.read});renderAcct();route();return}
  if('linkcheck'in d){const r=await fetch('/auth/forum/check',{method:'POST'});const j=await r.json().catch(()=>({}));
    if(!r.ok){const err=$('#lerr');err.hidden=false;err.textContent=j.detail||'Not found yet';return}ME=j;if(!ME.member)toast('Linked, but you are not in the JAC ORBAT');afterSignIn();return}
  if('linkreset'in d){state.link=null;route();return}
  if(d.person){state.open=d.person;state.course=null;renderSheet();return}
  if('close'in d){const id=state.open;state.open=null;state.course=null;renderSheet();document.querySelector(`[data-person="${id}"]`)?.focus();return}
  if(d.filter){state.filter=d.filter;route();return}
  if(d.oview){state.oview=d.oview;route();return}
  if(d.send){openSend(d.send,JSON.parse(JSON.stringify(PRE[+d.pre]||{})));return}
  if('dlgClose' in d){$('#dlg').close();return}
  if(d.scroll){document.getElementById(d.scroll)?.scrollIntoView({behavior:'smooth',block:'start'});return}
  if(d.promote){toast('Post the promotion in the forum Admin Centre');return}
  if('coursepost'in d){const t=$('#course-post');try{await navigator.clipboard.writeText(t.value);toast('Copied')}catch(err){t.focus();t.select();toast('Selected, press Ctrl+C')}return}
  if('more'in d){state.showAll=!state.showAll;route(true);return}
  if(d.staffunit){state.staffUnit=d.staffunit;state.draft=null;state.saveMsg='';route(true);return}
  if('postsummary'in d){if(!draftFor().crews.some(c=>c.slots.some(x=>x.who))){toast('Add the crew first. An empty staffing is not ticked');return}const ms=$('#ms');try{await navigator.clipboard.writeText(ms.value);toast('Copied. Staffing ticked in the checklist')}catch(err){ms.focus();ms.select();toast('Selected, press Ctrl+C. Staffing ticked in the checklist')}
    await postSummary();route(true);return}
  if(d.course){state.course=d.course;state.open=null;renderSheet();if(d.coursego==='post'){const t=$('#course-post');t?.closest('div')?.scrollIntoView({block:'start'});document.querySelector('[data-cp="date"]')?.focus({preventScroll:true})}return}
  if(d.night){state.night=d.night;state.draft=null;state.saveMsg='';state.rc=null;state.rcStep=0;route();return}
  if(d.copyprev){const st=JSON.parse(JSON.stringify(entry('staffing',d.copyprev)));const{postedAt,...rest}=st;state.draft={key:state.night+'|'+staffUnitFor(state.night),st:{...rest,warno:'',opo:'',notes:''}};staffChanged(true);return}
  if('addcrew'in d){const st=draftFor();st.crews.push(newCrew(st.crews.length+1,staffUnitFor(state.night)));staffChanged(true);return}
  if('delcrew'in d){draftFor().crews.pop();staffChanged(true);return}
  if(d.addslot!==undefined){draftFor().crews[+d.addslot].slots.push({role:staffCfg(staffUnitFor(state.night)).extra[0],who:''});staffChanged(true);return}
  if(d.delslot){const[ci,si]=d.delslot.split('|').map(Number);draftFor().crews[ci].slots.splice(si,1);staffChanged(true);return}
  if('viewexit'in d){setViewAs(null);return}
  if(d.cform){openCForm(d.cform);return}
  if(state.view==='rules'&&await rulesAction(d,b))return;
  if(d.casgo){const[c0,date]=d.casgo.split('|'),row=b.closest('[data-cas]'),v=k=>row.querySelector(`[data-casf=${k}]`).value,call=c0==='other'?v('call'):c0;if(!call){toast('Choose a callsign');return}
    if(state.viewAs){toast('Preview only, nothing is sent');return}
    if(v('reinserts')===''||v('extracted')===''){toast('Fill in both numbers');return}
    const fd={date,call,reinserts:v('reinserts'),extracted:v('extracted'),day:DAYNAME(date)};
    if(!confirm(`Send to the Extracted Casualties Report form?\n\n${date} (${fd.day}), ${call}\nReinserts: ${fd.reinserts}, extracted casualties: ${fd.extracted}`))return;
    b.disabled=true;try{const r=await sendJSON('/api/submit/casualty',fd);
      if(!r.ok){const j=await r.json().catch(()=>({}));throw new Error(j.detail||r.status)}sentLocally('casualty',fd);toast('Sent. Checking the sheet');setTimeout(loadAll,4000)}catch(e){toast('Not sent: '+e.message);b.disabled=false}return}
  if(d.gotoprep){const[nd,sub]=d.gotoprep.split('|');state.night=nd;state.rc=null;state.rcStep=0;location.hash='#prep-'+sub;return}
  if('arch'in d){state.showArch=!state.showArch;route(true);return}
  if('rcnew'in d){const o=d.rcnew?(D.logi||[]).find(x=>x.ref===d.rcnew):null;state.rc=receiptFrom(o||null);state.rcStep=1;route(true);return}
  if('rcback'in d){state.rcStep=0;route(true);return}
  if('rcedit'in d){state.rcStep=1;route(true);return}
  if('rcmake'in d){const r=state.rc;if(!r.ref||!r.consignee||!r.grid){toast('Reference, consignee and grid are needed');return}
    b.disabled=true;await document.fonts?.load('700 20px Inconsolata');await document.fonts?.load('400 20px Inconsolata');r.img='';r.hostErr='';
    if(canSubmit()){const blob=await new Promise(ok=>drawReceipt(r,1.5).toBlob(ok,'image/webp',.92));
      try{const res=await fetch('/api/receipt',{method:'POST',headers:{'Content-Type':blob.type},body:blob});const j=await res.json().catch(()=>({}));if(!res.ok)throw new Error(j.detail||res.status);r.img=location.origin+j.path}catch(e){r.hostErr='Hosting failed: '+e.message}}
    else r.hostErr='Hosting is not allowed for your post';
    state.rcStep=2;route(true);return}
  if(d.copytext){try{await navigator.clipboard.writeText(d.copytext);toast('Copied')}catch(err){toast('Copy failed')}return}
  if(d.copy){const t=document.getElementById(d.copy);try{await navigator.clipboard.writeText(t.value);toast('Copied')}catch(err){t.focus();t.select();toast('Selected, press Ctrl+C')}return}
  if(d.cycIns!==undefined){const c=JSON.parse(JSON.stringify(CYCLE()));c.blocks.splice(+d.cycIns+1,0,{id:'b'+Date.now(),kind:'admin',name:'Admin',weeks:1});await saveEntry('cycle','cycle',c);route(true);return}
  if(d.cycDel!==undefined){const c=JSON.parse(JSON.stringify(CYCLE()));if(c.blocks.length>1)c.blocks.splice(+d.cycDel,1);await saveEntry('cycle','cycle',c);route(true);return}
});
document.addEventListener('input',e=>{const el=e.target,d=el.dataset;
  if(d.polTask!==undefined){const[n,f]=d.polTask.split('|');state.rules.draft.tasks[+n][f]=el.type==='checkbox'?el.checked:el.value;return}
  if(d.polInt!==undefined){state.rules.draft.integrations[+d.polInt].title=el.value;return}
  if('polNote'in d){state.rules.draft.note=el.value;return}
  if(d.rc==='ref')state.rc.auto=false;
  if(d.rc==='flight'){state.rc.flight=el.value;const ns=nightsFor(el.value);if(!ns.includes(state.rc.eta)&&ns[0]){state.rc.eta=ns[0];$('#rc-eta').value=ns[0]}
    $('#rc-nights').innerHTML=ns.map(s=>`<option value="${s}" label="${dayLabel(s)} · ${esc(el.value)} Flight">`).join('')}
  if(d.rc){state.rc[d.rc]=el.value;updatePrev();const post=$('#rc-post');if(post)post.value=forumLine(state.rc);return}
  if(el.id==='rc-paste'){const f=parseRequest(el.value),k=Object.keys(f);if(k.length){Object.assign(state.rc,f);if(f.flight&&!f.eta)state.rc.eta=nightsFor(f.flight)[0]||state.rc.eta;state.rcPaste=el.value;state.rcMsg='Filled: '+k.join(', ');clearTimeout(state.pt);state.pt=setTimeout(()=>{route(true);const p=document.getElementById('rc-paste');if(p)p.value=state.rcPaste;const m=document.getElementById('rc-pasted');if(m)m.textContent=state.rcMsg},400)}else{const m=document.getElementById('rc-pasted');if(m)m.textContent='Nothing recognised, fill in by hand'}return}
  if(el.id==='order-text'){state.orderText=el.value;clearTimeout(state.ot);state.ot=setTimeout(()=>route(true),400);return}
  if(['f-warno','f-opo','f-cefo','f-notes'].includes(el.id)){draftFor()[el.id.slice(2)]=el.value;staffChanged(false)}
  else if(d.who){const[ci,si]=d.who.split('|').map(Number),sl=draftFor().crews[ci].slots[si],ok=posOk(staffUnitFor(state.night),sl.role,el.value);el.classList.toggle('bad',!ok);if(ok||sl.who){sl.who=ok?el.value:'';staffChanged(false)}}
  else if(d.nic){const ok=posOk(staffUnitFor(state.night),d.nic==='ic'?'Night IC':'Night 2IC',el.value),st=draftFor();el.classList.toggle('bad',!ok);if(ok||st[d.nic]){st[d.nic]=ok?el.value:'';staffChanged(false)}}
  else if(d.role){const[ci,si]=d.role.split('|').map(Number);draftFor().crews[ci].slots[si].role=el.value;staffChanged(false)}
  else if(d.call!==undefined){draftFor().crews[+d.call].call=el.value;staffChanged(false)}
  else if(d.ch!==undefined){draftFor().crews[+d.ch].ch=el.value;staffChanged(false)}
  else if(d.cp){const c=state.course;if(!c)return;const all=store('jac-course-post')||{};all[c]={...(all[c]||{}),[d.cp]:el.value};store('jac-course-post',all);const t=$('#course-post');if(t)t.value=coursePost(c);
    const a=$('#course-open');if(a){const u=courseThreadUrl(c);if(u)a.href=u}const pb=document.querySelector('#sheet-root [data-nfpost]');if(pb)pb.outerHTML=nfPostBtn(forumFid('courses'),courseSubject(c),coursePost(c))}});
document.addEventListener('change',async e=>{const el=e.target,d=el.dataset;
  if(d.who||d.nic){const role=d.nic?(d.nic==='ic'?'Night IC':'Night 2IC'):draftFor().crews[+d.who.split('|')[0]].slots[+d.who.split('|')[1]].role,u=staffUnitFor(state.night);
    if(!posOk(u,role,el.value)){toast(`${el.value} (${rankOfName(el.value)||'no rank'}) may not be ${role}. Positions by rank in Setup`);el.value=''}route(true);return}
  if(d.role){route(true);return}   // show the fill-in note once a name is settled
  if(el.id==='rules-target'){loadRules(el.value);route(true);return}
  if(el.id==='viewas'){setViewAs(el.value===''?null:viewOptions()[+el.value]);return}
  if(d.polTask!==undefined){const[n,f]=d.polTask.split('|');state.rules.draft.tasks[+n][f]=el.type==='checkbox'?el.checked:el.value;return}
  if(d.polAllow){const dn=state.rules.draft.deny;if(el.checked)dn.splice(dn.indexOf(d.polAllow),1);else if(!dn.includes(d.polAllow))dn.push(d.polAllow);return}
  if(d.polSee){const h=state.rules.draft.hide;if(el.checked)h.splice(h.indexOf(d.polSee),1);else if(!h.includes(d.polSee))h.push(d.polSee);return}
  
  if(d.rc==='type'){const p=pkgOf(el.value);state.rc.dims=p?.dims||'N/A';state.rc.weight=suggestWeight(el.value,state.rc.ref||'x');route(true);return}
  if(d.done?.startsWith('ad-')){el.checked=false;adOpenPost(d.done.slice(3));return}   // an advert is done once it is logged
  if(d.done){el.checked?state.done.add(d.done):state.done.delete(d.done);saveDone();route(true)}
  else if(d.check){const i=d.check.indexOf('|'),key=d.check.slice(0,i),text=d.check.slice(i+1),c=JSON.parse(JSON.stringify(entry('check',state.night)||{}));c[key]=checkMap(c,key);c[key][text]=el.checked;if(await saveEntry('check',state.night,c))route(true);else el.checked=!el.checked}
  else if(d.remadd!==undefined||d.remwait!==undefined){const kk=d.remadd||d.remwait,all=entry('setting','reminders')||{},c=remCfg(kk);
    if(d.remadd){if(!el.value)return;c.chain=[...c.chain,el.value].sort((a,b)=>REM_LEVEL[a]-REM_LEVEL[b])}else c.wait=Math.max(1,+el.value||24);
    if(await saveEntry('setting','reminders',{...all,[kk]:c}))toast('Saved');route(true)}
  else if(d.sqduty){if(await saveEntry('setting','sqduty|'+d.sqduty,{...(entry('setting','sqduty|'+d.sqduty)||{}),ua:el.value}))toast('Saved');route(true)}
  else if(d.duty){const[f,k]=d.duty.split('|');if(await saveEntry('setting','duty|'+f,{...(entry('setting','duty|'+f)||{}),[k]:el.value}))toast('Saved');route(true)}
  else if(d.forum){const v=d.forum==='loa'?(el.value.match(/\d+/g)||[]).join(','):el.value.trim().replace(/\D/g,'');if(await saveEntry('setting','forum|'+d.forum,v))toast('Saved')}
  else if(d.staffcfg){const[k,f]=d.staffcfg.split('|'),cur={...(entry('setting','staff|'+k)||{call:staffCfg(k).call(1),crews:staffCfg(k).crews})};cur[f]=f==='crews'?Math.min(4,Math.max(1,+el.value||1)):el.value.trim();if(await saveEntry('setting','staff|'+k,cur))toast('Saved');route(true)}
  else if(el.id==='cefo-def'){if(await saveEntry('setting','cefo',el.value.trim()))toast('Saved')}
  else if(d.posr){const u=state.roleUnit,i=d.posr.indexOf('|'),pos=d.posr.slice(0,i),rk=d.posr.slice(i+1),m=JSON.parse(JSON.stringify(posRanks(u)));
    m[pos]=el.checked?[...new Set([...m[pos],rk])]:m[pos].filter(x=>x!==rk);if(!await saveEntry('setting','posranks|'+u,m))el.checked=!el.checked;else route(true)}
  else if(d.perm){const[r,p]=d.perm.split('-').map(Number),m=JSON.parse(JSON.stringify(roles(state.roleUnit)));m[r][p]=el.checked?1:0;if(!await saveEntry('roles',state.roleUnit,m))el.checked=!el.checked}
  else if(el.id==='course-pick'&&el.value){state.course=el.value;state.open=null;el.value='';renderSheet()}
  else if(el.id==='roleunit'){state.roleUnit=el.value;route(true)}
  else if(d.cycKind!==undefined||d.cycName!==undefined||d.cycWeeks!==undefined){const c=JSON.parse(JSON.stringify(CYCLE()));
    if(d.cycKind!==undefined){const b=c.blocks[+d.cycKind];b.kind=el.value;if(el.value!=='op')b.name=el.value==='pdt'?'PDT':'Admin'}
    if(d.cycName!==undefined)c.blocks[+d.cycName].name=el.value.trim()||'Unnamed';
    if(d.cycWeeks!==undefined)c.blocks[+d.cycWeeks].weeks=Math.min(20,Math.max(1,parseInt(el.value)||1));
    await saveEntry('cycle','cycle',c);route(true)}
  else if(el.id==='anchor'&&el.value){const x=mon(el.value);x.setUTCDate(x.getUTCDate()-((x.getUTCDay()+6)%7));const c=JSON.parse(JSON.stringify(CYCLE()));c.anchor=iso(x);await saveEntry('cycle','cycle',c);route(true)}
});

/* ---------- start: are we on the cockpit server? then cached data first, refresh in the background ---------- */
async function boot(){
  try{const r=await fetch('/api/me',{headers:{Accept:'application/json'}});
    if(r.status===200||r.status===401){const j=await r.json();MODE='server';ME=r.status===200?j:null}}catch(e){}
  const cached=store('jac-cache-v1');
  if(cached){if(!isMember())['ua','roster','rosterAll','logi','reinsert','receipt','limits'].forEach(k=>delete cached[k]);Object.assign(D,cached);applyData();setSync('busy',`Showing ${new Date(cached.read).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}, refreshing`)}
  renderAcct();route();loadAll();
}
boot();
setInterval(()=>{if(document.visibilityState==='visible')loadAll()},10*60*1000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&D.read&&Date.now()-new Date(D.read)>5*60*1000)loadAll()});
