/* JAC Cockpit: Sources, helpers, sheet parsers, the data store, entries, who may do what, the deployment cycle. */
'use strict';
/* =====================================================================
   Sources. The Google Sheets are the backend: everything is read live,
   in the background, from their CSV export. Nothing is stored in this repo.
   ===================================================================== */
const SHEETS={
  orbat:{id:'1ALQxRZgGtflI0tm2lSOu5JJpt8fazxEu-Of3Q0TRANk',gid:'1323797389',name:'ORBAT and Course Tracker - JAC, Input tab'},
  ua:{id:'13GOwG_tfkFuXcJt1tMu4f8RNaGRAvTpKhBbYcAqGZzA',gid:'290771582',name:'Unit Attendance, JAC tab'},
  roster:{id:'1GRENwxiY7DC5fLbue12XAeLsa_wsnKCOy3vvGzcY_Ok',gid:'1766701879',name:'Unit roster, ORBAT 2.0'},
  logi:{id:'17yeIDGcKKAs13syNLe6sg5K-bp4pAMTe-urv2u-vutk',gid:'0',name:'Logistics, Requested Logistics tab'},
  reinsert:{id:'1UoaMaeLbR8tPd2YKGLoAhHnZkDz2YAPpcvuES6SK5xY',gid:'234200102',name:'Casualty and reinsert reports, Reinsert Responses tab'},
  receipt:{id:'17yeIDGcKKAs13syNLe6sg5K-bp4pAMTe-urv2u-vutk',gid:'739710028',name:'Logistics, Receipt tab (package weights and sizes)'},
  limits:{id:'17yeIDGcKKAs13syNLe6sg5K-bp4pAMTe-urv2u-vutk',gid:'1903594608',name:'Logistics, Order Limit Checker tab'},
  fillin:{id:'14LvYdQBTecAh_Gs2LRRQoQU78-PHooocRrLKSZ6YALw',gid:'1763742951',name:'Fill in Submission, Form responses'}
};
const LINKS={
  forumAttendance:'https://4thib.co.uk/attendance.php',
  fillInForm:'https://docs.google.com/forms/d/e/1FAIpQLSfXKIxywpt97-TY4RPfiEkRkHPpJabPV4M0RmwbuXVIiL7Ifg/viewform',
  casualtyForm:'https://docs.google.com/forms/d/1J_x8zZpaG2V3pEYcbOe8SUOfNlE79XdWEmiF9Da3Vtw/viewform'
};
/* Where the cockpit server runs (sign-in, data for members, entries). GitHub Pages only shows the public ORBAT
   and links here. Set once the server is deployed, e.g. 'https://cockpit.example.org' */
const SERVER_URL='';
let MODE='static';   // 'server' when this page is served by the cockpit server
let ME=null;         // signed-in person: {name, email, forum_uid, forum_display, orbat, roles, member}
const isMember=()=>MODE==='server'&&!!ME?.member;

/* Forum links with query parameters (MyBB): search for a thread, or open a new thread with subject and text filled in */
const FORUM='https://4thib.co.uk';
const qs=o=>Object.entries(o).filter(([,v])=>v!==''&&v!=null).map(([k,v])=>`${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
const forumSearch=(keywords,titlesOnly=true)=>`${FORUM}/search.php?${qs({action:'do_search',keywords,postthread:titlesOnly?2:1,sortby:'lastpost',order:'desc'})}`;
/* A new forum thread with subject and text filled in, for the browser. MyBB takes them from the address only for a
   preview (previewpost), which needs no post key: the member checks the preview and presses Post Thread. Addresses
   over ~7000 characters are too long for the forum's web server: then the text goes to the clipboard on click */
const FORUM_URL_MAX=7000,FORUM_COPY={};
const forumNewThread=(fid,subject,message)=>{if(!fid)return null;const full=`${FORUM}/newthread.php?${qs({fid,subject,message,previewpost:message?'1':''})}`;
  if(full.length<=FORUM_URL_MAX)return full;const short=`${FORUM}/newthread.php?${qs({fid,subject})}`;FORUM_COPY[short]=message;return short};
document.addEventListener('click',e=>{const a=e.target.closest?.('a[href]');const m=a&&FORUM_COPY[a.getAttribute('href')];if(!m)return;
  navigator.clipboard?.writeText(m).then(()=>toast('The text is too long for the forum link: it is copied, paste it into the post with Ctrl+V',7000),()=>toast('Copy the text first, then paste it into the post',7000))});
const forumFid=k=>entry('setting','forum|'+k)||'';

const csvUrl=s=>`https://docs.google.com/spreadsheets/d/${s.id}/export?format=csv&gid=${s.gid}`;
const sheetUrl=s=>`https://docs.google.com/spreadsheets/d/${s.id}/edit?gid=${s.gid}`;

/* ---------- small helpers ---------- */
/* JSON to the cockpit server (the session cookie goes along: same origin); the answer as fetch gives it */
const sendJSON=(url,body,method='POST')=>fetch(url,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function toast(t,ms=2600){const el=$('#toast');el.textContent=t;el.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>el.hidden=true,ms)}
const DAY=864e5;
const iso=d=>d.toISOString().slice(0,10);
const mon=s=>new Date(s+'T00:00:00Z');
const NOW=()=>new Date();
const TODAY=()=>iso(NOW());
const WDN=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const WD=s=>WDN[mon(s).getUTCDay()];
const shortDate=d=>(typeof d==='string'?mon(d):d).toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
const longDate=s=>mon(s).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const dayLabel=s=>`${WD(s)} ${shortDate(s)}`;
function dtg(d){const m=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'],p=n=>String(n).padStart(2,'0');return `${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}Z ${m[d.getUTCMonth()]}`}
const nightStart=s=>new Date(s+'T19:00:00Z');
const deadline48=s=>new Date(nightStart(s).getTime()+48*3600e3);
function store(k,v){try{if(v===undefined)return JSON.parse(localStorage.getItem(k)||'null');localStorage.setItem(k,JSON.stringify(v))}catch(e){return null}}

function parseCSV(t){const rows=[];let row=[],f='',q=false;
  for(let i=0;i<t.length;i++){const c=t[i];
    if(q){if(c==='"'){if(t[i+1]==='"'){f+='"';i++}else q=false}else f+=c}
    else if(c==='"')q=true;else if(c===','){row.push(f);f=''}
    else if(c==='\n'){row.push(f);rows.push(row);row=[];f=''}else if(c!=='\r')f+=c}
  if(f||row.length){row.push(f);rows.push(row)}return rows}
const cell=(rows,i,j)=>((rows[i]||[])[j]||'').trim();
const squash=s=>s.replace(/\s+/g,' ').trim();
const toIso=s=>{const m=(s||'').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);if(!m)return null;const y=m[3].length===2?'20'+m[3]:m[3];return `${y}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`};

/* ---------- parsers, one per sheet ---------- */
function parseOrbat(rows){
  const header=rows[1].map(squash),courses=header.slice(9),wi=courses.indexOf('Wings Achieved');
  const people=[];let sq='',fl='';
  rows.slice(3).forEach(r=>{
    if((r[0]||'').trim()){sq=squash(r[0]);fl=''}
    if((r[1]||'').trim())fl=squash(r[1]);
    if(!(r[2]||'').trim())return;
    const uid=((r[6]||'').match(/user-(\d+)/)||[])[1]||null;
    const done=courses.filter((c,k)=>r[9+k]==='Complete'&&c!=='Wings Achieved');
    const wings=wi>=0?(r[9+wi]||'').trim():'';
    people.push({sq,fl,name:(r[5]||'').trim()||r[2].trim(),rank:(r[4]||'').trim().replace(/\.$/,''),pos:(r[8]||'').trim(),uid,done,wings:/^\d/.test(wings)?wings:null});
  });
  return{courses:courses.filter(c=>c!=='Wings Achieved'),people};
}
const UA_BLOCKS=[['No.18 Sqn',['18A','18B','18C']],['No.662 Sqn',['662-Sat','662-Sun','662-Wed']],['ALIC Sqn',['ALIC-Sat','ALIC-Sun','ALIC-Wed']]];
// marks: cells painted "New Members/Excused" in the sheet's legend (turquoise, read by the server). A turquoise night cell
// does not count for that member; a turquoise name is a new member: their empty nights before their first entry do not
// count (they joined after them). Such a cell reads 'n/a' and needs no entry
function parseUA(rows,marks){
  const year=TODAY().slice(0,4),today=TODAY(),sections={},future=[],na=new Set((marks?.cells||[]).map(([r,c])=>r+'|'+c)),
    val=(r,c)=>cell(rows,r,c)||(na.has(r+'|'+c)?'n/a':'');
  rows.forEach((row,hr)=>{const first=cell(rows,hr,1),blk=UA_BLOCKS.find(([k])=>first.startsWith(k));if(!blk)return;
    [1,9,17].forEach((g,gi)=>{const key=blk[1][gi],dates=[];
      for(let c=g+1;c<g+6;c++){const m=cell(rows,hr,c).match(/^(\d\d)\/(\d\d)/);dates.push(m?`${year}-${m[2]}-${m[1]}`:null)}
      const cols={};dates.forEach(d=>{if(d)cols[d]=0});let members=0,r=hr+1;
      while(r<rows.length&&cell(rows,r,g)!=='Total present'){const name=cell(rows,r,g);
        if(name){members++;const first=na.has(r+'|'+g)?dates.findIndex((d,k)=>cell(rows,r,g+1+k)):-2;
          dates.forEach((d,k)=>{const v=val(r,g+1+k)||(first!==-2&&(first<0||k<first)?'n/a':'');if(d&&v){cols[d]++;if(d>today&&v!=='n/a')future.push({who:name,sec:key,date:d,value:v})}})}r++}
      sections[key]={members,cols}})});
  const hq={};for(let k=0;k<5;k++)hq[k+1]=[val(2,10+k),val(3,10+k)];
  return{sections,future,hq};
}
function splitRank(raw){const m=raw.match(/^(.*?)\.?\s+([A-Z]\.\s.*)$/);return m?[m[1].trim().replace(/\.$/,''),squash(m[2])]:['',raw]}
/* Everyone in the unit roster (ORBAT 2.0, all of 4IB): "Rank. I. Name" cells, unit = the nearest block title above */
const RS_NAME=/^([A-Za-z0-9][A-Za-z0-9\/ ]{0,12}?)\.?\s+([A-Z]\.\s?[A-Za-zÀ-ž'’-].*)$/;
const RS_SKIP=/^(\d+( \(.*\))?|CAPPED|OC|CSM|CO|2IC|RSM|CQMS|Adm Off|OPs Off|Jr Off|Pl Cmdr|Sgt|Name|Join Date|Available Day\(s\)|Desired Transfer)$/;
function rosterAll(rows){const out=[];rows.forEach((r,i)=>r.forEach((c,j)=>{c=squash(c||'');if(c.length>40||/,/.test(c))return;const m=c.match(RS_NAME);if(!m)return;
  let unit='';for(let k=i-1;k>=0&&!unit;k--)for(const jj of[j,j-1]){const h=squash(cell(rows,k,jj));if(h&&!RS_SKIP.test(h)&&!RS_NAME.test(h)&&!/%/.test(h)){unit=h.replace(/\s*\((Saturday|Sunday|Wednesday)\)$/,'').replace(/\s*DO NOT EDIT$/,'');break}}
  out.push({rank:m[1].trim().replace(/\.$/,''),name:squash(m[2]),unit})}));return out}
function parseRoster(rows){D.rosterAll=rosterAll(rows);
  const out=[],find=label=>{for(let i=0;i<rows.length;i++)for(let j=0;j<rows[i].length;j++)if((rows[i][j]||'').trim().startsWith(label))return[i,j];return null};
  const block=(label,unit,n)=>{const f=find(label);if(!f)return;const[i,j]=f;
    for(let r=i+1;r<=i+n;r++){const raw=cell(rows,r,j+1);if(raw&&raw!=='CAPPED'){const[rank,name]=splitRank(raw);out.push({unit,slot:cell(rows,r,j),rank,name})}}};
  block('No. 18 A Flight','18A',6);block('No. 18 B Flight','18B',6);block('No. 18 C Flight','18C',6);
  block('No. 662','662',6);block('Air Land Integration Cell','ALIC',6);block('JAC HQ','HQ',2);
  return out;
}
function parseLogi(rows){return rows.slice(2).filter(r=>(r[0]||'').trim()&&r.slice(1).some(x=>(x||'').trim())).map(r=>{const g=k=>(r[k]||'').trim();
  return{ref:g(0),rec:toIso(g(1)),req:g(2),ship:g(3),pc:g(4),pcs:g(5),from:g(6),to:g(7),type:g(8),eta:toIso(g(9)),coy:g(10),link:g(11),flight:g(12),status:g(13),notes:g(14)}})}
// Receipt tab: header lines and the package table (Package | Unloaded Weight | Dimensions)
function parseReceipt(rows){let hr=-1,hc=-1;rows.forEach((r,i)=>r.forEach((c,j)=>{if(c.trim()==='Package'&&hr<0){hr=i;hc=j}}));
  const packages={};if(hr>=0)for(let r=hr+1;r<rows.length;r++){const n=cell(rows,r,hc);if(!n||/CHANGED/i.test(n))break;packages[n.toLowerCase()]={name:n,weight:parseFloat(cell(rows,r,hc+1))||null,dims:cell(rows,r,hc+2)}}
  return{unit:[cell(rows,6,2)||'Royal Air Force, RAF Odiham',cell(rows,7,2)||'No. 18 Squadron'],packages}}
// Order Limit Checker tab: Category | Limit | Manual Override | Detection Pattern
function parseLimits(rows){const i=rows.findIndex(r=>(r[0]||'').trim()==='Category');if(i<0)return[];const out=[];
  for(let r=i+1;r<rows.length;r++){const c=cell(rows,r,0);if(!c)break;out.push({cat:c,limit:+cell(rows,r,1)||0,pattern:cell(rows,r,3)})}return out}
function parseFillin(rows){return rows.slice(1).filter(r=>toIso(r[2]||'')).map(r=>({date:toIso(r[2]),name:(r[1]||'').trim(),from:(r[3]||'').trim(),at:(r[4]||'').trim()}))}
function parseReinsert(rows){return rows.slice(1).filter(r=>toIso(r[1]||'')).map(r=>({date:toIso(r[1]),call:(r[2]||'').trim(),reinserts:+r[3]||0,extracted:+r[4]||0}))}
const PARSERS={orbat:parseOrbat,ua:parseUA,roster:parseRoster,logi:parseLogi,reinsert:parseReinsert,fillin:parseFillin,receipt:parseReceipt,limits:parseLimits};

/* ---------- data store, loaded in the background ---------- */
const D={orbat:null,ua:null,roster:null,logi:null,reinsert:null,fillin:null,receipt:null,limits:null,read:null,errors:{}};
let PEOPLE=[];
function applyData(){PEOPLE=(D.orbat?.people||[]).map((p,i)=>({...p,id:'p'+i,done:new Set(p.done)}))}
// The ORBAT is public. Everything else is read through the server for signed-in members only.
const sourceUrl=k=>MODE==='server'?`/api/sheet/${k}`:csvUrl(SHEETS[k]);
async function loadAll(fresh){if(loadAll.busy)return;loadAll.busy=true;busy(1);try{
  setSync('busy','Loading sheets');
  const keys=isMember()?Object.keys(SHEETS):['orbat'];
  const q=fresh&&MODE==='server'?'?fresh=1':'';
  // the Unit Attendance also needs its legend colours; without them it still loads, turquoise cells then count as empty
  const marks=k=>k==='ua'&&MODE==='server'?fetch(`/api/sheet/ua/marks${q}`,{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null):null;
  const jobs=keys.map(async k=>{const[r,m]=await Promise.all([fetch(sourceUrl(k)+q,{cache:'no-store'}),marks(k)]);if(!r.ok)throw new Error(r.status);D[k]=PARSERS[k](parseCSV(await r.text()),m);delete D.errors[k]});
  if(isMember())jobs.push(fetch('/api/entries',{cache:'no-store'}).then(r=>{if(!r.ok)throw new Error(r.status);return r.json()}).then(j=>{ENTRY_LIST=j}));
  if(isMember())adLoad();   // the advertising team's schedule, on its own: hardly anybody has one
  const res=await Promise.allSettled(jobs);
  res.forEach((r,i)=>{if(r.status==='rejected'){const k=keys[i]||'entries';D.errors[k]=String(r.reason?.message||r.reason)}});
  keepSent();D.read=new Date().toISOString();applyData();
  store('jac-cache-v1',isMember()?{orbat:D.orbat,ua:D.ua,roster:D.roster,rosterAll:D.rosterAll,logi:D.logi,reinsert:D.reinsert,fillin:D.fillin,receipt:D.receipt,limits:D.limits,read:D.read}:{orbat:D.orbat,read:D.read});
  const bad=Object.keys(D.errors).length;
  setSync(bad?'err':'',bad?`${bad} source${bad>1?'s':''} failed, ${new Date(D.read).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}`:`Updated ${new Date(D.read).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'})}`);
  }finally{loadAll.busy=false;busy(-1)}route(true);
  if(isMember()){if(!AM.access&&!AM.aLoading)amAccess().then(cefoChecks);else cefoChecks()}
}
function setSync(cls,txt){const el=$('#sync');el.className='sync '+cls;const t=cls==='busy'?txt:`${txt}. Click to refresh`;el.title=t;el.setAttribute('aria-label',t)}
const ready=k=>!!D[k];

/* ---------- entries: staffing, checklists, settings, cycle ---------- */
/* Entries are stored on the server. The newest row per type and key wins. */
let ENTRY_LIST=[];
function entry(type,key){let p=null;ENTRY_LIST.forEach(e=>{if(e.type===type&&e.key===key)p=e.payload});return p}
function entriesOf(type){const m={};ENTRY_LIST.forEach(e=>{if(e.type===type)m[e.key]=e.payload});return m}
async function saveEntry(type,key,payload){
  if(state.viewAs){toast('Preview only, nothing is saved');return false}
  if(!isMember()){toast('Sign in to save');return false}
  const r=await sendJSON('/api/entries',{type,key,payload});
  if(!r.ok){const j=await r.json().catch(()=>({}));toast(j.detail||'Could not save');return false}
  const{ts}=await r.json();ENTRY_LIST.push({ts,type,key,payload});return true;
}

/* ---------- who may do what, from the signed-in person's posts (the server checks again) ---------- */
const EMPTYPOL=()=>({deny:[],hide:[],tasks:[],integrations:[],note:''});
const pol=()=>state.viewAs?(state.viewPol||EMPTYPOL()):(ME?.policy||EMPTYPOL());
const realScopes=()=>new Set((ME?.roles||[]).map(r=>r.scope));
const scopes=()=>state.viewAs?new Set(state.viewAs.scopes):realScopes();
const tierOf=sc=>sc==='all'?4:sc.startsWith('sq:')?3:/^(fl|night):/.test(sc)?2:1;
const realTop=()=>Math.max(0,...[...realScopes()].map(tierOf));
const isLead=()=>[...scopes()].some(x=>x==='all'||x.startsWith('sq:'));
const showSec=k=>!pol().hide.includes('admin.'+k)&&({cycle:isLead(),roster:scopes().has('all'),vehicles:MODE==='server'&&(scopes().has('all')||scopes().has('sq:No. 18')),presets:MODE==='server'&&(scopes().has('all')||scopes().has('sq:No. 18'))}[k]??true);
const covers=u=>{const s=realScopes();return s.has('all')||(u.startsWith('18')?s.has('sq:No. 18')||s.has('fl:'+u):s.has('sq:'+u))};
const SQ_OF={'18':'No. 18','662':'No. 662','ALIC':'ALIC'};
function canEdit(type,key=''){if(!isMember())return false;if(pol().deny.includes(type))return false;const s=scopes();if(s.has('all'))return true;
  if(type==='staffing'){const u=key.split('|').pop();if(u==='662'||u==='ALIC')return s.has('sq:'+SQ_OF[u])||s.has('night:'+u);return s.has('fl:'+u)||s.has('sq:No. 18')}
  if(type==='setting'&&/^(staff|posranks|sqduty)\|/.test(key))return s.has('sq:'+SQ_OF[key.split('|')[1]]);
  if(type==='setting')return /^(cas|duty)\|/.test(key)?(s.has('fl:'+key.split('|')[1])&&myPostIn(key.split('|')[1])!=='Flight 2IC'||s.has('sq:No. 18')):s.has('sq:No. 18');
  if(type==='check')return[...s].some(x=>x!=='self'&&!x.startsWith('crew:')&&!x.startsWith('act:'))||[...s].some(x=>x.startsWith('act:')&&(x.split(':')[2]===key||['casualty','submit','fill','receipt'].includes(key)))||key==='casualty'&&[...s].some(x=>x.startsWith('crew:')&&(dutyOf(x.slice(5)).casualty==='Crew'||rankMay('casualty')));
  if(type==='roles')return s.has('sq:'+SQ_OF[key]);return false}
function inScope(u){const s=scopes();if(s.has('all'))return true;if(!u)return false;
  if(u.startsWith('18'))return s.has('sq:No. 18')||s.has('fl:'+u);return s.has('sq:'+(SQ_OF[u]||u))||s.has('night:'+u)}
function canManage(p){if(!isMember())return false;const s=scopes();if(s.has('all'))return true;const sq=baseSq(p);
  if(s.has('sq:'+sq))return true;const fc=sq==='No. 18'?'18'+((p.fl||'').match(/^([ABC])/)||[])[1]:null;return!!fc&&s.has('fl:'+fc)}
const myName=()=>ME?.orbat?.[0]?pname(ME.orbat[0]):'';
const myFlight=()=>[...scopes()].find(x=>x.startsWith('fl:'))?.slice(3)||null;
// The unit whose staffing the signed-in person usually does: their flight, or 662 / ALIC
const myUnit=()=>{const s=scopes();if(myFlight())return myFlight();if(s.has('sq:No. 662'))return'662';if(s.has('night:662'))return'662';if(s.has('sq:ALIC')||s.has('night:ALIC'))return'ALIC';return null};

/* ---------- deployment cycle (shared entry "cycle") ---------- */
const CYCLE_DEFAULT={anchor:'2026-08-31',blocks:[
  {id:'b1',kind:'op',name:'Op PALADIN',weeks:10},{id:'b2',kind:'admin',name:'Admin',weeks:1},
  {id:'b3',kind:'pdt',name:'PDT',weeks:4},{id:'b4',kind:'admin',name:'Admin',weeks:2},{id:'b5',kind:'op',name:'Next operation',weeks:10}]};
const CYCLE=()=>entry('cycle','cycle')||CYCLE_DEFAULT;
function cycleBlocks(){const c=CYCLE();let t=mon(c.anchor).getTime();return c.blocks.map(b=>{const s=t;t+=b.weeks*7*DAY;return{...b,start:new Date(s),end:new Date(t-DAY)}})}
function weekOf(d){const x=typeof d==='string'?mon(d):new Date(iso(d)+'T00:00:00Z');for(const b of cycleBlocks()){if(x>=b.start&&x<=b.end)return{b,n:Math.floor((x-b.start)/(7*DAY))+1}}return null}
function weekLabel(d){const w=weekOf(d);if(!w)return'Outside the cycle';
  return w.b.kind==='admin'?(/^admin$/i.test(w.b.name)?`Admin week${w.b.weeks>1?` ${w.n} of ${w.b.weeks}`:''}`:`${w.b.name}${w.b.weeks>1?` W${w.n}`:''}`):w.b.kind==='pdt'?`PDT Week ${w.n}`:`${w.b.name} W${w.n}`}
const isOpNight=s=>['Wed','Sat','Sun'].includes(WD(s))&&['op','pdt'].includes(weekOf(s)?.b.kind);
function opNights(fromIso,toIso){const out=[];for(let t=mon(fromIso).getTime();t<=mon(toIso).getTime();t+=DAY){const s=iso(new Date(t));if(isOpNight(s))out.push(s)}return out}
const FLIGHT_OF_DAY={Sat:'18A',Sun:'18B',Wed:'18C'};
const FLIGHT_NAME={'18A':'Alpha','18B':'Bravo','18C':'Charlie'};
const UNIT_LABEL={'18A':'18 A Flight','18B':'18 B Flight','18C':'18 C Flight','662':'662','ALIC':'ALIC','HQ':'JAC HQ'};
