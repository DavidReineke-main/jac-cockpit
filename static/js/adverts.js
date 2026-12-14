/* JAC Cockpit: Advertising: where and when the recruiting adverts are posted. Only its team sees it (/api/adverts). */
'use strict';
/* The server works out the schedule (server/adverts.py): per channel the next posts ("slots"), from its rhythm, its limit
   and what was logged. Drafts of the texts, channels and team stay here until saved, so a background refresh keeps them. */
const AD={d:null,draft:{},log:false};
const AD_ROLE={lead:'Lead: plans, posts, adds people',post:'Posts and gets reminders',view:'Views only'};
const AD_KIND={discord:'Discord',reddit:'Reddit',other:'Other'};
const AD_WD=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
function adReset(){AD.d=null;AD.draft={}}
const adOk=()=>isMember()&&!state.viewAs&&!!AD.d?.role;
const adLead=()=>AD.d?.role==='lead',adPoster=()=>['lead','post'].includes(AD.d?.role);
async function adLoad(){try{const r=await fetch('/api/adverts',{cache:'no-store'});if(!r.ok)throw new Error(r.status);const j=await r.json();
    if(JSON.stringify(j)!==JSON.stringify(AD.d)){AD.d=j;route(true)}}
  catch(e){if(AD.d?.role)toast('Could not refresh the advertising schedule')}}
/* one request; the answer is the new state. An error comes back as {error, status} */
async function adSend(url,body,method){try{const r=await sendJSON('/api/adverts/'+url,body,method),j=await r.json().catch(()=>({}));
    if(!r.ok)return{error:j.detail||'Could not save',status:r.status};AD.d=j;return{}}catch(e){return{error:'No connection, nothing saved'}}}

const adChan=id=>AD.d.channels.find(c=>c.id===id);
const adText=id=>AD.d.texts.find(t=>t.id===id)||null;
const adName=uid=>AD.d.team.find(p=>p.uid===uid)?.name||'';
const adPosters=()=>AD.d.team.filter(p=>p.role!=='view');
// the advert and the person of a slot: its own, else the channel's; someone who left the team counts as nobody
const adTextOf=(c,s)=>adText(s.ad)||adText(c.ad);
const adWhoOf=(c,s)=>[s.who,c.who].find(u=>u&&adPosters().some(p=>p.uid===u))||'';
const adEnd=d=>new Date(d+'T23:59:00Z');
const adFree=s=>s.free&&new Date(s.free)>NOW()?new Date(s.free):null;
const adRule=c=>c.limit?`${c.limit.n} post${c.limit.n>1?'s':''} in ${c.limit.days} days allowed`:'No limit, post any time';
const adRhythm=c=>c.off?'paused':c.weekdays?.length?`planned ${c.weekdays.map(d=>AD_WD[d]).join(', ')}`:`planned every ${c.every===1?'day':c.every+' days'}`;
const adPostsOf=id=>AD.d.posts.filter(p=>p.ch===id);

/* ---------- Needs you: a post shows up on its day and stays until it is logged ---------- */
function adTasks(){if(!adOk()||!adPoster())return[];const today=TODAY(),out=[];
  AD.d.channels.forEach(c=>{const s=c.slots[0];if(!s||s.date>today)return;const who=adWhoOf(c,s);if(who&&who!==AD.d.me)return;
    const x=adTextOf(c,s),f=adFree(s);
    out.push({u:'ME',mine:true,id:`ad-${c.id}`,title:`Post the advert in ${c.name}`,ctx:`Advertising · ${AD_KIND[c.kind]} · ${adRule(c)}`,
      how:`${x?`Advert: ${x.title}. `:''}${f?`The limit allows it from ${fmtAt(f)}. `:''}Press Posted once it is out, that starts the timer for the next one`,due:adEnd(s.date),act:'advert',ad:c})});
  return out}
function adTaskAct(c){const s=c.slots[0],x=s&&adTextOf(c,s);
  return `${x?.text?`<button class="link" data-adcopy="${esc(x.id)}">Copy text</button> `:''}${c.url?`<a class="link" href="${esc(c.url)}" target="_blank" rel="noopener">Open</a> `:''}<button class="btn" data-adpost="${esc(c.id)}">Posted</button>`}

/* ---------- the page ---------- */
function renderAdverts(sub){if(!adOk())return'';
  const tabs=[['','Schedule'],['texts','Adverts'],...(adLead()?[['channels','Channels'],['team','Team']]:[])],cur=tabs.some(t=>t[0]===(sub||''))?sub||'':'';
  const due=AD.d.channels.filter(c=>c.slots[0]&&c.slots[0].date<=TODAY()).length,next=AD.d.channels.flatMap(c=>c.slots[0]?[c.slots[0].date]:[]).sort()[0];
  const seg=`<div class="seg" role="tablist" aria-label="Advertising">${tabs.map(([k,l])=>`<button role="tab" aria-pressed="${k===cur}" data-adtab="${k}">${l}</button>`).join('')}</div>`;
  return pageHead('Advertising',due?`${due} to post now`:next?`Nothing due. Next post ${dayLabel(next)}`:'Nothing planned',seg)+({texts:adTexts,channels:adChannels,team:adTeam}[cur]||adSchedule)()}

function adSchedule(){const today=TODAY(),chans=AD.d.channels,lead=adLead();
  if(!chans.length)return `<p class="empty">No channels yet${lead?'. Add them under Channels':''}</p>`;
  const pill=s=>s.date<today?`<span class="pill over">Overdue since ${dayLabel(s.date)}</span>`:s.date===today?`<span class="pill soon">${adFree(s)?'Today from '+adFree(s).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}):'Today'}</span>`:`<span class="pill">${dayLabel(s.date)}</span>`;
  const row=c=>{const s=c.slots[0],ps=adPostsOf(c.id),last=ps[ps.length-1],from=NOW()-(c.limit?.days||0)*DAY,used=c.limit?ps.filter(p=>new Date(p.at)>from).length:0;
    return `<div class="row two"><span style="min-width:0"><span class="t">${c.url?`<a class="link" style="font-size:inherit" href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.name)}</a>`:esc(c.name)}</span>
      <span class="meta">${adRule(c)}${c.limit?`, ${used} used`:''} · ${adRhythm(c)} · ${last?`last ${fmtAt(last.at)} by ${esc(last.name)}`:'not posted yet'}</span></span>
      <span class="right">${s?pill(s):'<span class="pill">Paused</span>'}${s&&adPoster()?adTaskAct(c):''}</span></div>`};
  const list=chans.flatMap(c=>c.slots.map((s,i)=>({c,s,i}))).sort((a,b)=>a.s.date.localeCompare(b.s.date));
  const pick=(attr,opts,v,none,label)=>`<select ${attr} aria-label="${label}"><option value="">${esc(none)}</option>${opts.map(([k,l])=>`<option value="${esc(k)}" ${k===v?'selected':''}>${esc(l)}</option>`).join('')}</select>`;
  const texts=AD.d.texts.map(t=>[t.id,t.title]),people=adPosters().map(p=>[p.uid,p.name]);
  const plan=({c,s})=>{const k=`${esc(c.id)}|${s.n}`,dt=adText(c.ad)?.title,dw=adPosters().find(p=>p.uid===c.who)?.name;
    return lead?`<tr><td><input type="date" data-adplan="${k}|date" value="${s.date}" aria-label="Date, ${esc(c.name)}"></td><td>${WD(s.date)}</td><td>${esc(c.name)}</td>
        <td>${pick(`data-adplan="${k}|ad"`,texts,adText(s.ad)?s.ad:'',dt||'Not chosen','Advert')}</td><td>${pick(`data-adplan="${k}|who"`,people,people.some(p=>p[0]===s.who)?s.who:'',dw||'Anyone who posts','Who')}</td>
        <td>${s.moved?`<button class="link" data-adunmove="${k}">Undo move</button>`:''}</td></tr>`
      :`<tr><td class="mono">${s.date}</td><td>${WD(s.date)}</td><td>${esc(c.name)}</td><td>${esc(adTextOf(c,s)?.title||'Not chosen')}</td><td>${esc(adName(adWhoOf(c,s))||'Anyone who posts')}</td><td></td></tr>`};
  const log=[...AD.d.posts].reverse(),shown=AD.log?log:log.slice(0,10);
  return `<section>${secHead('Channels','<span class="meta">The timer of a channel starts again when a post is logged</span>')}<div class="card list">${chans.map(row).join('')}</div></section>
  <section>${secHead('Schedule','<span class="meta">Next four weeks</span>',lead?'Choose what goes out when and who posts it. A moved post shifts the ones after it, and no date can go below a channel\'s limit':'')}
    <div class="card"><div class="tbl"><table><thead><tr><th>Date</th><th>Day</th><th>Channel</th><th>Advert</th><th>Who</th><th></th></tr></thead><tbody>${list.map(plan).join('')}</tbody></table></div></div></section>
  <section>${secHead('Posted')}<div class="card list">${shown.map(p=>`<div class="row two"><span style="min-width:0"><span class="t">${esc(adChan(p.ch)?.name||p.chname)}${p.ad?`: ${esc(p.ad)}`:''}</span><span class="meta">${fmtAt(p.at)} · ${esc(p.name)}</span></span>
      <span class="right">${p.url?`<a class="link" href="${esc(p.url)}" target="_blank" rel="noopener">Open post</a>`:''}${lead||adPoster()&&p.by===AD.d.me?`<button class="link" data-adundo="${esc(p.id)}">Undo</button>`:''}</span></div>`).join('')||'<p class="empty" style="margin:0">Nothing posted yet</p>'}
      ${log.length>10?`<div class="more"><button class="link" data-adlog>${AD.log?'Show fewer':`Show ${log.length-10} more`}</button></div>`:''}</div></section>`}

/* ---------- drafts: texts, channels and team are edited as a list and saved as a whole ---------- */
const adRows=part=>AD.draft[part]||AD.d[part];
const adEdit=part=>AD.draft[part]||(AD.draft[part]=JSON.parse(JSON.stringify(part==='channels'?AD.d.channels.map(({count,slots,...c})=>c):part==='team'?AD.d.team.map(({uid,role})=>({uid,role})):AD.d[part])));
const adSaveBar=(part,add)=>`<div class="acts" style="display:flex;gap:12px;align-items:center;margin-top:12px">${add}<span style="flex:1"></span><button class="link" data-adcancel="${part}" ${AD.draft[part]?'':'hidden'}>Undo changes</button><button class="btn primary" data-adsave="${part}" ${AD.draft[part]?'':'disabled'}>Save</button></div>`;
function adTexts(){const lead=adLead(),rows=adRows('texts');
  return `<section>${secHead('Adverts','<span class="meta">The texts to post. Pick one per channel or per date</span>')}<div class="stack">${rows.map((t,i)=>lead?`<div class="card fields" style="border-top:1px solid var(--line)">
      <label>Title<input type="text" maxlength="100" data-adf="texts|${i}|title" value="${esc(t.title)}"></label><label>Text<textarea rows="8" maxlength="12000" data-adf="texts|${i}|text">${esc(t.text)}</textarea></label>
      <div style="display:flex;gap:16px"><button class="link" data-adcopy="${esc(t.id)}">Copy text</button><button class="link" data-addel="texts|${i}">Remove</button></div></div>`
    :`<div class="card out"><div class="head" style="margin:0"><h3>${esc(t.title)}</h3><button class="link" data-adcopy="${esc(t.id)}">Copy text</button></div><p style="margin:0;white-space:pre-wrap;overflow-wrap:anywhere">${esc(t.text)}</p></div>`).join('')||'<p class="card empty" style="margin:0">No adverts yet</p>'}</div>
    ${lead?adSaveBar('texts','<button class="btn" data-adadd="texts">Add an advert</button>'):''}</section>`}
function adChannels(){const rows=adRows('channels'),sel=(i,f,opts,v)=>`<select data-adf="channels|${i}|${f}">${opts.map(([k,l])=>`<option value="${esc(k)}" ${k===v?'selected':''}>${esc(l)}</option>`).join('')}</select>`;
  return `<section>${secHead('Channels','<span class="meta">Where adverts go, what each place allows and when you want to post</span>')}<div class="stack">${rows.map((c,i)=>`<div class="card fields g2" style="border-top:1px solid var(--line)">
      <label>Name<input type="text" maxlength="60" data-adf="channels|${i}|name" value="${esc(c.name)}"></label><label>Kind${sel(i,'kind',Object.entries(AD_KIND),c.kind)}</label>
      <label class="full">Link to the channel, thread or subreddit<input type="url" data-adf="channels|${i}|url" value="${esc(c.url)}" placeholder="https://"></label>
      <label>Limit: posts allowed (empty: no limit)<input type="number" min="1" max="50" data-adf="channels|${i}|limit.n" value="${c.limit?.n??''}"></label><label>in how many days<input type="number" min="1" max="365" data-adf="channels|${i}|limit.days" value="${c.limit?.days??''}"></label>
      <label>Post every … days<input type="number" min="1" max="365" data-adf="channels|${i}|every" value="${c.weekdays?.length?'':c.every??''}" ${c.weekdays?.length?'disabled':''}></label><label>Timer starts on<input type="date" data-adf="channels|${i}|start" value="${esc(c.start)}"></label>
      <div class="full" style="display:flex;gap:4px 16px;flex-wrap:wrap;font-size:13px;color:var(--fg3)"><span>Or on fixed weekdays</span>${AD_WD.map((w,d)=>`<span><input type="checkbox" id="adwd-${i}-${d}" style="width:auto" data-adwd="${i}|${d}" ${c.weekdays?.includes(d)?'checked':''}> <label for="adwd-${i}-${d}" style="display:inline">${w}</label></span>`).join('')}</div>
      <label>Usual advert${sel(i,'ad',[['','Not chosen'],...AD.d.texts.map(t=>[t.id,t.title])],c.ad)}</label><label>Usually posted by${sel(i,'who',[['','Anyone who posts'],...adPosters().map(p=>[p.uid,p.name])],c.who)}</label>
      <div class="full" style="display:flex;gap:16px"><button class="link" data-adpause="${i}">${c.off?'Resume':'Pause'}</button><button class="link" data-addel="channels|${i}">Remove</button>${c.off?'<span class="meta">Paused: no dates, no reminders</span>':''}</div></div>`).join('')||'<p class="card empty" style="margin:0">No channels yet</p>'}</div>
    ${adSaveBar('channels','<button class="btn" data-adadd="channels">Add a channel</button>')}</section>`}
function adTeam(){const rows=adRows('team'),name=uid=>{const p=PEOPLE.find(x=>x.uid===uid);return p?pname(p):adName(uid)||'Not in the ORBAT any more'};
  const free=PEOPLE.filter((p,i,a)=>p.uid&&a.findIndex(x=>x.uid===p.uid)===i&&!rows.some(r=>r.uid===p.uid));
  return `<section>${secHead('Team','<span class="meta">Only these people see Advertising, whatever their post</span>')}<div class="card list">${rows.map((r,i)=>`<div class="row two"><span class="t">${esc(name(r.uid))}</span>
      <span class="right"><select data-adf="team|${i}|role" aria-label="Role of ${esc(name(r.uid))}">${Object.entries(AD_ROLE).map(([k,l])=>`<option value="${k}" ${k===r.role?'selected':''}>${l}</option>`).join('')}</select><button class="link" data-addel="team|${i}">Remove</button></span></div>`).join('')}</div>
    ${adSaveBar('team',`<select id="ad-person" aria-label="Add a person"><option value="">Add a person from the JAC ORBAT</option>${free.map(p=>`<option value="${esc(p.uid)}">${esc(pname(p))}</option>`).join('')}</select>`)}</section>`}

/* ---------- logging a post ---------- */
const adLocal=d=>new Date(d-d.getTimezoneOffset()*6e4).toISOString().slice(0,16);
function adOpenPost(id){const c=adOk()&&adChan(id);if(!c)return;const s=c.slots[0],x=s&&adTextOf(c,s),now=adLocal(NOW());
  $('#dlg').innerHTML=`<form method="dialog" id="adpostf" data-ch="${esc(id)}" data-n="${c.count}"><h2>Posted in ${esc(c.name)}</h2><p class="note-line" style="margin:0">Starts the timer for the next post. ${adRule(c)}</p>
    <label>When<input type="datetime-local" name="at" value="${now}" data-now="${now}" required></label>
    <label>Advert<select name="title"><option value="">Not noted</option>${AD.d.texts.map(t=>`<option ${t===x?'selected':''}>${esc(t.title)}</option>`).join('')}</select></label>
    <label>Link to the post (optional)<input type="url" name="url" placeholder="https://"></label>
    <p class="err" id="aderr" hidden></p><div class="acts"><button type="button" class="btn" data-dlg-close>Cancel</button><button class="btn primary" id="adgo">Log it</button></div></form>`;$('#dlg').showModal()}
document.addEventListener('submit',async e=>{const f=e.target;if(f.id!=='adpostf')return;e.preventDefault();const b=$('#adgo'),err=$('#aderr'),at=f.elements.at;b.disabled=true;err.hidden=true;
  const r=await adSend('posts',{ch:f.dataset.ch,n:+f.dataset.n,at:at.value===at.dataset.now?null:new Date(at.value).toISOString(),title:f.elements.title.value,url:f.elements.url.value,force:!!f.dataset.force},'POST');
  if(!r.error){$('#dlg').close();const s=adChan(f.dataset.ch)?.slots[0];toast(s?`Logged. Next one ${dayLabel(s.date)}`:'Logged');route(true);return}
  b.disabled=false;err.hidden=false;err.textContent=r.error;
  if(r.status===409){f.dataset.force='1';b.textContent='Log it anyway'}});

/* ---------- events ---------- */
document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b||!AD.d?.role)return;const d=b.dataset;
  if(d.adtab!=null){location.hash=d.adtab?'adverts-'+d.adtab:'adverts';return}
  if(d.adpost){adOpenPost(d.adpost);return}
  if(d.adcopy){const t=(AD.draft.texts||AD.d.texts).find(x=>x.id===d.adcopy);try{await navigator.clipboard.writeText(t?.text||'');toast('Copied')}catch(err){toast('Copy failed')}return}
  if('adlog'in d){AD.log=!AD.log;route(true);return}
  if(d.adundo){const p=AD.d.posts.find(x=>x.id===d.adundo);if(!p||!confirm(`Take back the post in ${adChan(p.ch)?.name||p.chname} of ${fmtAt(p.at)}? The timer goes back to the post before it`))return;
    b.disabled=true;const r=await adSend('posts/'+encodeURIComponent(p.id),{},'DELETE');toast(r.error||'Taken back');route(true);return}
  if(d.adunmove){await adPlan(d.adunmove,'date','');return}
  if(d.adadd==='texts'){adEdit('texts').push({id:'t'+Date.now().toString(36),title:'New advert',text:''});route(true);return}
  if(d.adadd==='channels'){adEdit('channels').push({id:'c'+Date.now().toString(36),name:'',kind:'discord',url:'',limit:null,every:14,start:TODAY(),ad:'',who:'',off:false});route(true);return}
  if(d.addel){const[part,i]=d.addel.split('|');adEdit(part).splice(+i,1);route(true);return}
  if(d.adpause){const c=adEdit('channels')[+d.adpause];c.off=!c.off;route(true);return}
  if(d.adcancel){delete AD.draft[d.adcancel];route(true);return}
  if(d.adsave){const part=d.adsave;b.disabled=true;
    const r=await adSend(part,{rows:adEdit(part).map(c=>part==='channels'?{...c,limit:c.limit?.n||c.limit?.days?c.limit:null}:c)},'PUT');
    if(r.error){toast(r.error,5000);b.disabled=false;return}delete AD.draft[part];toast('Saved');route(true)}});
async function adPlan(key,field,value){const[ch,n]=key.split('|'),s=adChan(ch)?.slots.find(x=>x.n===+n);if(!s)return;
  const own={date:s.moved?s.date:'',ad:s.ad,who:s.who,[field]:value},r=await adSend(`plan/${encodeURIComponent(ch)}/${n}`,own,'PUT');
  const got=adChan(ch)?.slots.find(x=>x.n===+n)?.date;
  toast(r.error||(field==='date'&&value&&got&&got!==value?`The limit of ${adChan(ch).name} allows it from ${dayLabel(got)}`:'Saved'),r.error?5000:2600);route(true)}
// typing goes into the draft without drawing the page again; the Save button wakes up
document.addEventListener('input',e=>{const k=e.target.dataset?.adf;if(!k||!AD.d?.role)return;const[part,i,f]=k.split('|'),r=adEdit(part)[+i],v=e.target.value;
  if(f.startsWith('limit.')){r.limit={...(r.limit||{}),[f.slice(6)]:v}}else r[f]=v;
  const sv=document.querySelector(`[data-adsave="${part}"]`),cn=document.querySelector(`[data-adcancel="${part}"]`);if(sv)sv.disabled=false;if(cn)cn.hidden=false});
document.addEventListener('change',async e=>{const el=e.target,d=el.dataset;if(!AD.d?.role)return;
  if(d.adplan){const i=d.adplan.lastIndexOf('|');if(d.adplan.endsWith('|date')&&!el.value){route(true);return}await adPlan(d.adplan.slice(0,i),d.adplan.slice(i+1),el.value)}
  else if(d.adwd){const[i,w]=d.adwd.split('|').map(Number),c=adEdit('channels')[i],s=new Set(c.weekdays||[]);el.checked?s.add(w):s.delete(w);if(s.size)c.weekdays=[...s].sort();else{delete c.weekdays;c.every=c.every||7}route(true)}
  else if(el.id==='ad-person'&&el.value){adEdit('team').push({uid:el.value,role:'post'});route(true)}});
