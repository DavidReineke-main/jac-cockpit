/* JAC Cockpit: the desktop app. Run in the app (window.jacNative), the page uses the app's forum login: sign in with the
   forum alone or link a Google account without touching the signature by hand, post threads directly, and read the
   report and LOA forums with the member's own forum rights. In a browser nothing here shows. */
'use strict';
const NATIVE=window.jacNative||null;
const NF={st:null,loading:false,busy:'',err:'',th:{},thErr:{},thLoading:{},posts:{},posted:{}};
async function nfStatus(force){if(!NATIVE)return null;if(NF.st&&!force)return NF.st;if(NF.loading)return NF.st;NF.loading=true;
  try{NF.st=await NATIVE.forum.status()}catch(e){NF.st={loggedIn:false}}NF.loading=false;return NF.st}
const nfIn=()=>!!NF.st?.loggedIn;
const nfOpen=url=>NATIVE&&NATIVE.forum.open(url||'');
if(NATIVE){document.documentElement.classList.add('native');
  NATIVE.forum.onChange(async()=>{await nfStatus(true);NF.th={};NF.thErr={};if(typeof FEED!=='undefined')Object.keys(FEED).forEach(k=>delete FEED[k]);if(MODE==='server'){renderAcct();route(true)}});
  nfStatus().then(()=>{if(MODE==='server')route(true)})}

/* ---------- sign-in: the app puts a one-time code into the forum signature, the server checks it, the app takes it out ---------- */
async function nfSignIn(link){const st=await nfStatus(true);
  if(!st?.loggedIn){nfOpen(FORUM+'/member.php?action=login');NF.err='Log in to the forum in the Forum window, then press again';route(true);return}
  NF.busy=link?'Linking…':'Signing in…';NF.err='';route(true);
  try{const r=await sendJSON(link?'/auth/forum/start':'/auth/forum/signin/start',{uid:st.uid}),j=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(j.detail||'Could not start');
    await NATIVE.forum.putCode(j.code);
    let me=null,err=null;
    try{const c=await fetch(link?'/auth/forum/check':'/auth/forum/signin/check',{method:'POST'}),k=await c.json().catch(()=>({}));if(c.ok)me=k;else err=new Error(k.detail||'Not confirmed')}
    finally{await NATIVE.forum.restoreSignature().catch(()=>{})}
    if(err)throw err;
    NF.busy='';ME=me;if(!ME.member)toast('Signed in, but this forum profile is not in the JAC ORBAT');afterSignIn()}
  catch(e){NF.busy='';NF.err=e.message||String(e);route(true)}}
function nfGateCard(google){if(!NATIVE)return'';const st=NF.st;
  return `<section><div class="card fields" style="max-width:880px;padding:20px;gap:12px">
    <h2 style="margin:0">${google?'Link your forum profile with the app':'Sign in with the forum'}</h2>
    <p class="note-line" style="margin:0">${st?.loggedIn?`Logged in to the forum as <b>${esc(st.name||'user '+st.uid)}</b> in this app. `:'Log in to the forum once in the app\'s Forum window. '}The app puts a one-time code into your forum signature for a moment, the cockpit checks it, the app takes it out again${google?'':'. No Google account needed'}</p>
    <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">${st?.loggedIn?`<button class="btn primary" data-nfsignin="${google?'link':'in'}" ${NF.busy?'disabled':''}>${esc(NF.busy||(google?'Link automatically':'Sign in with the forum'))}</button>`:`<button class="btn primary" data-nfopen="${esc(FORUM+'/member.php?action=login')}">Log in to the forum</button>`}
      ${st?.loggedIn?'<button class="link" data-nfopen>Forum window</button>':''}</div>
    ${NF.err?`<p class="err" style="margin:0">${esc(NF.err)}</p>`:''}</div></section>`}

/* ---------- posting: a new thread straight from the cockpit (the app asks before it posts) ---------- */
function nfPostBtn(fid,subject,message){if(!NATIVE||!fid)return'';const id=hashStr(fid+'|'+subject);NF.posts[id]={fid,subject,message};
  const done=NF.posted[id];
  return done?`<a class="link" href="${esc(done)}" target="_blank" rel="noopener">Posted, open the thread</a>`
    :`<button class="btn" data-nfpost="${id}" ${nfIn()?'':'title="Log in to the forum in the Forum window first"'}>Post on the forum</button>`}
async function nfPost(id,btn){const p=NF.posts[id];if(!p)return;
  if(state.viewAs){toast('Preview only');return}
  if(!nfIn()){nfOpen(FORUM+'/member.php?action=login');toast('Log in to the forum first, then post');return}
  btn.disabled=true;btn.textContent='Posting…';
  try{const r=await NATIVE.forum.newThread(p.fid,p.subject,p.message);NF.posted[id]=r.url;NF.th={};toast('Posted on the forum')}
  catch(e){if(e.message!=='Cancelled')toast('Not posted: '+e.message,5000)}
  route(true)}

/* ---------- reading: the report and LOA forums, with the member's own forum rights ---------- */
const NF_READ=[['reports','Patrol reports'],['training','Training reports'],['loa','LOAs']];
async function nfThreads(fid){if(NF.thLoading[fid])return;NF.thLoading[fid]=true;
  try{NF.th[fid]=await NATIVE.forum.threads(fid);delete NF.thErr[fid]}catch(e){NF.thErr[fid]=e.message||String(e)}
  NF.thLoading[fid]=false;if(state.view==='admin')route(true)}
const reportSeen=(list,d,u)=>(list||[]).find(t=>{const s=t.title.toLowerCase();return s.includes(FLIGHT_NAME[u].toLowerCase())&&s.includes(shortDate(d).toLowerCase())});
function nfAdminForum(past){
  const tracker=`<a class="link" href="${LINKS.forumAttendance}" target="_blank" rel="noopener">Attendance tracker</a>`;
  if(!NATIVE)return `<p class="note-line" style="margin:8px 0 0">The forum attendance tracker and patrol reports are not read yet. <a class="link" href="${LINKS.forumAttendance}" target="_blank" rel="noopener">Check the forum</a></p>`;
  if(!nfIn())return `<p class="note-line" style="margin:8px 0 0">Log in to the forum in this app to see the patrol reports and LOAs here. <button class="link" data-nfopen="${esc(FORUM+'/member.php?action=login')}">Log in to the forum</button> · ${tracker}</p>`;
  const fids=NF_READ.flatMap(([k,l])=>String(forumFid(k)||'').split(/[,\s]+/).filter(f=>/^\d+$/.test(f)).map((f,i,a)=>[k,a.length>1?`${l} (forum ${f})`:l,f]));
  if(!fids.length)return `<p class="note-line" style="margin:8px 0 0">Set the report and LOA forums in Setup, Duties, to read them here. ${tracker}</p>`;
  fids.forEach(([,,f])=>{if(!NF.th[f]&&!NF.thErr[f]&&!NF.thLoading[f])setTimeout(()=>nfThreads(f),0)});
  const nights=past.filter(d=>FLIGHT_OF_DAY[WD(d)]).map(d=>{const u=FLIGHT_OF_DAY[WD(d)],pdt=weekOf(d)?.b.kind==='pdt',f=forumFid(pdt?'training':'reports'),list=f&&NF.th[f],t=list&&reportSeen(list,d,u);
    return `<div class="row" style="grid-template-columns:minmax(0,1fr) auto"><span><span class="t">${UNIT_LABEL[u]}, ${dayLabel(d)}</span><span class="meta">${pdt?'Training':'Patrol'} report</span></span>
      <span class="right">${!f?`<span class="meta">${pdt?'Training':'Patrol'} report forum not set</span>`:t?`<a class="link" href="${esc(t.url)}" target="_blank" rel="noopener">On the forum</a>`:list?'<span class="st open">Not found</span>':''}</span></div>`}).join('');
  return `<div class="head" style="margin-top:16px"><h3 style="margin:0">On the forum</h3><span class="meta">Read with your forum login in this app · ${tracker}</span></div>
    ${nights?`<div class="card list" style="margin-bottom:8px">${nights}</div>`:''}
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:8px">${fids.map(([k,l,f])=>`<div class="card" style="padding:12px 16px;display:grid;gap:6px;align-content:start;min-width:0;overflow-wrap:anywhere"><b>${esc(l)}</b>
      ${NF.thErr[f]?`<span class="err" style="font-size:13px">${esc(NF.thErr[f])}</span>`:!NF.th[f]?'<div class="skel" style="width:70%"></div>'
        :NF.th[f].slice(0,6).map(t=>`<a class="link" href="${esc(t.url)}" target="_blank" rel="noopener" style="display:block">${esc(t.title)}<span class="meta" style="display:block">${esc([t.author,t.last].filter(Boolean).join(' · '))}</span></a>`).join('')||'<span class="meta">No threads</span>'}</div>`).join('')}</div>`}

/* ---------- events ---------- */
document.addEventListener('click',e=>{if(!NATIVE)return;const b=e.target.closest('[data-nfsignin],[data-nfpost],[data-nfopen],[data-nfreload]');if(!b)return;const d=b.dataset;
  if(d.nfsignin){nfSignIn(d.nfsignin==='link');return}
  if(d.nfpost){nfPost(d.nfpost,b);return}
  if('nfopen'in d){state.pop=null;renderAcct();nfOpen(d.nfopen);return}
  if('nfreload'in d){NF.th={};NF.thErr={};route(true)}});
