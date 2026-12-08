/* JAC Cockpit: CEFO page: a role's loadout as an ACE arsenal import. */
'use strict';
/* ---------- CEFO loadout: a CEFO tab (JAC & 3 MED by default) as an ACE arsenal import ---------- */
// /api/cefo?tab=<gid> reads a CEFO tab, matches every line to Arma classes and adds the tab's Important information
// (arsenal/cefo-info.json), the changelog, personal helmets, berets and the missions' uniforms, vests and backpacks.
// Two ways: the basic CEFO as it is, or step by step (choices, helmet, uniform/vest/backpack, extras), saved for you.
// What the CEFO said when you saved is kept; when it changes the page says what changed and walks you through it.
const CEFO={data:null,loading:false,err:null,wiz:null,mineAt:null,mineLoading:false,pending:null};
const JAC_CEFO_GID='1293904544';
// {v:3, tab, roles:{gid: roleKey}, kits:{roleKey: {basic, picks:{lineKey: class}, free:{slot: class}, soft, extras:{id: true|class}, saved, snap:{lines:[[key,qty]], log}}}}
function cefoStore(){let s=store('jac-cefo-v3');if(!s){const o=store('jac-cefo-v1')||{};s={v:3,tab:o.tab,roles:o.roles||{},kits:{}}}s.roles=s.roles||{};s.kits=s.kits||{};return s}
function cefoSave(s,sync=true){s.at=new Date().toISOString();store('jac-cefo-v3',s);if(sync&&isMember()){clearTimeout(cefoSave.t);cefoSave.t=setTimeout(()=>sendJSON('/api/cefo/mine',{mine:s},'PUT').then(r=>{if(!r.ok)toast('Could not save your loadout on the server')}),400)}}
// members get their loadouts from the server, so they follow them to other browsers
async function cefoMine(){if(!isMember()||CEFO.mineLoading||CEFO.mineAt)return;CEFO.mineLoading=true;
  try{const r=await fetch('/api/cefo/mine',{cache:'no-store'});if(r.ok){const j=await r.json(),loc=cefoStore();
    if(j.mine&&(!loc.at||j.mine.at>=loc.at))store('jac-cefo-v3',{...j.mine,kits:j.mine.kits||{},roles:j.mine.roles||{}});else if(Object.keys(loc.kits).length)cefoSave(loc)}}catch(e){}
  CEFO.mineAt=Date.now();CEFO.mineLoading=false;if(['cefo','admin'].includes(state.view))route(true)}
async function cefoLoad(fresh){if(CEFO.loading)return;CEFO.loading=true;CEFO.err=null;busy(1);const tab=cefoStore().tab||'';
  try{const r=await fetch(`/api/cefo?tab=${encodeURIComponent(tab)}${fresh?'&fresh=1':''}`,{cache:'no-store'});
    if(r.status===404&&tab){const s=cefoStore();delete s.tab;cefoSave(s,false);CEFO.loading=false;busy(-1);return cefoLoad(fresh)}
    if(!r.ok)throw new Error(r.status);CEFO.data=await r.json()}
  catch(e){CEFO.err=String(e.message||e)}CEFO.loading=false;busy(-1);if(['cefo','admin','setup'].includes(state.view))route(true)}
const cefoKey=r=>(CEFO.data?.tab?.gid||'')+'|'+r.unit+' / '+r.role;
// a small select for the other tabs of a kind; the JAC & 3 MED tab stays first
const tabPick=(data,attr,label)=>data.tabs.length>1?`<label class="tab-pick"><span class="meta">${label}</span><select ${attr}>${[...data.tabs].sort((a,b)=>(b.gid===data.tab.gid&&data.tab.default)-(a.gid===data.tab.gid&&data.tab.default)||/JAC/.test(b.name)-/JAC/.test(a.name)).map(t=>`<option value="${esc(t.gid)}" ${t.gid===data.tab.gid?'selected':''}>${esc(t.name)}</option>`).join('')}</select></label>`:'';
const cefoItem=c=>CEFO.data?.items[c]||null;
const itName=c=>cefoItem(c)?.n||c;
// the role that fits the signed-in person: ALIC JTAC or FAC, No. 18 pilot or crew, 662 pilot or gunner
function cefoGuessRole(roles){const rows=ME?.orbat||[];
  const want=rows.map(p=>{const sq=baseSq(p),pos=(p.pos||'')+' '+(p.rank||'');
    if(sq==='ALIC')return['ALIC',/JTAC|LCpl/i.test(pos)?'JTAC':'FAC'];
    if(sq==='No. 662')return['662',/gunner|cpg/i.test(pos)?'Gunner':'Pilot'];
    if(sq==='No. 18')return['No. 18',/acr|SuT/i.test(p.rank||'')?'Crew':'Pilot'];
    if(sq==='JAC HQ')return['No. 18','Pilot'];return null}).filter(Boolean);
  for(const[u,ro]of want){const r=roles.find(x=>x.unit.includes(u)&&x.role===ro);if(r)return cefoKey(r)}
  return cefoKey(roles[0])}
function cefoRole(){const s=cefoStore(),roles=CEFO.data.roles,gid=CEFO.data.tab.gid;let r=s.roles[gid];
  if(!r||!roles.some(x=>cefoKey(x)===r))r=CEFO.data.tab.default?cefoGuessRole(roles):cefoKey(roles[0]);return roles.find(x=>cefoKey(x)===r)}
// a line is known by its words (a second line with the same words gets #2), so picks survive lines moving or counts changing
function lineKeys(role){const n={};return role.lines.map(l=>{const k=l.text.toLowerCase().replace(/\s+/g,' ').trim();n[k]=(n[k]||0)+1;return n[k]>1?k+'#'+n[k]:k})}
// the choices of a line: its classes, for a pilot helmet also every personal 4IB helmet
const CHOICE_RX=/^\s*choose\s*:|\s+or\s+|(?<!\bw)\s*\/\s*/i;
// what a unit may wear (Setup, Helmets / Uniforms); a unit with nothing set may wear everything
// only the JAC units are set (No. 18, No. 662, ALIC); 3 Medical Regiment wears what its CEFO says
const wearUnit=u=>!/3\s*Med/i.test(u);
// JAC and 3 Med always carry 35 kg+: the CEFO's weight restriction line does not apply to them (user 2026-12-07)
const noWeightRule=()=>/JAC|3\s*MED/i.test(CEFO.data?.tab?.name||'');
const wearList=(kind,role)=>wearUnit(role.unit)?CEFO.data.wear?.[kind]?.[role.unit]||null:null;
const wearOk=(kind,role,c)=>{if(wearNa(kind,role.unit,c))return false;if(kind==='helmet'&&cefoHelmets(role.unit).has(c))return true;const l=wearList(kind,role);return !l||l.includes(c)};
// a line's choices: its classes (the CEFO's own always), for a helmet line also the personal 4IB helmets; only what the unit may wear
function lineOpts(ln,role){const o=[...ln.opts];if(ln.personal)(CEFO.data.helmets||[]).forEach(h=>{if(!o.includes(h.c))o.push(h.c)});
  const kind=ln.personal?'helmet':ln.how==='free'?cefoItem(ln.opts[0])?.s:null;return kind?o.filter((c,i)=>i===0&&!ln.personal||wearOk(kind,role,c)||c===ln.opts[0]):o}
// a personal helmet: yours (Setup, Personal helmets; else the name on the helmet), else the CEFO's
const myHelmet=()=>{const me=ME?.orbat?.[0]?.name;return me?(CEFO.data.helmets||[]).find(h=>h.owner&&nameKey(h.owner)===nameKey(me)):null};
// your own helmet is the default where the CEFO names a 4IB pilot helmet; elsewhere (IHADSS) it is offered, the CEFO's stays first
// the default of a line, picked smartly where it can:
// helmet: your own if your unit may wear it (where the CEFO names a 4IB helmet), the doctor's helmet for a doctor or MERT medic,
// else the CEFO's first that the unit may wear; free uniform: the best fit of the unit (flight suit for pilot or crew)
function lineDefault(ln,role){
  if(ln.personal){const own=myHelmet(),pos=((ME?.orbat||[]).map(p=>p.pos||'').join(' ')),o=lineOpts(ln,role);
    if(own&&/^4IB_/i.test(ln.opts[0]||'')&&o.includes(own.c))return own.c;
    if(/doctor|\bdr\b|mert|medic/i.test(pos)&&o.includes('4IB_Doctor'))return '4IB_Doctor';
    return ln.opts.find(c=>wearOk('helmet',role,c))||ln.opts[0]||null}
  if(ln.how==='free'&&cefoItem(ln.opts[0])?.s==='uniform'){const rk=uniformRank(role),o=lineOpts(ln,role).filter(c=>wearOk('uniform',role,c)).sort((a,b)=>rk(a)-rk(b));if(o.length)return o[0]}
  // any uniform line: the unit's own uniform wins where the CEFO names another unit's (FAC/JTAC get their titled RAFR UBAC)
  if(cefoItem(ln.opts[0])?.s==='uniform'){const rk=uniformRank(role),o=[...new Set([...ln.opts,...(CEFO.data.free?.uniform||[]).map(x=>x.c)])].filter(c=>cefoItem(c)&&wearOk('uniform',role,c)).sort((a,b)=>rk(a)+(/_Rolled/i.test(a)?.5:0)-rk(b)-(/_Rolled/i.test(b)?.5:0));
    if(o.length&&rk(o[0])<rk(ln.opts[0]))return o[0]}
  return ln.opts[0]||null}
const info=kind=>(CEFO.data.info||[]).filter(x=>x.kind===kind);
const forRole=(x,role)=>!x.roles||new RegExp(x.roles,'i').test(role.role);
// the softcap everyone carries: the beret of the unit (by rank for the RAF and RAMC), else a boonie
function softDefault(role){const b=c=>(CEFO.data.berets||[]).find(x=>x.c.toLowerCase()===c.toLowerCase())?.c,rk=(ME?.orbat?.[0]?.rank)||'',u=role.unit;
  // set in Setup (Beret by rank) and allowed for the unit
  const set=rankBeret(role);if(set)return set;
  const off=/^(Plt Off|Fg Off|Flt Lt|Sqn Ldr|Wg Cdr|Gp Capt|Air Cdre|2Lt|Lt|Capt|Maj|Lt Col|Col)\b/.test(rk),wo=/^(WO|MAcr)/i.test(rk);
  const c=/662|AAC/.test(u)?b('4IB_Beret_AAC'):/Medical|RAMC|3 MED/i.test(u)?b(off?'4IB_Beret_RAMCoff':'4IB_Beret_RAMC'):/SCOTS|RSDG/i.test(u)?b('4IB_Beret_RSDG'):/YORK|Infantry/i.test(u)?b('4IB_Beret_YORKS'):/12 MI/i.test(u)?b('4IB_Beret_12MI'):b(off?'4IB_Beret_RAFoff':wo?'4IB_Beret_RAFwo':'4IB_Beret_RAFenl');
  return (c&&wearOk('beret',role,c)?c:softOpts(role,true)[0])||c||info('softcap')[0]?.pick?.[0]||null}
const SOFT_RX=/beret|boonie|bushhat/i;
// the beret set for your rank in Setup (Beret by rank), if your unit may wear it
const rankBeret=role=>{if(!wearUnit(role.unit))return null;const c=CEFO.data.wear?.rank?.[(ME?.orbat?.[0]?.rank)||''];return c&&wearOk('beret',role,c)?c:null};
// uniforms of the role's own unit first: its flight suit (No. 18 pilot or crew, 662), then its UBAC and rolled UBAC
function uniformRank(role){const u=role.unit,r=role.role;
  const own=/No\. 18/.test(u)?[new RegExp('^Flight_Suit_RAF1_uniform_'+(/crew/i.test(r)?'Crew':'Pilot'),'i'),/^Flight_Suit_RAF1/i,/_RAF$/i]
    :/662/.test(u)?[/^Flight_Suit_AAC/i,/_AAC$/i]:/ALIC/.test(u)?[new RegExp('_RAFR_'+(/jtac/i.test(r)?'JTAC':'FAC')+'$','i'),/_RAFR(_\w+)?$/i]
    :/Medical|3 MED|RAMC/i.test(u)?[/_RAMS$/i]:/SCOTS|RSDG/i.test(u)?[/_SDG$/i]:/YORK|Infantry/i.test(u)?[/_RYorks$/i]:/12 MI/i.test(u)?[/_12MI$/i]:/JAC HQ/.test(u)?[/_RAF$/i]:[];
  return c=>{const i=own.findIndex(x=>x.test(c));return i<0?(/^BZD_UBAC(_Rolled)?$/i.test(c)?50:99):i}}
function softOpts(role,raw){const o=[...(CEFO.data.berets||[]).map(x=>x.c),...(info('softcap')[0]?.pick||[])].filter(c=>wearOk('beret',role,c));if(raw)return o;const d=softDefault(role);return[...new Set([d,...o].filter(Boolean))]}
// what the loadout holds: the CEFO's lines with your picks, then the information lines
function cefoLines(role,kit){const keys=lineKeys(role),k=kit&&!kit.basic?kit:{},out=[],warn=[];
  const ehp=info('swap')[0],free=info('free')[0];
  role.lines.forEach((ln,i)=>{if(ln.how==='skip')return;const p=k.picks?.[keys[i]];let c=p&&lineOpts(ln,role).includes(p)?p:lineDefault(ln,role);
    if(!c){warn.push(`${ln.text}: not found in the arsenal`);return}
    if(ehp&&k.extras?.[ehp.id]&&ehp.from.includes(c))c=ehp.to;
    const sl=cefoItem(c)?.s;if(free&&k.free?.[sl]&&['uniform','vest','backpack'].includes(sl)&&!out.some(x=>x.freed===sl)){c=k.free[sl];out.push({qty:ln.qty,c,text:ln.text,freed:sl});return}
    out.push({qty:ln.qty,c,text:ln.text})});
  if(free)['uniform','vest','backpack'].forEach(sl=>{if(k.free?.[sl]&&!out.some(x=>cefoItem(x.c)?.s===sl))out.push({qty:1,c:k.free[sl],text:`${sl[0].toUpperCase()+sl.slice(1)} (your choice)`,freed:sl})});
  info('add').forEach(x=>x.items.forEach(([c,n])=>{if(!out.some(l=>l.c===c))out.push({qty:n,c,text:x.text,info:1})}));
  // the softcap: the column's own beret if it has one (your pick replaces it), else one is added
  info('softcap').forEach(x=>{const own=out.find(l=>SOFT_RX.test(l.c));if(own){own.c=k.soft||rankBeret(role)||own.c;return}const c=k.soft||softDefault(role);if(c)out.push({qty:1,c,text:'Softcap (beret or boonie)',info:1})});
  info('extra').filter(x=>forRole(x,role)).forEach(x=>{const v=k.extras?.[x.id];if(!v)return;
    if(x.pick){const c=x.pick.includes(v)?v:x.pick[0];out.push({qty:1,c,text:x.label,info:1})}else x.items.forEach(([c,n])=>out.push({qty:n,c,text:x.label,info:1}))});
  info('when').forEach(x=>{if(out.some(l=>x.if.includes(l.c)))x.items.forEach(([c,n])=>out.push({qty:n,c,text:x.text,info:1}))});
  return{lines:out,warn}}
const KG=m=>m*0.0453592;
// the ACE arsenal import: weapons with their attachments and first magazine, worn items, the rest packed into the containers
function cefoPack(list){
  const lines=list.map(l=>({...l})),it=c=>cefoItem(c)||{c,n:c,s:'item',m:0},L=Array(10).fill(null),warn=[];
  const take=slot=>{const l=lines.find(x=>!x.used&&it(x.c).s===slot);if(l){l.used=1;l.left=(l.qty||1)-1}return l};
  const weapon=slot=>{const l=take(slot);if(!l)return[];const w=it(l.c),lc=a=>a.toLowerCase(),out=[w.c,'','','',[],[],''];
    [['muzzle','muz',1],['pointer','ptr',2],['optic','opt',3],['bipod','bip',6]].forEach(([s2,k,ix])=>{const a=lines.find(x=>it(x.c).s===s2&&(x.left??x.qty)>0&&(w[k]||[]).includes(lc(x.c)));if(a){out[ix]=a.c;a.left=(a.left??a.qty)-1}});
    const mag=lines.find(x=>it(x.c).s==='magazine'&&(x.left??x.qty)>0&&(w.mags||[]).includes(x.c));if(mag){out[4]=[mag.c,it(mag.c).ammo||1];mag.left=(mag.left??mag.qty)-1}
    const ugl=lines.find(x=>it(x.c).s==='magazine'&&(x.left??x.qty)>0&&(w.ugl||[]).includes(x.c));if(ugl){out[5]=[ugl.c,it(ugl.c).ammo||1];ugl.left=(ugl.left??ugl.qty)-1}
    return out};
  L[0]=weapon('primary');L[1]=weapon('launcher');L[2]=weapon('handgun');
  const worn={};['uniform','vest','backpack'].forEach(sl=>{const l=take(sl);worn[sl]=l?l.c:''});
  const head=take('headgear'),face=take('facewear'),bino=take('binocular'),nvg=take('nvg');
  L[6]=head?head.c:'';L[7]=face?face.c:'';L[8]=bino?[bino.c,'','','',[],[],'']:[];
  const one=sl=>{const l=take(sl);return l?l.c:''};
  L[9]=[one('map'),one('gps'),'',one('compass'),one('watch'),nvg?nvg.c:''];
  const box={uniform:{c:worn.uniform,cap:it(worn.uniform).load||0,used:0,items:[]},vest:{c:worn.vest,cap:it(worn.vest).load||0,used:0,items:[]},backpack:{c:worn.backpack,cap:it(worn.backpack).load||0,used:0,items:[]}};
  const order=e=>e.s==='magazine'?['vest','uniform','backpack']:(e.m>=10||['primary','handgun','launcher','binocular','uniform','vest','headgear'].includes(e.s))?['backpack','vest','uniform']:['uniform','vest','backpack'];
  const add=(b,e,n)=>{const ex=b.items.find(x=>x.c===e.c);if(ex)ex.n+=n;else b.items.push({c:e.c,e,n});b.used+=e.m*n};
  lines.forEach(l=>{let n=l.left??l.qty;if(n<=0)return;const e=it(l.c);
    for(const k of order(e)){const b=box[k];if(!b.c||n<=0)continue;const fit=e.m>0?Math.floor((b.cap-b.used)/e.m+1e-9):n,put=Math.max(0,Math.min(n,fit));if(put){add(b,e,put);n-=put}}
    if(n>0){const k=['backpack','vest','uniform'].find(k=>box[k].c);if(k){add(box[k],e,n);warn.push(`${n}x ${e.n} does not fit, packed into the ${k} anyway`)}else warn.push(`${n}x ${e.n}: no uniform, vest or backpack to carry it`)}});
  const entry=x=>x.e.s==='magazine'?[x.c,x.n,x.e.ammo||1]:['primary','handgun','launcher','binocular'].includes(x.e.s)?[[x.c,'','','',[],[],''],x.n]:x.e.s==='backpack'?[x.c,false]:[x.c,x.n];
  L[3]=box.uniform.c?[box.uniform.c,box.uniform.items.map(entry)]:[];L[4]=box.vest.c?[box.vest.c,box.vest.items.map(entry)]:[];L[5]=box.backpack.c?[box.backpack.c,box.backpack.items.map(entry)]:[];
  let mass=0;lines.forEach(l=>mass+=it(l.c).m*(l.qty||1));
  return{L,box,mass,warn,text:JSON.stringify(L)}}
function cefoBuild(role,kit){const{lines,warn}=cefoLines(role,kit),p=cefoPack(lines);p.warn=[...warn,...p.warn];p.lines=lines;return p}
// the CEFO as it stands, to compare with what it said when you saved
const snapOf=role=>({lines:role.lines.map((l,i)=>[lineKeys(role)[i],l.qty,l.text]),log:(CEFO.data.changelog||[]).slice(-1)[0]?.date||''});
function cefoDiff(role,kit){if(!kit?.snap)return null;const now=new Map(snapOf(role).lines.map(([k,q,t])=>[k,{q,t}])),was=new Map(kit.snap.lines.map(([k,q,t])=>[k,{q,t}]));
  const added=[...now].filter(([k])=>!was.has(k)).map(([k,v])=>({k,...v})),removed=[...was].filter(([k])=>!now.has(k)).map(([k,v])=>({k,...v})),
    count=[...now].filter(([k,v])=>was.has(k)&&was.get(k).q!==v.q).map(([k,v])=>({k,t:v.t,from:was.get(k).q,to:v.q}));
  // a pick that is no longer one of the line's choices (the line changed, or it was set for everyone)
  const keys=lineKeys(role),lost=kit.basic?[]:role.lines.map((ln,i)=>({ln,i,k:keys[i],p:kit.picks?.[keys[i]]})).filter(x=>x.p&&!lineOpts(x.ln,role).includes(x.p));
  const log=(CEFO.data.changelog||[]).filter(x=>x.date>(kit.snap.log||''));
  const n=added.length+removed.length+count.length+lost.length;return n||log.length?{added,removed,count,lost,log,n}:null}
// what needs your attention: the role you saved (or copied) last on this tab
function cefoAlert(){if(!CEFO.data)return null;const s=cefoStore();for(const r of CEFO.data.roles){const kit=s.kits[cefoKey(r)];const d=kit&&cefoDiff(r,kit);if(d)return{role:r,kit,d}}return null}
/* step by step: line choices, helmet, uniform/vest/backpack, softcap, extras, then the summary */
function cefoSteps(role,kit,only){const keys=lineKeys(role),st=[];
  const free=info('free')[0];
  // a step for the lines that leave a choice ('Choose: A or B', 'A/B') and for a personal helmet; other lines take their default
  const WEAR=['uniform','vest','backpack'],wearLine=ln=>free&&WEAR.includes(cefoItem(lineDefault(ln,role)||ln.opts[0])?.s);
  role.lines.forEach((ln,i)=>{if(ln.how==='skip'||wearLine(ln)&&!only)return;const o=lineOpts(ln,role);if(o.length<2||!(ln.personal||ln.how==='free'&&!free||ln.fixed||CHOICE_RX.test(ln.text)))return;if(only&&!only.has(keys[i]))return;
    st.push({id:'l:'+keys[i],kind:'line',i,k:keys[i],title:ln.personal?'Your helmet':ln.text,sub:ln.personal?`The CEFO says: ${ln.qty}x ${ln.text}. ${/^4IB_/i.test(ln.opts[0]||'')?'Pick your personal helmet if you have one':'Your personal helmet is here too'}`:`The CEFO says: ${ln.qty}x ${ln.text}`,opts:o,def:lineDefault(ln,role)})});
  if(!only){
    if(free){const sl=['uniform','vest','backpack'];sl.forEach(s=>{const base=cefoLines(role,{basic:1}).lines,cur=base.find(l=>cefoItem(l.c)?.s===s)?.c,
      fl=role.lines.find(l=>l.how==='free'&&cefoItem(l.opts[0])?.s===s),rk=s==='uniform'?uniformRank(role):()=>0,
      lo=role.lines.filter(l=>l.how!=='skip'&&cefoItem(lineDefault(l,role)||l.opts[0])?.s===s).flatMap(l=>lineOpts(l,role)),
      o=[...new Set([cur,...[...new Set([...lo,...(fl?fl.opts:[]),...(CEFO.data.free?.[s]||[]).map(x=>x.c)])].filter(c=>wearOk(s,role,c)).sort((a,b)=>rk(a)-rk(b))].filter(Boolean))];
      if(o.length>1)st.push({id:'f:'+s,kind:'free',slot:s,title:`Your ${s}`,sub:`${free.text} The first one is ${s==='uniform'&&cur&&role.lines.some(l=>cefoItem(l.opts[0])?.s==='uniform'&&l.opts[0]!==cur)?'the one of your unit':'what the CEFO says'}`,opts:o,def:cur})})}
    if(info('softcap').length){const cb=role.lines.map(l=>lineDefault(l,role)).find(c=>c&&SOFT_RX.test(c)),d=rankBeret(role)||cb||softDefault(role);
      st.push({id:'soft',kind:'soft',title:'Beret or boonie',sub:info('softcap')[0].text,opts:[...new Set([d,...softOpts(role)])],def:d})}
    const ex=info('extra').filter(x=>forRole(x,role)),ehp=info('swap')[0],hasPlugs=ehp&&cefoLines(role,{basic:1}).lines.some(l=>ehp.from.includes(l.c));
    if(ex.length||hasPlugs)st.push({id:'extras',kind:'extras',title:'Extras you may take',sub:'From the important information of the CEFO. Only what applies to you',ex,ehp:hasPlugs?ehp:null})}
  st.push({id:'done',kind:'done',title:'Your loadout'});return st}
function wizStart(role,mode){const s=cefoStore(),old=s.kits[cefoKey(role)],kit=JSON.parse(JSON.stringify(old&&!old.basic?old:{picks:{},free:{},extras:{}}));
  let only=null,diff=null;if(mode==='changes'){diff=cefoDiff(role,old);const keys=lineKeys(role),add=new Set(diff.added.map(x=>x.k));only=new Set([...keys.filter(k=>add.has(k)),...diff.lost.map(x=>x.k)])}
  CEFO.wiz={role:cefoKey(role),mode,kit,diff,steps:cefoSteps(role,kit,only),i:0,q:''};if(mode==='changes')CEFO.wiz.steps.unshift({id:'changes',kind:'changes',title:'What changed in the CEFO'});route(true);window.scrollTo({top:0,behavior:'smooth'})}
function wizValue(st,kit){if(st.kind==='line')return kit.picks[st.k]||st.def;if(st.kind==='free')return kit.free[st.slot]||st.def;if(st.kind==='soft')return kit.soft||st.def}
function wizSet(st,kit,v){if(st.kind==='line'){if(v===st.def)delete kit.picks[st.k];else kit.picks[st.k]=v}
  if(st.kind==='free'){if(v===st.def)delete kit.free[st.slot];else kit.free[st.slot]=v}if(st.kind==='soft'){if(v===st.def)delete kit.soft;else kit.soft=v}}
function wizSave(role){const w=CEFO.wiz,s=cefoStore(),kit={...w.kit,basic:w.mode==='changes'&&s.kits[w.role]?.basic?true:undefined,saved:new Date().toISOString(),snap:snapOf(role)};
  if(kit.basic){delete kit.picks;delete kit.free;delete kit.extras;delete kit.soft}
  else{const keys=lineKeys(role);Object.keys(kit.picks||{}).forEach(k=>{const i=keys.indexOf(k);if(i<0||!lineOpts(role.lines[i],role).includes(kit.picks[k]))delete kit.picks[k]})}
  s.kits[w.role]=kit;cefoSave(s);return kit}
function optRow(st,o,cur){const e=cefoItem(o),h=(CEFO.data.helmets||[]).find(x=>x.c===o);
  return `<label class="pick-row ${o===cur?'on':''}"><input type="radio" name="wiz" value="${esc(o)}" ${o===cur?'checked':''} data-wizpick>
    <span><span class="t">${esc(e?.n||h?.n||o)}${o===st.def?' <span class="pill">CEFO</span>':''}</span><span class="mono meta">${esc(o)}${e?` · ${KG(e.m||0).toFixed(1)} kg`:''}</span>${h?`<span class="meta">${h.owner?esc(h.owner)+(myHelmet()?.c===o?' (yours)':''):'Personal helmet, nobody assigned'}</span>`:''}</span></label>`}
function renderWizard(role){const w=CEFO.wiz,st=w.steps[w.i],kit=w.kit,last=w.i===w.steps.length-1,n=w.steps.length;
  let body='';
  if(st.kind==='changes'){const d=w.diff,li=(a,f)=>a.length?`<ul class="chg">${a.map(f).join('')}</ul>`:'';
    body=`${d.log.length?`<div class="chg-log">${d.log.map(x=>`<div><span class="mono">${esc(shortDate(new Date(x.date+'T12:00:00Z')))}</span> ${esc(x.text).replace(/\n/g,'<br>')}</div>`).join('')}</div>`:''}
      ${li(d.added,x=>`<li class="add">New: ${x.q}x ${esc(x.t)}</li>`)}${li(d.removed,x=>`<li class="del">No longer on the CEFO: ${x.q}x ${esc(x.t)}</li>`)}
      ${li(d.count,x=>`<li>${esc(x.t)}: ${x.from} → ${x.to}</li>`)}${li(d.lost,x=>`<li class="del">Your pick ${esc(itName(kit.picks[x.k]))} for “${esc(x.ln.text)}” is no longer a choice</li>`)}
      <p class="note-line">${w.steps.length>2?`Next: the ${w.steps.length-2} line${w.steps.length>3?'s':''} where you have to choose again. Everything else is updated for you`:'Nothing for you to choose. Finish to update your loadout'}</p>`}
  else if(['line','free','soft'].includes(st.kind)){const cur=wizValue(st,kit),many=st.opts.length>10,q=w.q.toLowerCase();
    const shown=many&&q?st.opts.filter(o=>(itName(o)+' '+o).toLowerCase().includes(q)||o===cur):st.opts;
    body=`${many?`<input type="search" data-wizq value="${esc(w.q)}" placeholder="Filter ${st.opts.length} options" style="width:100%">`:''}<div class="pick-list">${shown.map(o=>optRow(st,o,cur)).join('')}</div>`}
  else if(st.kind==='extras'){body=`<div class="pick-list">${st.ex.map(x=>{const v=kit.extras[x.id];return `<label class="pick-row ${v?'on':''}"><input type="checkbox" data-wizex="${esc(x.id)}" ${v?'checked':''}>
      <span><span class="t">${esc(x.label||x.text)}</span><span class="meta">${esc(x.ask||x.text)}</span>${x.pick&&v?`<select data-wizexpick="${esc(x.id)}" style="margin-top:6px">${x.pick.map(c=>`<option value="${esc(c)}" ${c===(x.pick.includes(v)?v:x.pick[0])?'selected':''}>${esc(itName(c))}</option>`).join('')}</select>`:''}</span></label>`}).join('')}
      ${st.ehp?`<label class="pick-row ${kit.extras[st.ehp.id]?'on':''}"><input type="checkbox" data-wizex="${esc(st.ehp.id)}" ${kit.extras[st.ehp.id]?'checked':''}><span><span class="t">${esc(st.ehp.label)}</span><span class="meta">${esc(st.ehp.text)}</span></span></label>`:''}</div>`}
  else{const out=cefoBuild(role,kit);body=`<p class="note-line flush">Saved for you${isMember()?' on the cockpit, so it follows you to other browsers':' in this browser'}. Copy it and Import it in the ACE arsenal. ${KG(out.mass).toFixed(1)} kg</p>
      ${out.warn.length?`<p class="note-line" style="color:var(--neg)">${out.warn.map(esc).join('<br>')}</p>`:''}
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" data-cefocopy="mine">Copy my loadout</button><button class="btn" data-wizclose>Close</button></div>`}
  return `<section><div class="card wiz"><div class="wiz-head"><span class="meta">${w.mode==='changes'?'CEFO changes':'Step by step'} · ${esc(role.unit)} ${esc(role.role)}</span><span class="meta">Step ${w.i+1} of ${n}</span></div>
    <div class="wiz-bar"><i style="width:${(w.i+1)/n*100}%"></i></div>
    <h2>${esc(st.title)}</h2>${st.sub?`<p class="note-line flush">${esc(st.sub)}</p>`:''}${body}
    ${last?'':`<div class="wiz-acts"><button class="btn" data-wizback ${w.i?'':'disabled'}>Back</button><span style="flex:1"></span><button class="link" data-wizclose>Cancel</button><button class="btn primary" data-wiznext>${w.i===n-2?'Finish and save':'Next'}</button></div>`}</div></section>`}
function renderCefo(){
  if(MODE!=='server')return pageHead('CEFO loadout')+'<p class="empty">Only on the cockpit server</p>';
  if(isMember()&&!CEFO.mineAt)cefoMine();
  if(!CEFO.data){if(!CEFO.loading&&!CEFO.err)cefoLoad();return pageHead('CEFO loadout','A CEFO column as an ACE arsenal import')+`<p class="empty">${CEFO.err?'Could not read the CEFO: '+esc(CEFO.err):'Reading the CEFO…'}</p>`.replace('class="empty"',CEFO.err?'class="empty"':'class="empty loading"')}
  const s=cefoStore(),roles=CEFO.data.roles,role=cefoRole(),k=cefoKey(role),kit=s.kits[k],custom=kit&&!kit.basic,units=[...new Set(roles.map(r=>r.unit))];
  if(CEFO.wiz&&CEFO.wiz.role!==k)CEFO.wiz=null;
  const basic=cefoBuild(role,null),mine=custom?cefoBuild(role,kit):null,shown=CEFO.wiz?cefoBuild(role,CEFO.wiz.kit):mine||basic,diff=cefoDiff(role,kit),alert=cefoAlert();
  const wt=noWeightRule()?null:info('weight')[0],lim=noWeightRule()?Infinity:wt?.kg?.[0]||30,kg=KG(shown.mass);
  const bar=(name,b)=>b.c?`<div class="cefo-box"><div class="head"><span>${name}</span><span class="mono">${Math.round(b.used)} / ${b.cap}</span></div><div class="cefo-bar"><i style="width:${Math.min(100,b.cap?b.used/b.cap*100:0)}%" class="${b.used>b.cap?'over':''}"></i></div><span class="meta">${esc(itName(b.c))}</span></div>`:`<div class="cefo-box"><span class="meta">No ${name.toLowerCase()}</span></div>`;
  const changed=custom?(()=>{const keys=lineKeys(role),n=[];role.lines.forEach((ln,i)=>{const p=kit.picks?.[keys[i]];if(p&&p!==lineDefault(ln,role))n.push(itName(p))});
    Object.values(kit.free||{}).forEach(c=>n.push(itName(c)));if(kit.soft)n.push(itName(kit.soft));info('extra').forEach(x=>{if(kit.extras?.[x.id])n.push(x.label)});if(kit.extras?.ehp)n.push('EHP');return n})():[];
  const tag={add:'In every loadout',extra:'Step by step, Extras',free:'Step by step',softcap:'In every loadout, beret by unit',when:'Added when it applies',swap:'Step by step, Extras',weight:'Shown with the weight'};
  const list=`<details class="card cefo-list"><summary>What is in the ${custom?'loadout':'basic CEFO'} (${shown.lines.length} lines)</summary><div class="list">${shown.lines.map(l=>{const e=cefoItem(l.c);
    return `<div class="row" style="grid-template-columns:44px minmax(0,1fr) minmax(0,1fr)"><span class="mono">${l.qty}x</span><span><span class="t">${esc(l.text)}</span>${l.info?'<span class="meta">From the important information</span>':''}</span><span><span class="meta">${esc(e?.n||l.c)}</span></span></div>`}).join('')}</div></details>`;
  const other=alert&&alert.role!==role?`<div class="banner viewing" style="margin-bottom:16px"><span style="flex:1">The CEFO changed for your ${esc(alert.role.unit)} ${esc(alert.role.role)} loadout</span><button class="btn" data-cefrole="${esc(cefoKey(alert.role))}">Show</button></div>`:'';
  return `${pageHead('CEFO loadout',`From the ${esc(role.unit)} ${esc(role.role)} column of the <a class="link" href="${esc(CEFO.data.sheet)}" target="_blank" rel="noopener">${esc(CEFO.data.tab.name)}</a>. Copy the basic CEFO, or go through your choices once and keep them`,`<div class="head-tools">${tabPick(CEFO.data,'data-ceftab','Other CEFO')}<button class="btn" data-cefoload>Re-read the CEFO</button></div>`)}
    <div class="cefo-roles">${units.map(u=>`<div><span class="meta">${esc(u)}</span><div class="seg" role="group" aria-label="${esc(u)}">${roles.filter(r=>r.unit===u).map(r=>`<button aria-pressed="${cefoKey(r)===k}" data-cefrole="${esc(cefoKey(r))}">${esc(r.role)}${s.kits[cefoKey(r)]&&cefoDiff(r,s.kits[cefoKey(r)])?' <i class="dot-alert" aria-label="changed"></i>':''}</button>`).join('')}</div></div>`).join('')}</div>
    ${other}
    <div class="cefo-grid"><div>
      ${diff&&!CEFO.wiz?`<div class="banner viewing" style="margin-bottom:16px"><span style="flex:1"><b>The CEFO changed</b> since you ${custom?'saved your loadout':'copied it'} ${kit.saved?shortDate(new Date(kit.saved)):''}: ${diff.n?`${diff.n} change${diff.n>1?'s':''}`:'a new changelog entry'}</span><button class="btn primary" data-cefochanges>What changed, what to adjust</button></div>`:''}
      ${CEFO.wiz?renderWizard(role):`<section><div class="cefo-ways">
        <div class="card way"><h3>Basic CEFO</h3><p class="note-line flush">Exactly the column, with the defaults for every choice and what everyone carries (helmet camera, beret). ${KG(basic.mass).toFixed(1)} kg</p>
          <div><button class="btn ${custom?'':'primary'}" data-cefocopy="basic">Copy basic CEFO</button></div></div>
        <div class="card way"><h3>My loadout</h3>${custom?`<p class="note-line flush">Saved ${shortDate(new Date(kit.saved))}${changed.length?`: ${esc(changed.slice(0,6).join(', '))}${changed.length>6?' and more':''}`:', same as the basic CEFO'}. ${KG(mine.mass).toFixed(1)} kg</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" data-cefocopy="mine">Copy my loadout</button><button class="btn" data-wizstart>Edit</button><button class="link" data-cefobasic>Back to basic</button></div>`
          :`<p class="note-line flush">Go through the choices once: weapon options, ${role.lines.some(l=>l.personal)?'your personal helmet, ':''}uniform, vest, backpack and the extras you may take. Saved for you</p><div><button class="btn" data-wizstart>Edit step by step</button></div>`}</div></div></section>`}
      ${list}</div>
      <aside class="cefo-side"><section><div class="head"><h2>Weight</h2><span class="mono" style="${kg>lim?'color:var(--neg)':''}">${kg.toFixed(1)} kg</span></div><div class="card" style="padding:16px;display:grid;gap:12px">
        ${bar('Uniform',shown.box.uniform)}${bar('Vest',shown.box.vest)}${bar('Backpack',shown.box.backpack)}
        ${shown.warn.length?`<div class="note-line" style="color:var(--neg)">${shown.warn.map(esc).join('<br>')}</div>`:''}
        <p class="note-line flush">${CEFO.wiz?'What you are choosing':custom?'My loadout':'Basic CEFO'}. In game: ACE arsenal, Loadouts, Import (it reads the clipboard)${wt?`. ${esc(wt.text)}`:''}</p>
        <details><summary class="meta">Show the import text</summary><textarea id="cefo-text" rows="6" readonly>${esc(shown.text)}</textarea></details></div></section>
        ${(CEFO.data.info||[]).filter(x=>!(x.kind==='weight'&&noWeightRule())).length?`<section><div class="head"><h2>Important information</h2></div><div class="card cefo-info">${CEFO.data.info.filter(x=>!(x.kind==='weight'&&noWeightRule())).map(x=>`<div><span>${esc(x.text)}</span>${x.kind?`<span class="meta">${tag[x.kind]||''}</span>`:''}</div>`).join('')}</div></section>`:''}
        ${(CEFO.data.changelog||[]).length?`<section><div class="head"><h2>Changelog</h2><a class="link" href="${esc(CEFO.data.sheet)}" target="_blank" rel="noopener">Sheet</a></div><div class="card cefo-info">${CEFO.data.changelog.slice(-3).reverse().map(x=>`<div><span class="mono meta">${esc(shortDate(new Date(x.date+'T12:00:00Z')))}</span><span>${esc(x.text).replace(/\n/g,'<br>')}</span></div>`).join('')}</div></section>`:''}
      </aside></div>`}
async function cefoCopy(text){try{await navigator.clipboard.writeText(text);toast('Copied. In the arsenal: Loadouts, Import');return true}catch(err){const ta=$('#cefo-text');if(ta){ta.value=text;ta.closest('details').open=true;ta.focus();ta.select()}toast('Selected, press Ctrl+C');return false}}
document.addEventListener('click',async e=>{const b=e.target.closest('[data-cefrole],[data-cefocopy],[data-cefoload],[data-cefobasic],[data-wizstart],[data-cefochanges],[data-wiznext],[data-wizback],[data-wizclose]');if(!b||!CEFO.data)return;const d=b.dataset,s=cefoStore();
  if(d.cefrole){s.roles[CEFO.data.tab.gid]=d.cefrole;cefoSave(s,false);CEFO.wiz=null;route(true);return}
  const role=cefoRole(),k=cefoKey(role);
  if('cefoload'in d){CEFO.data=null;CEFO.wiz=null;cefoLoad(true);route(true);return}
  if('wizstart'in d){wizStart(role,'edit');return}
  if('cefochanges'in d){wizStart(role,'changes');return}
  if('wizclose'in d){CEFO.wiz=null;route(true);return}
  if('wizback'in d){CEFO.wiz.i=Math.max(0,CEFO.wiz.i-1);CEFO.wiz.q='';route(true);return}
  if('wiznext'in d){const w=CEFO.wiz;w.i++;w.q='';if(w.i===w.steps.length-1)w.kit=wizSave(role);route(true);return}
  if('cefobasic'in d){if(!confirm('Forget your choices for this role and use the basic CEFO?'))return;s.kits[k]={basic:true,saved:new Date().toISOString(),snap:snapOf(role)};cefoSave(s);route(true);return}
  if(d.cefocopy){const kit=s.kits[k],mine=d.cefocopy==='mine'&&kit&&!kit.basic,t=cefoBuild(role,mine?kit:null).text;
    await cefoCopy(t);
    // copying the basic CEFO remembers what it said, so a change later is pointed out too
    if(!mine&&!(kit&&!kit.basic)){s.kits[k]={basic:true,saved:new Date().toISOString(),snap:snapOf(role)};cefoSave(s);route(true)}}});
document.addEventListener('change',e=>{const t=e.target;if(!CEFO.data||!t.matches('[data-wizpick],[data-wizex],[data-wizexpick],[data-ceftab]'))return;
  if(t.matches('[data-ceftab]')){const s=cefoStore();s.tab=t.value;cefoSave(s,false);CEFO.data=null;CEFO.wiz=null;cefoLoad();route(true);return}
  const w=CEFO.wiz;if(!w)return;const st=w.steps[w.i];
  if(t.matches('[data-wizpick]')){wizSet(st,w.kit,t.value);route(true);return}
  if(t.matches('[data-wizex]')){const id=t.dataset.wizex,x=info('extra').find(x=>x.id===id);if(t.checked)w.kit.extras[id]=x?.pick?x.pick[0]:true;else delete w.kit.extras[id];route(true);return}
  if(t.matches('[data-wizexpick]'))w.kit.extras[t.dataset.wizexpick]=t.value});
document.addEventListener('input',e=>{const t=e.target;if(!t.matches('[data-wizq]')||!CEFO.wiz)return;CEFO.wiz.q=t.value;route(true);const n=document.querySelector('[data-wizq]');if(n){n.focus();n.setSelectionRange(n.value.length,n.value.length)}});
// for the Admin page: does the CEFO you use need you (members), are there arsenal lines to decide (those who fix them)
async function cefoChecks(){if(!isMember())return;if(MODE==='server'&&showSec('presets')&&!PR.d&&!PR.loading)prLoad();await cefoMine();const s=cefoStore();if(Object.keys(s.kits).length&&!CEFO.data)await cefoLoad();
  if(AM.access?.can_fix&&!CEFO.pending){try{const r=await fetch('/api/arsenal/pending');CEFO.pending=r.ok?(await r.json()).open:[]}catch(e){CEFO.pending=[]}}
  if(state.view==='admin')route(true)}
