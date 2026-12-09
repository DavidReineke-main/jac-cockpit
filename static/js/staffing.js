/* JAC Cockpit: Staffing of a night: crews, positions by rank, the name picker. */
'use strict';
/* ---------- staffing ---------- */
/* A crew is a callsign, a radio net and a list of positions. Pilot, Co-Pilot and Loadmaster are the base;
   extra positions (Shadow, WSOp, ...) can be added. "who" is free text: suggestions come from the ORBAT,
   but people from outside JAC can be entered too. */
/* No. 18 staffs Chinook crews, 662 Apache crews, ALIC its FAC and JTAC teams. Callsign and net can be changed per crew */
const STAFF={
  '18':{roles:['Pilot','Co-Pilot','Loadmaster'],extra:['Shadow','WSOp','Shadow Pilot','Shadow Loadmaster','Door Gunner','Medic'],call:n=>`Vortex 1-${n}`,ch:n=>`LR Channel ${30+n}`,crew:'Crew',crews:2},
  '662':{roles:['Pilot','CPG'],extra:['Shadow','Shadow Pilot','Shadow CPG'],call:n=>n===1?'Hangman':`Hangman-${n}`,ch:n=>'',crew:'Crew',crews:1},
  'ALIC':{roles:['JTAC','FAC'],roleCall:{JTAC:'MAYHEM',FAC:'ANVIL'},extra:['Signaller','Driver','Medic','Shadow'],call:n=>n===1?'MAYHEM / ANVIL':`MAYHEM ${n} / ANVIL ${n}`,ch:n=>'',crew:'Team',crews:1}};
// 662 and ALIC set their own callsign and how many crews or teams a night starts with (Setup)
// ALIC: each position has its own callsign (JTAC MAYHEM, FAC ANVIL); a second team gets 2
// Positions by rank (Setup): which ranks may go in a position. Positions not listed are free. Same defaults as the server
const POS_DEFAULT={'18':{'Pilot':['Sqn Ldr','Flt Lt','Fg Off','Plt Off'],
    'Co-Pilot':['Sqn Ldr','Flt Lt','Fg Off','Plt Off','Off Cdt','AS2','MAcr','FSAcr','SAcr','A/SAcr'],
    'Loadmaster':['Sqn Ldr','Flt Lt','Fg Off','Plt Off','Off Cdt','AS2','MAcr','FSAcr','SAcr','A/SAcr','SuT'],
    'Night IC':['Sqn Ldr','Flt Lt','Fg Off','Plt Off','MAcr','FSAcr'],'Night 2IC':['Sqn Ldr','Flt Lt','Fg Off','Plt Off','Off Cdt','MAcr','FSAcr','SAcr']},
  '662':{'Pilot':['Sqn Ldr','Flt Lt','Fg Off','Plt Off','Lt','2Lt','SSgt','Sgt','Cpl'],'CPG':['Sqn Ldr','Flt Lt','Fg Off','Plt Off','Lt','2Lt','SSgt','Sgt','Cpl','Air Tpr']},
  'ALIC':{'JTAC':['Sqn Ldr','Sgt','Cpl','LCpl'],'FAC':['Sqn Ldr','Sgt','Cpl','LCpl','AS2']}};
const ALL_RANKS=['Sqn Ldr','Flt Lt','Fg Off','Plt Off','Off Cdt','MAcr','FSAcr','SAcr','A/SAcr','AS2','SuT','Lt','2Lt','SSgt','Sgt','Cpl','LCpl','Air Tpr','AS1'];
const unitKey=u=>u&&u.startsWith('18')?'18':u;
const posRanks=u=>entry('setting','posranks|'+unitKey(u))||POS_DEFAULT[unitKey(u)]||{};
// a name may go in a position if the position is free, the name is not in the ORBAT (no rank to check), or its rank is allowed
const rankOfName=v=>{const p=findPerson(v);if(!p)return null;const r=splitRank(squash(v))[0];return r||p.rank||''};
function posOk(u,role,v){if(!v||v==='GAPPED')return true;const a=posRanks(u)[role];if(!a)return true;const r=rankOfName(v);return r===null||a.includes(r)}
const posSlug=r=>'pl-'+r.toLowerCase().replace(/[^a-z0-9]+/g,'-');
const roleCall=(cfg,role,i)=>cfg.roleCall?.[role]?cfg.roleCall[role]+(i>0?` ${i+1}`:''):'';
const staffCfg=u=>{const k=u&&u.startsWith('18')?'18':u,base=STAFF[k]||STAFF['18'],o=k==='18'?null:entry('setting','staff|'+k);if(!o)return base;
  const c=String(o.call||'').trim(),net=String(o.ch||'').trim();
  if(k==='ALIC'){const rc={JTAC:String(o.jtac||'').trim()||base.roleCall.JTAC,FAC:String(o.fac||'').trim()||base.roleCall.FAC};
    return{...base,roleCall:rc,crews:Math.min(4,Math.max(1,+o.crews||base.crews)),call:n=>n===1?`${rc.JTAC} / ${rc.FAC}`:`${rc.JTAC} ${n} / ${rc.FAC} ${n}`,ch:net?(()=>net):base.ch}}
  return{...base,crews:Math.min(4,Math.max(1,+o.crews||base.crews)),call:c?(n=>n===1?c:`${c}-${n}`):base.call,ch:net?(()=>net):base.ch}};
const BASE_ROLES=STAFF['18'].roles;
const newCrew=(n,u='18A')=>{const c=staffCfg(u);return{call:c.call(n),ch:c.ch(n),slots:c.roles.map(role=>({role,who:''}))}};
const CREW_DEFAULT=(u='18A')=>Array.from({length:staffCfg(u).crews},(_,i)=>newCrew(i+1,u));
const unitTitle=u=>u.startsWith('18')?`${FLIGHT_NAME[u]} Flight`:u==='662'?'No. 662 Squadron':'ALIC';
// One person can have several ORBAT rows (e.g. JAC 2IC and a pilot in C Flight); prefer the row with a No. 18 flight
// a name typed with another rank (flying as pilot tonight: AS2. L. Noble) is still the same ORBAT person (A/SAcr. L. Noble)
const rowsOf=v=>{const k=(v||'').trim().toLowerCase();if(!k)return[];let a=PEOPLE.filter(p=>pname(p).toLowerCase()===k);if(!a.length)a=PEOPLE.filter(p=>p.name.toLowerCase()===k);
  if(!a.length){const n=splitRank(squash(v))[1].toLowerCase();if(n!==k)a=PEOPLE.filter(p=>p.name.toLowerCase()===n)}return a};
// how a slot shows a name: as typed when it carries a rank (the rank of that night), else with the ORBAT rank
/* Name search for the staffing and the fill-in form: JAC first, then the reserves, then everyone else of 4IB from the
   unit roster (ORBAT 2.0). One line per person: someone already in the JAC or the reserves is not listed again */
const unitOfP=p=>p.sq==='No. 18'?((p.fl||'').match(/^([ABC])/)?'18'+p.fl[0]:null):Object.keys(SQ_OF).find(k=>k!=='18'&&SQ_OF[k]===p.sq)||null;
function pickPeople(home){const seen=new Set(),out=[],add=(label,name,g,note,p)=>{const k=nameKey(name);if(!k||seen.has(k))return;seen.add(k);out.push({label,name,g,note,p})};
  const res=p=>/Reserve$|^ELOA/.test(p.sq);
  // the flight being staffed (or your own) comes first
  if(home)PEOPLE.filter(p=>!res(p)&&unitOfP(p)===home).forEach(p=>add(pname(p),p.name,'Own',`${p.sq}${p.fl?', '+flName(p.fl):''}`,p));
  PEOPLE.filter(p=>!res(p)).forEach(p=>add(pname(p),p.name,'JAC',`${p.sq}${p.fl?', '+flName(p.fl):''}`,p));
  PEOPLE.filter(res).forEach(p=>add(pname(p),p.name,'Reserves',`${p.sq}${p.fl?', '+flName(p.fl):''}`,p));
  (D.rosterAll||[]).forEach(r=>add(`${r.rank}. ${r.name}`,r.name,'4IB',r.unit));return out}
const PICK={el:null,box:null,items:[],i:0};
function pickClose(){PICK.box?.remove();PICK.box=null;PICK.el=null}
function pickOpen(el){const role=el.dataset.pick,u=state.night?staffUnitFor(state.night):null,allow=role&&u?posRanks(u)[role]:null;
  const words=squash(el.value).toLowerCase().split(' ').filter(Boolean);
  const hit=x=>words.every(w=>(x.label+' '+x.note).toLowerCase().includes(w));
  const home=(el.matches('[data-who],[data-nic]')&&u)||myUnit();
  let list=pickPeople(home).filter(hit).map(x=>({...x,no:!!(allow&&x.p&&!allow.includes(x.p.rank))}));
  // a JAC rank the position does not take goes last in its group: pick it and type the rank of the night in front
  list=['Own','JAC','Reserves','4IB'].flatMap(g=>{const a=list.filter(x=>x.g===g);return[...a.filter(x=>!x.no),...a.filter(x=>x.no)]}).slice(0,80);
  if(el.matches('[data-who],[data-nic]')&&(!words.length||'gapped'.startsWith(words[0])))list.unshift({label:'GAPPED',name:'GAPPED',g:'',note:'Nobody for this position'});
  PICK.el=el;PICK.items=list;PICK.i=Math.min(PICK.i,Math.max(0,list.length-1));
  if(!PICK.box){PICK.box=document.createElement('div');PICK.box.className='pick';PICK.box.setAttribute('role','listbox');(el.closest('dialog')||document.body).appendChild(PICK.box)}
  const r=el.getBoundingClientRect(),below=innerHeight-r.bottom>220||r.top<240;
  Object.assign(PICK.box.style,{left:r.left+'px',width:Math.max(r.width,300)+'px',top:below?r.bottom+4+'px':'',bottom:below?'':(innerHeight-r.top+4)+'px'});
  const GN={Own:home?.startsWith('18')?`${home.slice(2)} Flight`:`No. ${home}`.replace('No. ALIC','ALIC'),JAC:'JAC',Reserves:'Reserves','4IB':'4IB unit roster'};let g=null;
  PICK.box.innerHTML=list.length?list.map((x,i)=>`${x.g!==g?(g=x.g,x.g?`<div class="pg">${GN[x.g]}</div>`:''):''}<button type="button" data-pi="${i}" class="${i===PICK.i?'on':''}${x.no?' no':''}" role="option"><span>${esc(x.label)}</span><span class="meta">${esc(x.no?`${x.p.rank} is no ${role} rank: add the rank for the night`:x.note)}</span></button>`).join('')
    :`<div class="pg" style="text-transform:none;letter-spacing:0">No one found. Type the name with rank, e.g. Pte. J. Smith</div>`}
function pickSet(i){const x=PICK.items[i],el=PICK.el;if(!x||!el)return;pickClose();
  el.value=x.no?x.name:x.label;el.dispatchEvent(new Event('input',{bubbles:true}));
  if(x.no){el.focus();el.setSelectionRange(0,0);toast(`${x.label} is not a ${el.dataset.pick} rank. Type the rank they fly with tonight in front, e.g. AS2. ${x.name}`,7000);return}
  el.dispatchEvent(new Event('change',{bubbles:true}))}
document.addEventListener('focusin',e=>{if(e.target.matches?.('input[data-pick]')){PICK.i=0;pickOpen(e.target)}});
document.addEventListener('input',e=>{if(e.target===PICK.el||e.target.matches?.('input[data-pick]')){PICK.i=0;if(document.activeElement===e.target)pickOpen(e.target)}});
document.addEventListener('focusout',e=>{if(e.target===PICK.el)setTimeout(()=>{if(document.activeElement!==PICK.el)pickClose()},150)});
document.addEventListener('mousedown',e=>{const b=e.target.closest?.('.pick');if(b){e.preventDefault();const t=e.target.closest('[data-pi]');if(t)pickSet(+t.dataset.pi)}});
document.addEventListener('keydown',e=>{if(!PICK.box||e.target!==PICK.el)return;const n=PICK.items.length;
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(!n)return;PICK.i=(PICK.i+(e.key==='ArrowDown'?1:n-1))%n;pickOpen(PICK.el);PICK.box.querySelector('.on')?.scrollIntoView({block:'nearest'})}
  else if(e.key==='Enter'&&n&&squash(PICK.el.value)){e.preventDefault();pickSet(PICK.i)}else if(e.key==='Escape'){e.stopPropagation();pickClose()}},true);
addEventListener('scroll',e=>{if(PICK.box&&!PICK.box.contains(e.target))pickClose()},true);
const whoLabel=v=>{if(!v||v==='GAPPED'||splitRank(squash(v))[0])return v;const p=findPerson(v);return p?pname(p):v};
const findPerson=v=>{const r=rowsOf(v);return r.find(p=>homeFlight(p))||r[0]||null};
const inFlight=(v,u)=>rowsOf(v).some(p=>unitOf(p)===u);
function homeFlight(p){const u=unitOf(p);return u&&u.startsWith('18')?u:null}
const nameKey=n=>(n||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const sameName=(a,b)=>{a=nameKey(a);b=nameKey(b);return !!a&&!!b&&(a===b||(a.length>3&&b.includes(a))||(b.length>3&&a.includes(b)))};
const fillStatus=f=>D.fillin?(D.fillin.some(r=>r.date===f.date&&sameName(r.name,f.name))?'in':'missing'):null;
function fillIns(){const out=[];Object.entries(entriesOf('staffing')).forEach(([key,st])=>{const[date,u]=key.split('|');if(!st)return;
  st.crews.forEach(c=>c.slots.forEach(({role,who})=>{if(!who||who==='GAPPED')return;const p=findPerson(who);
    const home=p?homeFlight(p):null;if(!inFlight(who,u))out.push({date,u,call:c.call,slot:role,name:p?p.name:who,who:whoLabel(who),from:p?(home?UNIT_LABEL[home]:p.sq):'outside the JAC ORBAT'})}))});
  return out.sort((a,b)=>a.date.localeCompare(b.date))}
