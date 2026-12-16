/* JAC Cockpit: LOAs in Night prep. The desktop app reads the LOA forum(s) with the member's own forum login (the forum's
   RSS feed: author, exact post time, first post). Each LOA is matched to the people of the flight by name, and the dates
   in its title and text to the night. Excused needs an LOA posted at least 3 hours before step off (1900Z), so by 1600Z. */
'use strict';

/* ---------- reading dates out of an LOA (pure, tested by node tests/test_loa.js) ---------- */
const LOA_MON=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const LOA_WD=['sun','mon','tue','wed','thu','fri','sat'];
const LOA_MONRE='(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const LOA_WDRE='(monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thu|friday|fri|saturday|sat|sunday|sun)';
const LOA_ORD='(?:st|nd|rd|th)?';
const loaIso=dt=>dt.toISOString().slice(0,10);
const loaAdd=(d,n)=>loaIso(new Date(Date.parse(d+'T12:00:00Z')+n*864e5));
const londonDay=ts=>new Date(ts).toLocaleDateString('en-CA',{timeZone:'Europe/London'});
/* A day and month without a year: the year that puts it nearest the post (an LOA is for the weeks around it) */
function loaYmd(day,mon,year,posted){
  if(!(mon>=1&&mon<=12&&day>=1&&day<=31))return null;
  const mk=y=>{const s=`${y}-${String(mon).padStart(2,'0')}-${String(day).padStart(2,'0')}`;return new Date(s+'T12:00:00Z').getUTCDate()===day?s:null};
  if(year){year=+year;if(year<100)year+=2000;return mk(year)}
  const py=+posted.slice(0,4),c=[py-1,py,py+1].map(mk).filter(Boolean);
  const off=s=>{const x=(Date.parse(s)-Date.parse(posted))/864e5;return x<-45?1e9:Math.abs(x)};
  return c.sort((a,b)=>off(a)-off(b))[0]||null}
/* Every date the text names, with where it stands: [{at,end,a,b}] where a..b is one day or a range written as one */
function loaMentions(text,posted){
  const t=' '+String(text||'').toLowerCase().replace(/\s+/g,' ')+' ',out=[],taken=[];
  const free=(i,j)=>!taken.some(([x,y])=>i<y&&j>x);
  const add=(m,a,b)=>{const i=m.index,j=i+m[0].length;if(!a||!free(i,j))return;taken.push([i,j]);out.push({at:i,end:j,a,b:b||a})};
  const mon=s=>LOA_MON.indexOf(s.slice(0,3))+1;
  const run=(re,f)=>{re.lastIndex=0;let m;while((m=re.exec(t)))f(m)};
  // 12-15 Dec, 12th to 15th December 2026
  run(new RegExp(`\\b(\\d{1,2})${LOA_ORD}\\s*(?:-|–|—|to|until|till|thru|through)\\s*(\\d{1,2})${LOA_ORD}(?:\\s+of)?\\s+${LOA_MONRE}(?:,?\\s+(\\d{4}))?`,'g'),m=>{
    const b=loaYmd(+m[2],mon(m[3]),m[4],posted),a=b&&loaYmd(+m[1],mon(m[3]),m[4]||b.slice(0,4),posted);add(m,a,b)});
  // 12 Dec, 12th of December 2026
  run(new RegExp(`\\b(\\d{1,2})${LOA_ORD}(?:\\s+of)?\\s+${LOA_MONRE}(?:,?\\s+(\\d{4}))?\\b`,'g'),m=>add(m,loaYmd(+m[1],mon(m[2]),m[3],posted)));
  // Dec 12, December 12th, 2026
  run(new RegExp(`\\b${LOA_MONRE}\\s+(\\d{1,2})${LOA_ORD}(?:,?\\s+(\\d{4}))?\\b`,'g'),m=>add(m,loaYmd(+m[2],mon(m[1]),m[3],posted)));
  // 12/12, 12.12.2026, 12-12-26 (day first, as on a UK forum); times like 19.00 are no date
  run(/\b(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{4}|\d{2}))?\b(?![:.]\d)/g,m=>add(m,loaYmd(+m[1],+m[2],m[3],posted)));
  // tonight, today, tomorrow: from the day it was posted (UK time)
  run(/\b(tonight|today|tomorrow)\b/g,m=>add(m,m[1]==='tomorrow'?loaAdd(posted,1):posted));
  // a weekday on its own: the next one on or after the post (a weekday right before a date belongs to that date)
  run(new RegExp(`\\b${LOA_WDRE}\\b`,'g'),m=>{const i=m.index,j=i+m[0].length;
    if(out.some(o=>o.at>=j&&/^[\s,the]*$/.test(t.slice(j,o.at))))return;
    const w=LOA_WD.indexOf(m[1].slice(0,3)),pw=new Date(posted+'T12:00:00Z').getUTCDay();add(m,loaAdd(posted,(w-pw+7)%7))});
  return out.sort((x,y)=>x.at-y.at)}
/* The days an LOA covers: ranges [a,b] (b null: open, until further notice). Two dates joined by "to", "until" or a dash are a range */
function loaRanges(text,posted){
  const t=' '+String(text||'').toLowerCase().replace(/\s+/g,' ')+' ',ms=loaMentions(text,posted),out=[];
  const open=/until further notice|indefinite(ly)?|no return date|unknown return|until i return|\btbc\b|\btbd\b/.test(t);
  for(let i=0;i<ms.length;i++){const m=ms[i],n=ms[i+1],gap=n?t.slice(m.end,n.at):'';
    if(n&&/^\s*(?:-|–|—|>|to|until|till|thru|through|up to|and including)\s*$/.test(gap)&&n.b>=m.a){out.push([m.a,n.b]);i++;continue}
    const before=t.slice(Math.max(0,m.at-14),m.at);
    if(/\b(until|till|up to|thru|through|back on|returning)\s*(the\s*)?$/.test(before))out.push([posted,/back on|returning/.test(before)?loaAdd(m.a,-1):m.b]);
    else if(/\b(from|starting|as of)\s*(the\s*)?$/.test(before)&&open)out.push([m.a,null]);
    else out.push([m.a,m.b])}
  if(open&&!out.some(r=>r[1]===null)&&!out.length)out.push([posted,null]);
  return out}
const loaCovers=(ranges,d)=>ranges.some(([a,b])=>a<=d&&(b===null||d<=b));

/* ---------- the feed: MyBB syndication.php, read in the app with the member's login ---------- */
function loaParseFeed(xml){
  const doc=new DOMParser().parseFromString(xml,'text/xml');
  if(doc.querySelector('parsererror')||!doc.querySelector('rss,feed'))throw new Error(/<html/i.test(xml)?(xml.match(/<title>([^<]*)/i)||[])[1]||'The forum sent a page, not the feed':'The forum feed could not be read');
  const txt=h=>{const d=new DOMParser().parseFromString(String(h||'').replace(/<br\s*\/?>/gi,'\n').replace(/<\/(p|div|li)>/gi,'\n'),'text/html');return(d.body.textContent||'').replace(/[ \t]+/g,' ').trim()};
  const kid=(el,names)=>{for(const n of names){const x=[...el.children].find(c=>c.nodeName.toLowerCase()===n);if(x)return x.textContent}return''};
  return [...doc.querySelectorAll('item')].map(it=>{const url=kid(it,['link']).trim(),ts=Date.parse(kid(it,['pubdate']));
    return{tid:(url.match(/(?:thread-|tid=)(\d+)/)||[])[1]||url,title:txt(kid(it,['title'])),url,author:txt(kid(it,['dc:creator','author'])),ts:isNaN(ts)?null:ts,text:txt(kid(it,['content:encoded','description']))}})}

/* ---------- loading forum feeds (LOAs, reports): once per forum list, again on Refresh or after 10 minutes ---------- */
const FEED={};
const fidList=k=>String(forumFid(k)||'').split(/[,\s]+/).filter(x=>/^\d+$/.test(x));
const feedOf=fids=>fids.length?FEED[fids.join(',')]||null:null;
const feedReady=fids=>!!NATIVE&&nfIn()&&fids.length>0;
async function feedLoad(fids,force){const key=fids.join(','),f=FEED[key];if(!feedReady(fids)||f?.loading)return;
  if(!force&&f&&(f.items||f.err)&&Date.now()-f.at<6e5)return;
  const x=FEED[key]={items:f?.items||null,err:'',loading:true,at:f?.at||0};
  try{const r=await NATIVE.forum.get(`syndication.php?type=rss2.0&limit=50&fid=${key}`);
    if(r.status!==200)throw new Error('The forum answered '+r.status);
    x.items=loaParseFeed(r.html).filter(i=>i.ts).map(i=>({...i,posted:londonDay(i.ts)}));x.items.forEach(i=>{i.ranges=loaRanges(i.title+'\n'+i.text,i.posted)})}
  catch(e){x.items=null;x.err=e.message||String(e)}
  x.at=Date.now();x.loading=false;if(['prep','admin'].includes(state.view))route(true)}
const feedWant=fids=>{const f=feedOf(fids);if(feedReady(fids)&&!f?.loading&&(!f||!(f.items||f.err)||Date.now()-f.at>6e5))setTimeout(()=>feedLoad(fids),0)};
const loaFids=()=>fidList('loa');
const loaReady=()=>feedReady(loaFids());
const LOA={get items(){return feedOf(loaFids())?.items||null},get err(){return feedOf(loaFids())?.err||''},get loading(){return!!feedOf(loaFids())?.loading},get at(){return feedOf(loaFids())?.at||0}};
const loaLoad=force=>feedLoad(loaFids(),force);
const loaWant=()=>feedWant(loaFids());

/* ---------- matching an LOA to a night and a person ---------- */
const LOA_DEADLINE=d=>Date.parse(d+'T16:00:00Z');   // 3h before step off 1900Z
/* An LOA for the night d: it names d (or a range over it); one without a readable date counts when posted in the 10 days before */
function loaForNight(d){if(!LOA.items)return[];
  return LOA.items.flatMap(x=>{const lo=loaAdd(d,-10);
    if(x.ranges.length)return loaCovers(x.ranges,d)?[{...x,sure:true}]:[];
    return x.posted>=lo&&x.posted<=d?[{...x,sure:false}]:[]})}
const loaOnTime=(x,d)=>x.ts<=LOA_DEADLINE(d);
/* Who it is for: the author, or a member named in the title (posted for someone else) */
const loaIsFor=(x,p)=>sameName(x.author,p.name)||nameKey(p.name).length>3&&nameKey(x.title).includes(nameKey(p.name));
/* The people a unit has on a night: its ORBAT, and whoever its staffing names (fill-ins) */
function loaPeople(d,u){const seen=new Set(),out=[];const put=(p,fill)=>{if(!p||seen.has(pname(p)))return;seen.add(pname(p));out.push({p,fill})};
  PEOPLE.filter(p=>unitOfP(p)===u).forEach(p=>put(p,false));
  (currentStaffing(d,u).crews||[]).forEach(c=>c.slots.forEach(s=>{if(s.who&&s.who!=='GAPPED'&&!inFlight(s.who,u))put(findPerson(s.who),true)}));
  return out}
function loaRows(d,u){const list=loaForNight(d),staffed=new Set((currentStaffing(d,u).crews||[]).flatMap(c=>c.slots.map(s=>s.who&&findPerson(s.who)).filter(Boolean).map(pname)));
  return loaPeople(d,u).map(({p,fill})=>({p,fill,staffed:staffed.has(pname(p)),loas:list.filter(x=>loaIsFor(x,p))})).filter(r=>r.loas.length)}
/* For the staffing slots: the LOA of whoever is picked, if one is known for the night */
function loaOfWho(who,d){if(!LOA.items||!who||who==='GAPPED')return null;const p=findPerson(who);if(!p)return null;return loaForNight(d).find(x=>loaIsFor(x,p))||null}
const loaSlotNote=(who,d)=>{const x=loaOfWho(who,d);return x?`<span class="fill" style="color:var(--warn,#b45309)">LOA ${x.sure?'for this night':'posted, date not read'}: <a class="link" href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a></span>`:''};
const loaBadge=(d,u)=>{if(!LOA.items)return'';const n=loaUnits(d,u).reduce((s,x)=>s+loaRows(d,x).length,0);return n?`<span class="mono" title="LOAs for this night">${n}</span>`:''};
const loaUnits=(d,fu)=>non18()?[myUnit()]:[fu,'662','ALIC'].filter((x,i)=>i===0?(fullAccess()||inScope(x)||!!actPost(x,d)):fullAccess()||inScope(x));

/* ---------- the Night prep part ---------- */
function prepLoa(d,u){
  const fids=loaFids(),forumLink=fids.length?`${FORUM}/forum-${fids[0]}.html`:'',checks=entry('check',d)||{},canCheck=canEdit('check',d);
  const head=`<div class="head"><h2>LOAs, ${esc(dayLabel(d))}</h2><span style="display:flex;gap:12px;align-items:center">${loaReady()?`<button class="link" data-loareload ${LOA.loading?'disabled':''}>${LOA.loading?'Reading the forum…':'Refresh'}</button>`:''}${forumLink?`<a class="link" href="${esc(forumLink)}" target="_blank" rel="noopener">LOA forum</a>`:''}</span></div>
    <p class="note-line lead">LOAs from the forum for the people of each unit and the fill-ins staffed this night. Excused needs the LOA posted by 1600Z, 3 hours before step off</p>`;
  let body='';
  if(!NATIVE)body=`<div class="card"><p class="empty" style="margin:0">The LOAs are read from the forum in the JAC Cockpit desktop app, with your own forum login. ${forumLink?`<a class="link" href="${esc(forumLink)}" target="_blank" rel="noopener">Check the LOA forum</a>`:''}</p></div>`;
  else if(!nfIn())body=`<div class="card"><p class="empty" style="margin:0">Log in to the forum in this app to read the LOAs. <button class="link" data-nfopen="${esc(FORUM+'/member.php?action=login')}">Log in to the forum</button></p></div>`;
  else if(!fids.length)body=`<div class="card"><p class="empty" style="margin:0">No LOA forum set. Set it in Setup, Duties, LOA forum (several forums: separate with commas)</p></div>`;
  else if(LOA.err)body=`<div class="card"><p class="err" style="margin:0">${esc(LOA.err)}</p></div>`;
  else if(!LOA.items){loaWant();body=`<div class="card"><p class="empty" style="margin:0">Reading the LOAs from the forum</p><div class="skel" style="width:60%"></div></div>`}
  else{loaWant();
    const all=loaForNight(d),used=new Set();
    body=loaUnits(d,u).map(x=>{const rows=loaRows(d,x),col=colOf(x);rows.forEach(r=>r.loas.forEach(l=>used.add(l.tid)));
      const ck=(CHECKS[col]||[]).includes('LOAs checked'),id=`loa-chk-${d}-${col}`;
      return `<div style="margin-top:16px"><div class="head"><h3 style="margin:0">${esc(unitTitle(x))}</h3>${ck?`<span class="check" style="margin:0"><input type="checkbox" id="${id}" data-check="${col}|LOAs checked" ${checkVal(checks,col,'LOAs checked')?'checked':''} ${canCheck?'':'disabled'}><label for="${id}">LOAs checked</label></span>`:''}</div>
        <div class="card list">${rows.length?`<div class="loa headrow"><span>Who</span><span>LOA</span><span>Posted</span><span></span></div>`+rows.map(r=>r.loas.map(l=>{const ok=loaOnTime(l,d);
          return `<div class="loa"><span><span class="t">${esc(pname(r.p))}</span><span class="meta" style="display:block">${r.fill?'Fill-in this night':r.staffed?'Staffed this night':'Not staffed'}</span></span>
            <span style="min-width:0;overflow-wrap:anywhere"><a class="link" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.title)}</a><span class="meta" style="display:block">${l.sure?esc(l.ranges.map(([a,b])=>b===null?`from ${shortDate(a)}, open`:a===b?dayLabel(a):`${shortDate(a)} to ${shortDate(b)}`).join(', ')):'No date read: check the post'}</span></span>
            <span class="meta">${esc(new Date(l.ts).toLocaleString('en-GB',{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'UTC'}))}Z</span>
            <span class="right">${!l.sure?'<span class="st open">Check</span>':ok?'<span class="st ok">On time</span>':'<span class="st late" title="Posted after 1600Z: counts as Absent, not Excused">Under 3h</span>'}${r.staffed&&l.sure?' <span class="st late">Staffed</span>':''}</span></div>`}).join('')).join('')
          :`<p class="empty" style="margin:0">No LOA from ${esc(unitTitle(x))} for ${esc(dayLabel(d))}</p>`}</div></div>`}).join('');
    const rest=all.filter(l=>l.sure&&!used.has(l.tid));
    if(rest.length)body+=`<div style="margin-top:16px"><div class="head"><h3 style="margin:0">Other LOAs for this night</h3><span class="meta">Not matched to anyone above by name</span></div>
      <div class="card list">${rest.map(l=>`<div class="row" style="grid-template-columns:minmax(0,1fr) auto"><span><a class="link" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.title)}</a><span class="meta">${esc(l.author)}</span></span><span class="right">${loaOnTime(l,d)?'<span class="st ok">On time</span>':'<span class="st late">Under 3h</span>'}</span></div>`).join('')}</div></div>`;
    body+=`<p class="note-line" style="margin-top:12px">${LOA.items.length} newest LOA threads read ${new Date(LOA.at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}. Dates are read from the title and the first post; a change posted as a reply is not seen</p>`}
  return `<section>${head}${body}</section>`}

if(typeof document!=='undefined')document.addEventListener('click',e=>{if(e.target.closest('[data-loareload]'))loaLoad(true)});

if(typeof module!=='undefined')module.exports={loaRanges,loaMentions,loaCovers,loaYmd};
