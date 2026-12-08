/* JAC Cockpit: Stores page: vehicle inventories and RLC presets. */
'use strict';
/* ---------- Stores: a vehicle's inventory from a Stores tab as an SQF snippet for Zeus or the debug console ---------- */
// /api/stores?tab=<gid> reads a Stores tab (JAC & 3 MED by default) and matches every line like the CEFO does
const STORES={data:null,loading:false,err:null,extra:{},q:{},found:{}};
// the tab, the vehicle per tab, picks and unticked lines per vehicle ('<gid>|<n>|<unit> / <vehicle>'), the empty option
const storesStore=()=>store('jac-stores-v1')||{};
const storesSave=s=>store('jac-stores-v1',s);
/* The stores are set per tab for everyone by the Squadron HQs and JAC HQ, above all each vehicle's identifier.
   The A/B Coy tab has a set for A Coy and one for B Coy (stnight|<gid>|A / B, else stnight|<gid>|std) */
// no dates: one set per stores tab for everyone; on the A/B Coy tab one for A Coy and one for B Coy (your last pick)
function storesNight(){return storesStore().coy||'A'}
const coyLabel=c=>c==='std'?'':c+' Coy';
// a stores tab as one company sees it: 'A/B Coy Stores' with A Coy's set is 'A Coy Stores'
const tabLabel=d=>{if(!(d.night?.coys||[]).length)return d.tab.name;const rx=/\b[A-Z](\s*\/\s*[A-Z])+(?=\s*Coy\b)/i;return rx.test(d.tab.name)?d.tab.name.replace(rx,d.night.date):`${d.tab.name} · ${d.night.date} Coy night`};
// a night is set by the Squadron HQs and JAC HQ; a line with 'or' (A or B, A/B) stays everyone's own choice on top of it
const stCanNight=()=>MODE==='server'&&isMember()&&amCanFix();
const stIsOr=ln=>!ln.ident&&ln.opts.length+(ln.alts||[]).length>1&&CHOICE_RX.test(ln.text);
async function storesLoad(fresh){if(STORES.loading)return;STORES.loading=true;STORES.err=null;busy(1);const tab=storesStore().tab||'',night=storesNight();
  try{const r=await fetch(`/api/stores?tab=${encodeURIComponent(tab)}${night?'&night='+night:''}${fresh?'&fresh=1':''}`,{cache:'no-store'});
    if(r.status===404&&tab){const s=storesStore();delete s.tab;storesSave(s);STORES.loading=false;busy(-1);return storesLoad(fresh)}
    if(!r.ok)throw new Error(r.status);STORES.data=await r.json()}
  catch(e){STORES.err=String(e.message||e)}STORES.loading=false;busy(-1);if(state.view==='stores')route(true)}
const storesKey=(v,n)=>(STORES.data?.tab?.gid||'')+'|'+n+'|'+v.unit+' / '+v.role;
const storesItem=c=>STORES.data?.items[c]||STORES.extra[c]||null;
function storesState(){const s=storesStore(),vs=STORES.data.vehicles,gid=STORES.data.tab.gid;s.veh=s.veh||{};s.picks=s.picks||{};s.off=s.off||{};
  let k=s.veh[gid];if(!k||!vs.some((v,n)=>storesKey(v,n)===k))k=vs.length?storesKey(vs[0],0):'';s.cur=s.veh[gid]=k;if(s.empty==null)s.empty=true;return s}
const storesVeh=s=>{const vs=STORES.data.vehicles,n=vs.findIndex((v,n)=>storesKey(v,n)===s.cur);return n<0?null:vs[n]};
const stVk=(v,n)=>n+'|'+v.unit+' / '+v.role;
// lines of a night are known by their words (#2 for a repeat), so a changed tab keeps what was set
function stLineKeys(v){const c={};return v.lines.map(l=>{const k=l.text.toLowerCase().replace(/\s+/g,' ').trim();c[k]=(c[k]||0)+1;return c[k]>1?k+'#'+c[k]:k})}
// the class of line i of vehicle n in data d: the night's choice, else yours (no night), else the default; identifiers have no default
function vehPick(d,s,v,n,i,ln){const ok=p=>p&&(ln.opts.includes(p)||(ln.alts||[]).includes(p)||d.items[p]||STORES.extra[p]);
  const own=s.picks?.[d.tab.gid+'|'+stVk(v,n)]?.[i],p=d.night?d.night.veh?.[stVk(v,n)]?.picks?.[stLineKeys(v)[i]]:own;
  if(d.night&&stIsOr(ln)&&ok(own))return own;
  if(ok(p))return p;return ln.how==='skip'||ln.ident?null:ln.opts[0]||null}
function vehOff(d,s,v,n){if(d.night){const off=new Set(d.night.veh?.[stVk(v,n)]?.off||[]),lk=stLineKeys(v);return new Set(lk.map((k,i)=>off.has(k)?i:-1).filter(i=>i>=0))}return new Set(s.off?.[d.tab.gid+'|'+stVk(v,n)]||[])}
const curN=s=>STORES.data.vehicles.findIndex((v,n)=>storesKey(v,n)===s.cur);
function storesPick(s,i,ln){const n=curN(s);return vehPick(STORES.data,s,STORES.data.vehicles[n],n,i,ln)}
// a change to the night is saved for everyone at once
async function stNightSet(n,fn){const d=STORES.data,v=d.vehicles[n],night=JSON.parse(JSON.stringify(d.night||{})),veh=night.veh=night.veh||{},x=veh[stVk(v,n)]=veh[stVk(v,n)]||{picks:{},off:[]};
  fn(x,stLineKeys(v));const payload={veh};if(await saveEntry('setting',`stnight|${d.tab.gid}|${d.night.date}`,payload)){d.night={...d.night,...payload};route(true)}}
/* RLC (Ratworks Royal Logistics Corps): its preset import reads 'RLC-presets!^name!class!amount!…' and replaces all presets of the player.
   So the export always carries every vehicle of every stores tab, with your picks and unticked lines */
const rlcName=(tab,v)=>[tab.name.replace(/\s*stores\s*/i,' ').trim(),/^stores$/i.test(v.unit)?'':v.unit,v.role].filter(Boolean).join(' - ').replace(/[!^]/g,'').replace(/\s+/g,' ').trim();
async function rlcExport(only){const s=storesStore(),tabs=STORES.data.tabs||[STORES.data.tab],out=['RLC-presets'],names=new Set();let nv=0;
  // every tab; the A/B Coy tab once per company, with that company's identifiers
  const get=(gid,coy)=>gid===STORES.data.tab.gid&&STORES.data.night?.date===coy?STORES.data:fetch('/api/stores?tab='+encodeURIComponent(gid)+'&night='+coy).then(r=>r.ok?r.json():null);
  // only: the vehicle shown, as one preset
  const first=only!=null?[STORES.data]:await Promise.all(tabs.map(t=>get(t.gid,'A'))),all=[];
  if(only!=null)all.push(STORES.data);else for(const d of first){if(!d)continue;all.push(d);for(const c of (d.night?.coys||[]).slice(1)){const x=await get(d.tab.gid,c);if(x)all.push(x)}}
  all.forEach(d=>{if(!d)return;const sfx='',tabN={...d.tab,name:tabLabel(d)};d.vehicles.forEach((v,n)=>{if(only!=null&&n!==only)return;const off=vehOff(d,s,v,n),sum=new Map();
    v.lines.forEach((ln,i)=>{if(off.has(i))return;const c=vehPick(d,s,v,n,i,ln),q=Math.round(ln.qty||1);if(c&&q>0)sum.set(c,(sum.get(c)||0)+q)});
    if(!sum.size)return;const L=colLabel(d,v,n),base=[tabN.name.replace(/\s*stores\s*/i,' ').trim(),L.who].join(' - ').replace(/[!^]/g,'').replace(/\s+/g,' ').trim()+sfx+(L.what?' ['+L.what.replace(/[!^]/g,'')+']':'');let nm=base,k=2;while(names.has(nm))nm=base+' '+k++;names.add(nm);nv++;
    out.push('^'+nm);sum.forEach((q,c)=>{if(!/[!^]/.test(c))out.push(c,String(q))})})});
  return{text:out.join('!'),count:nv,tabs:first.filter(Boolean).length}}
// SQF commands per slot: weapons, backpacks and magazines have their own cargo command, the rest are items
const SQF_CMD=sl=>sl==='magazine'?'addMagazineCargoGlobal':['primary','handgun','launcher','binocular'].includes(sl)?'addWeaponCargoGlobal':sl==='backpack'?'addBackpackCargoGlobal':'addItemCargoGlobal';
const sqfStr=t=>'"'+String(t).replace(/"/g,'""')+'"';
function storesBuild(v,s){const off=vehOff(STORES.data,s,v,curN(s)),it=c=>storesItem(c)||{c,n:c,s:'item',m:0};
  const take=[],left=[],noid=[];v.lines.forEach((ln,i)=>{if(off.has(i))return;const c=storesPick(s,i,ln);if(c)take.push({c,n:ln.qty||1,e:it(c)});else if(ln.ident)noid.push(ln);else left.push(ln)});
  const sum=new Map();take.forEach(t=>{const x=sum.get(t.c);if(x)x.n+=t.n;else sum.set(t.c,{...t})});
  const mass=[...sum.values()].reduce((a,t)=>a+(t.e.m||0)*t.n,0);
  const lines=['private _v = if (!isNil "_this" && {_this isEqualType []} && {count _this > 1} && {!isNull (_this select 1)}) then {_this select 1} else {cursorObject};',
    'if (isNull _v) exitWith {hint "Look at the vehicle"};'];
  if(s.empty)lines.push('clearItemCargoGlobal _v; clearMagazineCargoGlobal _v; clearWeaponCargoGlobal _v; clearBackpackCargoGlobal _v;');
  sum.forEach(t=>lines.push(`_v ${SQF_CMD(t.e.s)} [${sqfStr(t.c)}, ${t.n}];`));
  lines.push(`hint ${sqfStr('Stores loaded: '+v.role)};`);
  return{text:lines.join('\n'),mass,count:sum.size,left,noid}}
// ---------- RLC presets: kept in the cockpit (Admin, JAC HQ); the Stores page copies them, each with its vehicle's identifier ----------
const PR={d:null,loading:false,err:null,draft:null,req:{},q:{},found:{},cur:null,coy:'A',labels:{},ml:{},mc:{}};
async function prLoad(){if(PR.loading)return;PR.loading=true;try{const r=await fetch('/api/presets',{cache:'no-store'});if(!r.ok)throw new Error(r.status);PR.d=await r.json();PR.err=null}catch(e){PR.err=String(e.message||e)}PR.loading=false;route(true)}
const prName=c=>PR.d?.names?.[c]||PR.labels[c]||PR.d?.labels?.[c]||PR.found.names?.[c]||c;
// the presets setting: the list and the labels of items typed in by hand that it uses
const prPayload=list=>{const all={...(PR.d?.labels||{}),...PR.labels},used=new Set(list.flatMap(p=>p.items.map(x=>x[0])));return {list,labels:Object.fromEntries(Object.entries(all).filter(([c])=>used.has(c)))}};
// every stores column once (A/B Coy tab once), to link a preset to: its identifier and its vehicle come from there
function prCols(){const seen=new Set(),out=[];(SST.list||[]).forEach(d=>d.vehicles.forEach((v,n)=>{const key=d.tab.gid+'|'+stVk(v,n);if(seen.has(key)||stOff(v))return;seen.add(key);const L=colLabel(d,v,n);
  out.push({key,label:`${d.tab.name.replace(/\s*stores\s*/i,' ').trim()}: ${vNice((L.sheet||L.who)+(L.what?' – '+L.what:''))}`,words:`${d.tab.name} ${L.who} ${L.sheet}`})}));return out}
// a preset's name to a stores column ('A/B COY PLT SGT' -> A/B Coy Stores, Platoon Sgt)
function prGuess(name,cols){const al={plt:'platoon',sgt:'sergeant',coy:'coy',mech:'mechanised section commanders',guns:'fsg',med:'med medical company',cqms:'cqsm cqms',csm:'csm company sergeant major',chinook:'chinook'};
  const ws=t=>new Set(t.toLowerCase().replace(/3med/g,'3 med').replace(/[^a-z0-9/ ]+/g,' ').split(/\s+/).flatMap(w=>[w,...(al[w]||'').split(' ')]).filter(w=>w&&!['stores','no','boxes','the','of','vehicle','1','2','3','7','/'].includes(w)));
  const want=ws(name);let best=null,score=0;cols.forEach(c=>{const have=ws(c.words);const sc=[...want].filter(w=>have.has(w)).length/want.size;if(sc>score){score=sc;best=c.key}});return score>=0.6?best:null}
const prList=()=>PR.draft||(PR.d?.list||[]).map(p=>({...p,items:p.items.map(x=>[...x])}));
function prDiff(a,b){const A=new Map(a.map(([c,q])=>[c,q])),B=new Map(b.map(([c,q])=>[c,q])),out=[];
  B.forEach((q,c)=>{if(!A.has(c))out.push(`+ ${q}x ${prName(c)}`);else if(A.get(c)!==q)out.push(`${prName(c)}: ${A.get(c)} → ${q}`)});A.forEach((q,c)=>{if(!B.has(c))out.push(`− ${q}x ${prName(c)}`)});return out}
// our preset against the stores sheet (the master): what only we have, what only the sheet has, and different counts
function prVsSheet(p){const sh=PR.d?.sheet?.[p.id];if(!sh)return null;const A=new Map(sh.map(([c,q])=>[c.toLowerCase(),[c,q]])),B=new Map(p.items.map(([c,q])=>[c.toLowerCase(),[c,q]])),r={ours:[],sheet:[],qty:[]};
  B.forEach(([c,q],k)=>{if(!A.has(k))r.ours.push(`${q}x ${prName(c)}`);else if(A.get(k)[1]!==q)r.qty.push(`${prName(c)}: sheet ${A.get(k)[1]}, ours ${q}`)});A.forEach(([c,q],k)=>{if(!B.has(k))r.sheet.push(`${q}x ${prName(c)}`)});
  r.n=r.ours.length+r.sheet.length+r.qty.length;return r}
const prItems=p=>p.sheet&&PR.d?.sheet?.[p.id]?PR.d.sheet[p.id]:p.items;
async function prCopy(id,coy,btn){if(btn?.disabled)return;if(btn)btn.disabled=true;busy(1);try{const r=await fetch(`/api/presets/rlc?id=${encodeURIComponent(id||'')}&coy=${coy||''}`,{cache:'no-store'});if(!r.ok)throw new Error(r.status);const x=await r.json();
  try{await navigator.clipboard.writeText(x.text);toast(id?'Copied the preset. RLC: paste, Import':`Copied ${x.count} presets. RLC: paste, Import`)}catch(err){const ta=document.createElement('textarea');ta.value=x.text;ta.className='stores-cmd';ta.rows=4;ta.readOnly=true;btn?.after(ta);ta.focus();ta.select();toast('Selected, press Ctrl+C')}}
  catch(e){toast('Could not build the presets')}finally{if(btn)btn.disabled=false;busy(-1)}}

function renderStores(){
  if(MODE!=='server')return pageHead('Stores')+'<p class="empty">Only on the cockpit server</p>';
  if(!PR.d){if(!PR.loading&&!PR.err)prLoad();return pageHead('Stores')+`<p class="empty ${PR.err?'':'loading'}">${PR.err?'Could not read the presets':'Reading the presets…'}</p>`}
  if(!SST.list&&!SST.loading)sstLoad();
  const how=`In the RLC store: paste into the presets field and press Import (that replaces your saved RLC presets). Then pick the vehicle as inventory, the preset, and Append`;
  const lst=PR.d.list.filter(p=>p.items.length),cur=lst.find(p=>p.id===PR.cur)||lst.find(p=>p.col)||lst[0];
  const st=cur?.col?(SST.list||[]).filter(d=>d.tab.gid===cur.col.split('|')[0]):[],coys=st[0]?.night?.coys||[],coy=coys.includes(PR.coy)?PR.coy:coys[0]||null;
  const d=st.find(x=>!coys.length||x.night?.date===coy),vk=cur?.col?.split('|').slice(1).join('|'),n=d?d.vehicles.findIndex((v,i)=>stVk(v,i)===vk):-1,sp=d&&n>=0?d.spawn?.veh?.[vk]:null;
  const what=p=>{if(!p.col)return '';const x=(SST.list||[]).find(y=>y.tab.gid===p.col.split('|')[0]);if(!x)return '';const k=p.col.split('|').slice(1).join('|'),i=x.vehicles.findIndex((v,j)=>stVk(v,j)===k);return i>=0?colLabel(x,x.vehicles[i],i).what:''};
  return `${pageHead('Stores',`The RLC presets: all at once, or one vehicle`)}
    <section><div class="card" style="padding:16px;display:grid;gap:10px">
      <button class="btn ${isMember()?'primary':''}" data-prcopy="" style="justify-self:start;min-width:280px">Copy everything</button>
      <span class="meta">All ${lst.length} presets${lst.some(p=>p.col&&(SST.list||[]).some(x=>x.tab.gid===p.col.split('|')[0]&&x.night?.coys?.length))?', the A/B Coy ones once for each company':''}, each with its vehicle's identifier. Nothing below needs choosing for this</span>
      <p class="note-line flush">${how}</p></div></section>
    <section><div class="head"><h2>One vehicle</h2></div>
      <div class="seg" role="group" aria-label="Preset" style="flex-wrap:wrap;height:auto">${lst.map(p=>`<button aria-pressed="${p===cur}" data-prpick="${esc(p.id)}" style="height:auto;padding:6px 12px;text-align:left;display:grid"><span>${esc(p.name)}</span>${what(p)?`<span class="meta">${esc(what(p))}</span>`:''}</button>`).join('')}</div></section>
    ${cur?`${coys.length?`<div class="st-night card"><div class="seg" role="group" aria-label="Company">${coys.map(c=>`<button aria-pressed="${c===coy}" data-prcoy="${c}">${c} Coy</button>`).join('')}</div><span class="meta" style="flex:1">Your company</span></div>`:''}
    <section><div class="head"><h2>Spawn</h2></div><div class="card" style="padding:16px;line-height:1.6">${sp?.by?.length?`<span class="meta" style="color:inherit">${spawnLines(d,sp,false)}</span>`:`<span class="meta">${cur.col?(SST.list?'Not in the vehicle list':'Reading…'):'This preset has no vehicle'}</span>`}</div></section>
    <section><div class="head"><h2>RLC preset</h2></div><div class="card" style="padding:16px;display:grid;gap:10px">
      <button class="btn ${isMember()?'':'primary'}" data-prcopy="${esc(cur.id)}" style="justify-self:start;min-width:280px">Copy only ${esc(cur.name)}${coy?' ('+coy+' Coy)':''}</button><span class="meta">${prItems(cur).length} items, one preset. Paste and Import it the same way</span></div></section>
    <details class="st-list"><summary class="head" style="cursor:pointer"><h2 style="display:inline">What is in it</h2> <span class="meta">${prItems(cur).length} items${cur.sheet?', as the stores sheet has it':''}</span></summary>
      <div class="card list">${prItems(cur).map(([c,q])=>`<div class="row" style="grid-template-columns:44px minmax(0,1fr) minmax(0,1fr)"><span class="mono">${q}x</span><span class="t">${esc(prName(c))}</span><span class="mono meta">${esc(c)}</span></div>`).join('')}</div></details>`:''}`}
document.addEventListener('click',e=>{const b=e.target.closest('[data-prcopy],[data-prpick],[data-prcoy]');if(!b||!PR.d)return;const d=b.dataset;
  if(d.prpick){PR.cur=d.prpick;route(true);return}
  if(d.prcoy){PR.coy=d.prcoy;route(true);return}
  if(d.prcopy!=null)prCopy(d.prcopy,d.prcopy?(()=>{const p=PR.d.list.find(x=>x.id===d.prcopy);const st=p?.col?(SST.list||[]).find(x=>x.tab.gid===p.col.split('|')[0]):null;return st?.night?.coys?.length?(st.night.coys.includes(PR.coy)?PR.coy:'A'):''})():'',b)});
