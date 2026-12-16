/* JAC Cockpit: Day / night, sign-in, the rules editor and "view as". */
'use strict';
/* ---------- day / night ---------- */
const curTheme=()=>document.documentElement.dataset.theme||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
function paintThemeBtn(){const b=document.getElementById('theme'),dark=curTheme()==='dark';b.textContent=dark?'☀':'☾';b.title=b.ariaLabel=dark?'Switch to day mode':'Switch to night mode'}
document.getElementById('theme').addEventListener('click',()=>{const t=curTheme()==='dark'?'light':'dark';document.documentElement.dataset.theme=t;try{localStorage.setItem('jac-theme',t)}catch(e){}paintThemeBtn()});
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change',paintThemeBtn);paintThemeBtn();
/* ---------- Rules: what the posts below you may do and must do ---------- */
const DENY_LABEL={submit:'Send entries to Google Forms',receipt:'Use the receipt tools',check:'Tick checklists and run checks',staffing:'Edit staffing',setting:'Change settings',roles:'Edit roles'};
const PAGE_LABEL={orbat:'ORBAT',admin:'Admin','admin.cycle':'Admin: deployment cycle','admin.nights':'Admin: op nights','admin.fillins':'Admin: fill-ins','admin.roster':'Admin: unit roster','admin.vehicles':'Admin: vehicle list','admin.presets':'Admin: RLC presets',prep:'Night prep',loa:'Night prep: LOAs',setup:'Setup'};
const EVERY_LABEL={night:'every op night',week:'every week',once:'once'};
function ruleTargets(){const top=realTop(),o=[],T={sq:3,fl:2,self:1},NAME={sq:'Squadron leads',fl:'Flight ICs',self:'Everyone else'},
  UNITS={sq:['No. 18','No. 662','ALIC'],fl:['No. 18','18A','18B','18C'],self:['No. 18','18A','18B','18C','No. 662','ALIC']};
  ['sq','fl','self'].forEach(t=>{if(top<=T[t])return;if(top>=4)o.push({key:t,label:`${NAME[t]}, everyone`});
    UNITS[t].filter(covers).forEach(u=>o.push({key:`${t}:${u}`,label:`${NAME[t]}, ${UNIT_TITLE[u]}`}))});return o}
function loadRules(key){state.rules={key,msg:'',busy:false,draft:JSON.parse(JSON.stringify({...EMPTYPOL(),...(entry('policy',key)||{})}))}}
function renderRules(){const tg=ruleTargets();
  if(!tg.length)return pageHead('Rules','There is no post below yours to set rules for');
  if(!state.rules||!tg.some(t=>t.key===state.rules.key))loadRules(tg[0].key);
  const R=state.rules,p=R.draft,ai=realTop()>=3;
  const ck=(attr,val,on,label)=>`<label class="chk"><input type="checkbox" ${attr}="${val}" ${on?'checked':''}> ${esc(label)}</label>`;
  const intSel=v=>`<option value="">No form or sheet</option>${p.integrations.map(i=>`<option value="${esc(i.id)}" ${i.id===v?'selected':''}>${esc(i.title)}</option>`).join('')}`;
  return `${pageHead('Rules','Set what the posts below you may do and must do. The interface of each post is built from this',
    `<label class="rules-for">Rules for<select id="rules-target">${tg.map(t=>`<option value="${esc(t.key)}" ${t.key===R.key?'selected':''}>${esc(t.label)}</option>`).join('')}</select></label>`)}
  ${ai?`<section>${secHead('Describe it','<span class="meta">The assistant drafts the rules below, nothing is saved until you press Save</span>')}
    <div class="card fields" style="border-top:0"><textarea id="pol-text" rows="4" placeholder="Example: Flight ICs must fill in the casualty form after every op night: https://docs.google.com/forms/… and may no longer edit roles. Hide LOA check."></textarea>
    <div class="acts" style="display:flex;gap:8px;align-items:center"><button class="btn primary" data-pol-draft ${R.busy?'disabled':''}>${R.busy?'Thinking':'Draft rules'}</button><span class="meta">${esc(R.msg||'')}</span></div></div></section>`:''}
  <section>${secHead('They may','<span class="meta">Untick to take a right away</span>')}
    <div class="card fields g2" style="border-top:0">${Object.entries(DENY_LABEL).map(([k,l])=>ck('data-pol-allow',k,!p.deny.includes(k),l)).join('')}</div>
  </section><section>${secHead('They see','<span class="meta">Pages and sections of the Admin page. Without a rule, only leads see the cycle and only JAC HQ the roster</span>')}
    <div class="card fields g2" style="border-top:0">${Object.entries(PAGE_LABEL).map(([k,l])=>ck('data-pol-see',k,!p.hide.includes(k),l)).join('')}</div>
    <div class="card fields" style="border-top:0"><label>Message at the top of their pages<input type="text" data-pol-note value="${esc(p.note)}" maxlength="300"></label></div></section>
  <section>${secHead('Forms and sheets','<span class="meta">Forms can be filled in from the cockpit, sheets are opened</span>')}
    <div class="card list">${p.integrations.map((i,n)=>`<div class="row" style="grid-template-columns:70px minmax(0,1fr) auto"><span class="st ${i.kind==='form'?'ok':'open'}">${i.kind}</span>
      <span style="min-width:0"><input type="text" data-pol-int="${n}" value="${esc(i.title)}" aria-label="Title"><span class="meta">${i.schema?`${i.schema.fields.length} fields, filled in here`:'Opens as a link'} · <a class="link" href="${esc(i.url)}" target="_blank" rel="noopener">open</a></span></span>
      <button class="link" data-pol-del="int|${n}">Remove</button></div>`).join('')||'<p class="empty" style="margin:0">None yet</p>'}</div>
    <div class="card fields" style="border-top:0;margin-top:8px"><label>Add a Google Form or Sheet by link<input type="url" id="pol-url" placeholder="https://docs.google.com/…"></label><div><button class="btn" data-pol-addint>Add</button></div></div></section>
  <section>${secHead('Tasks','<span class="meta">They show up in Needs you on the Admin page</span>')}
    ${p.tasks.map((t,n)=>`<div class="card fields g2" style="border-top:0;margin-bottom:8px">
      <label class="full">Task<input type="text" data-pol-task="${n}|title" value="${esc(t.title)}" maxlength="100"></label>
      <label class="full">Details<input type="text" data-pol-task="${n}|note" value="${esc(t.note)}" maxlength="300"></label>
      <label>Form or sheet<select data-pol-task="${n}|integration">${intSel(t.integration)}</select></label>
      <label>Or a link<input type="url" data-pol-task="${n}|url" value="${esc(t.url)}"></label>
      <label>How often<select data-pol-task="${n}|every">${Object.entries(EVERY_LABEL).map(([k,l])=>`<option value="${k}" ${t.every===k?'selected':''}>${l}</option>`).join('')}</select></label>
      ${ck('data-pol-task',n+'|required',t.required,'Required')}
      <div><button class="link" data-pol-del="task|${n}">Remove task</button></div></div>`).join('')}
    <div><button class="btn" data-pol-addtask>Add a task</button></div></section>
  <section class="acts" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" data-pol-save>Save rules</button><button class="btn" data-pol-preview>Preview as them (saved rules)</button></section>`}
function openCForm(id){const it=pol().integrations.find(i=>i.id===id&&i.schema);if(!it)return;
  const f=it.schema.fields.map(x=>x.type==='choice'?`<label>${esc(x.label)}<select name="${x.key}" ${x.required?'required':''}><option value="">Choose</option>${x.options.map(o=>`<option>${esc(o)}</option>`).join('')}</select></label>`
    :`<label>${esc(x.label)}<input name="${x.key}" type="${x.type==='date'?'date':'text'}" ${x.required?'required':''} maxlength="400"></label>`).join('');
  const dlg=$('#dlg');dlg.innerHTML=`<form method="dialog" id="sendf" data-kind="cform" data-iid="${esc(id)}"><h2>${esc(it.title)}</h2><p class="note-line">Sent to the Google Form</p>${f}<p class="err" id="senderr" hidden></p><div class="acts"><button type="button" class="btn" data-dlg-close>Cancel</button><button class="btn primary" id="sendgo">Send</button></div></form>`;dlg.showModal()}
async function doCForm(form){const it=pol().integrations.find(i=>i.id===form.dataset.iid),fd=Object.fromEntries(new FormData(form)),btn=$('#sendgo'),err=$('#senderr');
  if(state.viewAs){err.textContent='Preview only';err.hidden=false;return}
  if(!confirm(`Send to "${it.title}"?\n\n${it.schema.fields.map(x=>`${x.label}: ${fd[x.key]||'-'}`).join('\n')}`))return;
  btn.disabled=true;err.hidden=true;
  try{const r=await sendJSON('/api/integration/submit',{id:it.id,values:fd});
    if(!r.ok){const j=await r.json().catch(()=>({}));throw new Error(j.detail||r.status)}
    $('#dlg').close();toast('Sent')}catch(e){err.textContent='Not sent: '+e.message;err.hidden=false;btn.disabled=false}}
async function rulesAction(d,b){const R=state.rules,p=R?.draft;
  if('polAddtask'in d){p.tasks.push({id:'t'+Date.now().toString(36).slice(-5),title:'',note:'',integration:'',url:'',every:'week',required:true});route(true);return true}
  if(d.polDel){const[k,n]=d.polDel.split('|');if(k==='task')p.tasks.splice(+n,1);else{const id=p.integrations[+n].id;p.integrations.splice(+n,1);p.tasks.forEach(t=>{if(t.integration===id)t.integration=''})}route(true);return true}
  if('polAddint'in d){const url=($('#pol-url').value||'').trim();if(!url)return true;b.disabled=true;
    try{if(/docs\.google\.com\/spreadsheets\//.test(url))p.integrations.push({id:'i'+Date.now().toString(36).slice(-5),kind:'sheet',title:'Sheet',url});
      else{const r=await sendJSON('/api/integration/inspect',{url});const j=await r.json().catch(()=>({}));
        if(!r.ok)throw new Error(j.detail||r.status);p.integrations.push({id:'i'+Date.now().toString(36).slice(-5),kind:'form',title:j.title||'Form',url:j.url,schema:j.schema});
        if(j.unsupported.length)toast(`Not supported here, skipped: ${j.unsupported.join(', ')}`)}
      route(true)}catch(e){toast(e.message)}b.disabled=false;return true}
  if('polSave'in d){b.disabled=true;if(await saveEntry('policy',R.key,p)){toast('Rules saved');loadRules(R.key);route(true)}b.disabled=false;return true}
  if('polPreview'in d){const[t,u]=R.key.split(':');await setViewAs(asOption(t,u||''));return true}
  if('polDraft'in d){const text=($('#pol-text').value||'').trim();if(!text)return true;R.busy=true;R.msg='';route(true);
    try{const r=await sendJSON('/api/policy/draft',{text,current:p});const j=await r.json().catch(()=>({}));
      if(!r.ok)throw new Error(j.detail||r.status);R.draft=j;R.msg='Draft ready. Check it below, then save'}catch(e){R.msg=e.message}R.busy=false;route(true);return true}
  return false}
function renderAcct(){const el=$('#acct');if(MODE!=='server'){el.innerHTML=SERVER_URL?`<a class="btn" href="${esc(SERVER_URL)}">Sign in</a>`:'';return}
  if(!ME){el.innerHTML='<a class="btn primary" href="#admin">Sign in</a>';return}
  const title=(ME.roles||[]).find(r=>r.scope!=='self')?.title||(ME.roles||[])[0]?.title||'',name=myName()||ME.name||ME.email,vo=viewOptions(),open=state.pop;
  const va=vo.length?`<button class="pillbtn ${state.viewAs?'on':''}" data-pop="va" aria-haspopup="true" aria-expanded="${open==='va'}" title="View as: ${esc(state.viewAs?.label||'My view')}"><span class="lbl">${esc(state.viewAs?.label||'My view')}</span><span class="car">▾</span></button>`:'';
  const me=`<button class="pillbtn me" data-pop="me" aria-haspopup="true" aria-expanded="${open==='me'}" title="${esc(name)}"><span class="lbl">${esc(name)}</span><span class="car">▾</span></button>`;
  const pop=open==='va'&&vo.length?`<div class="pop" role="menu"><div class="head">View as</div><button class="opt" role="menuitemradio" aria-checked="${!state.viewAs}" data-va="">My view</button>${vo.map((o,i)=>`<button class="opt" role="menuitemradio" aria-checked="${state.viewAs?.label===o.label}" data-va="${i}">${esc(o.label)}</button>`).join('')}</div>`
    :open==='me'?`<div class="pop" role="menu"><div class="pwho"><b>${esc(name)}</b>${title?`<span class="meta">${esc(title)}</span>`:''}${ME.email?`<span class="meta">${esc(ME.email)}</span>`:''}</div>
      ${(ME.roles||[]).length>1?`<div class="sep"></div><div class="head">Posts</div>${ME.roles.map(r=>`<div class="meta" style="padding:2px 10px">${esc(r.title)}</div>`).join('')}`:''}
      ${NATIVE?`<div class="sep"></div><button class="opt" role="menuitem" data-nfopen>Forum window${NF.st?.loggedIn?` <span class="meta">${esc(NF.st.name||'logged in')}</span>`:' <span class="meta">not logged in</span>'}</button>`:''}
      <div class="sep"></div><button class="opt" role="menuitem" data-logout>Sign out</button></div>`:'';
  el.innerHTML=va+me+pop}
// pop-overs in the header close on a click elsewhere or Escape
document.addEventListener('click',e=>{const b=e.target.closest('[data-pop],[data-va]');
  if(b?.dataset.pop!=null){state.pop=state.pop===b.dataset.pop?null:b.dataset.pop;renderAcct();return}
  if(b?.dataset.va!=null){const v=b.dataset.va;state.pop=null;setViewAs(v===''?null:viewOptions()[+v]);renderAcct();return}
  if(state.pop&&!e.target.closest('.pop')){state.pop=null;renderAcct()}},true);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&state.pop){state.pop=null;renderAcct()}});
/* Loading: a bar under the header while anything is read, so a click that waits on the server shows that it does */
const busy=(()=>{let n=0;return d=>{n=Math.max(0,n+d);const b=document.getElementById('loadbar');if(b)b.hidden=!n}})();
/* ---------- "view as": what a lower post sees, from the rules above it ---------- */
const UNIT_TITLE={'18A':'Alpha Flight','18B':'Bravo Flight','18C':'Charlie Flight','No. 18':'No. 18','No. 662':'No. 662','ALIC':'ALIC'};
function asOption(tier,unit){const sq=unit&&!unit.startsWith('18')?unit:'No. 18',fl=unit&&unit.startsWith('18')?unit:'18A';
  if(tier==='sq')return{tier,label:`${UNIT_TITLE[sq]} Squadron IC`,scopes:['sq:'+sq],units:[sq]};
  if(tier==='fl')return{tier,label:`${UNIT_TITLE[fl]} IC`,scopes:['fl:'+fl],units:[fl,'No. 18'],post:'Flight IC'};
  if(tier==='fl2')return{tier,label:`${UNIT_TITLE[fl]} 2IC`,scopes:['fl:'+fl],units:[fl,'No. 18'],post:'Flight 2IC'};
  if(tier==='jtac')return{tier,label:'ALIC JTAC of the night',scopes:['night:ALIC'],units:['ALIC']};
  if(tier==='cpg')return{tier,label:'662 Night IC (CPG of the night)',scopes:['night:662'],units:['No. 662']};
  return{tier,label:`Aircrew, ${UNIT_TITLE[unit||'No. 18']}`,scopes:unit&&unit.startsWith('18')?['crew:'+unit]:['self'],units:unit?(unit.startsWith('18')?[unit,'No. 18']:[unit]):['No. 18']}}
function viewOptions(){if(!isMember()||realTop()<2)return[];const top=realTop(),o=[];
  if(top>=4)['No. 18','No. 662','ALIC'].forEach(u=>o.push(asOption('sq',u)));
  if(top>=3)['18A','18B','18C'].filter(covers).forEach(u=>{o.push(asOption('fl',u));o.push(asOption('fl2',u))});
  if(top>=3&&covers('No. 662'))o.push(asOption('cpg','662'));
  if(top>=3&&covers('ALIC'))o.push(asOption('jtac','ALIC'));
  ['18A','18B','18C','No. 662','ALIC'].filter(covers).forEach(u=>o.push(asOption('self',u)));return o}
async function setViewAs(o){if(!o){state.viewAs=null;state.viewPol=null;renderAcct();route();return}
  const r=await fetch(`/api/policy/preview?tier=${o.tier==='fl2'?'fl':['jtac','cpg'].includes(o.tier)?'self':o.tier}&units=${encodeURIComponent(o.units.join(','))}`);
  if(!r.ok){toast('Could not load that view');return}
  state.viewPol=await r.json();state.viewAs=o;renderAcct();route()}
const viewBanner=()=>state.viewAs?`<div class="banner viewing">Viewing as <b>${esc(state.viewAs.label)}</b>. This is a preview, nothing you do here is saved or sent <button class="link" data-viewexit>Back to my view</button></div>`:(pol().note&&isMember()?`<div class="banner">${esc(pol().note)}</div>`:'');
function renderGate(k){const what=VIEWS[k][0];
  if(MODE!=='server')return `<section><h1>${esc(what)}</h1><p class="sub">The ORBAT is public. ${esc(what)} needs a JAC sign-in</p></section>
    <div class="banner">${SERVER_URL?`Sign in on the cockpit server: <a class="link" href="${esc(SERVER_URL)}#${k}">${esc(SERVER_URL.replace(/^https?:\/\//,''))}</a>`:'The cockpit server is not set up yet'}</div>`;
  const g=!!ME,link=state.link;
  return `<section><h1>Sign in</h1><p class="sub">The ORBAT is public. Admin, Night prep and Setup show what your post in the JAC ORBAT allows</p></section>
  ${nfGateCard(g)}
  <section class="gate">
    <div class="card ${g?'off':''}"><span class="stepn">Step 1</span><h2>Google</h2><p class="note-line" style="margin:0">Identifies you on this device. The session stays for 30 days</p>
      ${g?`<p style="margin:0">Signed in as ${esc(ME.email)}</p>`:'<div id="gbtn"></div><p class="err" id="gerr" hidden></p>'}</div>
    <div class="card ${g?'':'off'}"><span class="stepn">Step 2, once</span><h2>Link your forum profile</h2>
      <p class="note-line" style="margin:0">No forum password. You put a one-time code into your forum signature, the cockpit checks your public profile</p>
      ${!g?'':!link?`<form id="link-start"><label>Who are you in the JAC ORBAT<input type="text" id="link-name" list="orbat-names" autocomplete="off" placeholder="Rank and name" required></label>
        <datalist id="orbat-names">${PEOPLE.filter((p,i,a)=>p.uid&&a.findIndex(x=>x.uid===p.uid)===i).map(p=>`<option value="${esc(pname(p))}">`).join('')}</datalist>
        <button class="btn primary" type="submit">Get my code</button><p class="err" id="lerr" hidden></p></form>`
      :`<p style="margin:0">Your code</p><p class="mono" style="font-size:20px;line-height:24px;margin:0;color:var(--fg)">${esc(link.code)}</p>
        <ol style="margin:0;padding-left:20px;display:grid;gap:4px;color:var(--fg2)"><li><a class="link" href="${esc(link.editsig)}" target="_blank" rel="noopener">Open your forum signature</a></li><li>Add the code anywhere and save</li><li>Check here. You can remove the code afterwards</li></ol>
        <div style="display:flex;gap:12px;align-items:center"><button class="btn primary" data-linkcheck>Check</button><button class="link" data-linkreset>Pick someone else</button></div><p class="err" id="lerr" hidden></p>`}
    </div></section>`}
let gisLoaded=false;
async function mountGoogle(){const el=$('#gbtn');if(!el)return;
  const cfg=await fetch('/api/config').then(r=>r.json()).catch(()=>({}));if(!cfg.google_client_id){el.outerHTML='<p class="err">Google sign-in is not configured on the server</p>';return}
  const go=()=>{google.accounts.id.initialize({client_id:cfg.google_client_id,callback:async res=>{const r=await sendJSON('/auth/google',{credential:res.credential});
      if(!r.ok){const e=$('#gerr');if(e){e.hidden=false;e.textContent='Google sign-in failed'}return}ME=await r.json();afterSignIn()}});
    google.accounts.id.renderButton(el,{theme:'outline',size:'large',text:'signin_with'})};
  if(gisLoaded&&window.google)return go();const s=document.createElement('script');s.src='https://accounts.google.com/gsi/client';s.async=true;s.onload=()=>{gisLoaded=true;go()};document.head.appendChild(s)}
function afterSignIn(){renderAcct();if(isMember()){state.link=null;loadAll()}route()}
