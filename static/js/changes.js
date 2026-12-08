/* JAC Cockpit: Changes inline, change requests, Google Drive copies, the change request editor and the presets editor. */
'use strict';
// Admin: the presets. JAC HQ edits; No. 18 Squadron HQ asks for changes to the presets marked for it (the Chinook), JAC HQ approves
// ---------- changes inline: added green, changed yellow, left out red; change requests as a copy of the sheet's column ----------
const lc=c=>String(c).toLowerCase();
// base and now as [[class, qty]]: every class in the base's order (left out ones stay where they were), then the added ones
function itemDiff(base,now){const N=new Map(now.filter(x=>x[1]>0).map(([c,q])=>[lc(c),[c,q]])),B=new Set(base.map(x=>lc(x[0])));
  const out=base.map(([c,q])=>{const n=N.get(lc(c));return n?{c:n[0],q:n[1],was:q,st:n[1]!==q?'chg':'same'}:{c,q:0,was:q,st:'del'}});
  now.forEach(([c,q])=>{if(q>0&&!B.has(lc(c)))out.push({c,q,st:'add'})});return out}
const dfCount=rows=>rows.filter(x=>x.st!=='same').length;
const DF_LEGEND='<span class="df-legend meta"><i class="df-add"></i>added <i class="df-chg"></i>changed <i class="df-del"></i>left out</span>';
// a cell's count set to q ('20x Smoke' -> '30x Smoke'; a cell without a count gets one)
const crQty=(t,q)=>/^\s*[-•*]?\s*\d+\s*x\s*/i.test(t)?t.replace(/^(\s*[-•*]?\s*)\d+(\s*x\s*)/i,`$1${q}$2`):`${q}x ${t.replace(/^\s*[-•*]\s*/,'')}`;
// added lines go right after the column's last item, into the empty rows there first so what stands below keeps its row
function crPlace(cells,col,adds){let i=Math.max(-1,...col.lines.map(l=>l.ci??-1))+1;if(!col.lines.some(l=>l.ci!=null))i=cells.length;
  adds.forEach(a=>{if(i<cells.length&&!cells[i].t)cells[i]=a;else cells.splice(i,0,{...a,ins:true});i++});return cells}
// a sheet column ({unit, role, cells, lines with ci}) against the classes it should have: the cells, each with its state
function crFromItems(col,now,name){const want=new Map();now.forEach(([c,q])=>{if(q>0)want.set(lc(c),(want.get(lc(c))||0)+q)});
  const cells=(col.cells||[]).map(t=>({t,st:'same'})),by=new Map();
  col.lines.forEach(ln=>{if(ln.ci==null||ln.ident||ln.how==='skip'||!ln.opts?.length)return;const c=lc(ln.opts[0]);if(!by.has(c))by.set(c,[]);by.get(c).push(ln)});
  by.forEach((lns,c)=>{const w=want.get(c)||0,sum=lns.reduce((a,l)=>a+(l.qty||1),0);if(w===sum)return;
    if(!w){lns.forEach(l=>cells[l.ci]={...cells[l.ci],st:'del'});return}
    const first=lns[0],q=w-(sum-(first.qty||1));if(q>0)cells[first.ci]={t:crQty(cells[first.ci].t,q),st:'chg',was:cells[first.ci].t};else cells[first.ci]={...cells[first.ci],st:'del'}});
  return crPlace(cells,col,now.filter(([c,q])=>q>0&&!by.has(lc(c))).map(([c,q])=>({t:`${q}x ${name(c)}`,st:'add',c})))}
// only the changes made (base -> now) applied to the sheet's column: the rest stays as the sheet has it
function crFromDelta(col,base,now,name){const sheet=new Map();col.lines.forEach(ln=>{if(ln.ci==null||ln.ident||ln.how==='skip'||!ln.opts?.length)return;const c=ln.opts[0];sheet.set(lc(c),[c,(sheet.get(lc(c))?.[1]||0)+(ln.qty||1)])});
  itemDiff(base,now).forEach(x=>{if(x.st==='same')return;const k=lc(x.c),had=sheet.get(k)?.[1]||0,q=x.st==='del'?0:Math.max(0,had+(x.q-(x.was||0)));sheet.set(k,[sheet.get(k)?.[0]||x.c,q])});
  return crFromItems(col,[...sheet.values()],name)}
const CR_BG={add:'#b7e1cd',chg:'#fce8b2',del:'#f4c7c3'};
// the change request: the column's head and cells, one cell per row, coloured; pasted into the sheet it keeps the colours
const crLines=t=>esc(t).replace(/\n/g,'<br>');
function crHtml(head,cells){const td=(t,st,h)=>`<tr><td style="${h?'font-weight:bold;':''}${st&&st!=='same'?`background:${CR_BG[st]};`:''}${st==='del'?'text-decoration:line-through;':''}">${t?crLines(t):'&nbsp;'}</td></tr>`;
  return `<table>${head.filter(Boolean).map(h=>td(h,'same',true)).join('')}${cells.map(x=>td(x.t,x.st)).join('')}</table>`}
function crText(head,cells){return [...head.filter(Boolean),...cells.map(x=>({add:'+ ',chg:'~ ',del:'- '}[x.st]||'')+x.t+(x.st==='chg'&&x.was?`   (was: ${x.was.replace(/\n/g,' ')})`:''))].join('\n')}
async function crCopy(head,cells){const html=crHtml(head,cells),text=crText(head,cells);
  try{await navigator.clipboard.write([new ClipboardItem({'text/html':new Blob([html],{type:'text/html'}),'text/plain':new Blob([text],{type:'text/plain'})})]);toast('Copied. Paste it into the sheet: rows and colours come along')}
  catch(e){try{await navigator.clipboard.writeText(text);toast('Copied as text (+ added, ~ changed, - left out)')}catch(e2){toast('Could not copy')}}}
// the preview: the column exactly as the sheet has it (empty rows too), the changes coloured
function crPreview(head,cells,key){const n=cells.filter(x=>x.st!=='same').length;
  return `<div class="cr"><div class="cr-col">${head.filter(Boolean).map(h=>`<div class="cr-h">${crLines(h)}</div>`).join('')}${cells.map(x=>x.t?`<div class="df-${x.st}">${crLines(x.t)}${x.st==='chg'&&x.was?`<span class="meta"> was: ${esc(x.was.replace(/\n/g,' '))}</span>`:''}</div>`:'<div class="cr-blank"></div>').join('')}</div>
    <div class="cr-acts"><button class="btn primary" data-crcopy="${esc(key)}" ${n?'':'disabled'}>Copy the change request</button>${n&&key==='cre'?'<button class="link" data-crereset>Reset</button>':''}</div>${DF_LEGEND}</div>`}
const CRX={};// key -> {head, cells} of the change requests on the page, for the copy button
document.addEventListener('click',e=>{const b=e.target.closest('[data-crcopy]');if(!b)return;const x=CRX[b.dataset.crcopy];if(x)crCopy(x.head,x.cells)});

// ---------- Google Drive: the change request as a real copy of the master sheet, in the HQ's folder ----------
// The sheet is a Drive copy of the CEFO master (so every format stays), the role's or vehicle's column gets a copy
// right beside the original with only the changes coloured. Runs with the signed-in person's own Google account.
const GD={tok:null,exp:0,hq:null,pick:false,q:'',res:null,active:null,mode:'new',busy:false,msg:'',err:'',url:'',loadedFor:''};
const GD_SHOW=false; // the Create sheet button is hidden for now
const GD_SCOPE='https://www.googleapis.com/auth/drive';
const gdStore=()=>store('jac-crdrive-v1')||{};
function gdHqs(){const o=[];scopes().forEach(x=>{if(x==='all')o.push('JAC HQ');else if(x.startsWith('sq:'))o.push(x.slice(3)+' HQ')});return o.length?[...new Set(o)]:['JAC HQ']}
const gdHq=()=>gdHqs().includes(GD.hq)?GD.hq:gdHqs()[0];
const gdFolder=()=>gdStore().folders?.[gdHq()]||null;
function gdLoadGis(){return new Promise(r=>{if(window.google?.accounts?.oauth2)return r();const s=document.createElement('script');s.src='https://accounts.google.com/gsi/client';s.async=true;s.onload=()=>r();document.head.appendChild(s)})}
async function gdToken(){if(GD.tok&&Date.now()<GD.exp)return GD.tok;await gdLoadGis();
  const cfg=await fetch('/api/config').then(r=>r.json()).catch(()=>({}));if(!cfg.google_client_id)throw new Error('Google is not configured on the server');
  return new Promise((res,rej)=>{const c=google.accounts.oauth2.initTokenClient({client_id:cfg.google_client_id,scope:GD_SCOPE,callback:r=>{if(r.error)return rej(new Error(r.error==='access_denied'?'Access to Drive was not given':r.error));GD.tok=r.access_token;GD.exp=Date.now()+(r.expires_in-60)*1000;res(r.access_token)},error_callback:e=>rej(new Error(e.type==='popup_closed'?'The Google window was closed':e.message||e.type))});c.requestAccessToken()})}
async function gdf(url,opt={}){const t=await gdToken(),r=await fetch(url,{...opt,headers:{Authorization:'Bearer '+t,...(opt.body?{'Content-Type':'application/json'}:{})}});
  if(!r.ok){let m=r.status;try{const j=await r.json();m=j.error?.message||m}catch(e){}throw new Error(/has not been used|is disabled/i.test(m)?'Enable the Google Drive API and the Google Sheets API in the cockpit\'s Google Cloud project':String(m))}
  return r.json()}
const gdq=s=>String(s).replace(/\\/g,'\\\\').replace(/'/g,"\\'");
const GD_LIST='supportsAllDrives=true&includeItemsFromAllDrives=true&corpora=allDrives';
async function gdFolders(q){const j=await gdf(`https://www.googleapis.com/drive/v3/files?${GD_LIST}&pageSize=40&fields=files(id,name,parents)&q=${encodeURIComponent(`mimeType='application/vnd.google-apps.folder' and trashed=false and name contains '${gdq(q)}'`)}`);
  const ids=[...new Set(j.files.flatMap(f=>f.parents||[]))],names={};
  await Promise.all(ids.map(async i=>{try{names[i]=(await gdf(`https://www.googleapis.com/drive/v3/files/${i}?supportsAllDrives=true&fields=name`)).name}catch(e){names[i]=''}}));
  return j.files.map(f=>({id:f.id,name:f.name,in:names[f.parents?.[0]]||''}))}
async function gdActive(folder){const j=await gdf(`https://www.googleapis.com/drive/v3/files?${GD_LIST}&pageSize=5&orderBy=modifiedTime%20desc&fields=files(id,name,modifiedTime,webViewLink)&q=${encodeURIComponent(`'${folder}' in parents and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false and name contains 'Change request'`)}`);
  return j.files.filter(f=>Date.now()-new Date(f.modifiedTime)<14*864e5)}
async function gdRefresh(){const f=gdFolder();if(!GD.tok||Date.now()>=GD.exp||!f){return}const k=f.id;if(GD.loadedFor===k)return;GD.loadedFor=k;
  try{GD.active=await gdActive(f.id);if(GD.mode==='active'&&!GD.active.length)GD.mode='new'}catch(e){GD.active=[];GD.err=e.message}route(true)}
const colL=i=>{let s='';for(i++;i>0;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s};
const hexRgb=h=>({red:parseInt(h.slice(1,3),16)/255,green:parseInt(h.slice(3,5),16)/255,blue:parseInt(h.slice(5,7),16)/255});
const gdNorm=t=>String(t||'').split(/\n/).map(x=>x.trim()).join('\n').trim();
// put the changed column beside its original in the sheet (a copy of the master, or an active change request sheet)
async function gdWrite(sid,gid,col,cells,head){
  const meta=await gdf(`https://sheets.googleapis.com/v4/spreadsheets/${sid}?fields=sheets(properties(sheetId,title))`),sh=meta.sheets.find(s=>String(s.properties.sheetId)===String(gid));
  if(!sh)throw new Error('The tab is not in that sheet');const title=sh.properties.title,sId=sh.properties.sheetId,q=`'${title.replace(/'/g,"''")}'`;
  const row0=col.row0,n=col.cells.length,last=row0+n+4;
  const g=await gdf(`https://sheets.googleapis.com/v4/spreadsheets/${sid}/values/${encodeURIComponent(q+'!A1:ZZ'+last)}?majorDimension=COLUMNS`);
  const cols=g.values||[],want=col.cells.map(gdNorm),mark=/\(change request\)/i;
  // the original column: its rows match the sheet's, not a change request column
  const fits=c=>{const v=cols[c]||[];if(mark.test(v[row0-1]||''))return false;let hit=0;for(let i=0;i<n;i++){if(want[i]){if(gdNorm(v[row0+i])!==want[i])return false;hit++}}return hit>0};
  const cand=cols.map((_,i)=>i).filter(fits),ci=cand.includes(col.col)?col.col:cand[0];
  if(ci==null)throw new Error('The column in the sheet no longer matches the master. Reload the page and try again');
  const cm=await gdf(`https://sheets.googleapis.com/v4/spreadsheets/${sid}?ranges=${encodeURIComponent(q+'!'+colL(ci)+'1')}&fields=sheets(data(columnMetadata(pixelSize)))`).catch(()=>null);
  const px=cm?.sheets?.[0]?.data?.[0]?.columnMetadata?.[0]?.pixelSize,nc=ci+1;
  const R=[{insertDimension:{range:{sheetId:sId,dimension:'COLUMNS',startIndex:nc,endIndex:nc+1},inheritFromBefore:true}},
    {copyPaste:{source:{sheetId:sId,startColumnIndex:ci,endColumnIndex:ci+1},destination:{sheetId:sId,startColumnIndex:nc,endColumnIndex:nc+1},pasteType:'PASTE_NORMAL'}}];
  if(px)R.push({updateDimensionProperties:{range:{sheetId:sId,dimension:'COLUMNS',startIndex:nc,endIndex:nc+1},properties:{pixelSize:px},fields:'pixelSize'}});
  const rng=(r)=>({sheetId:sId,startRowIndex:r,endRowIndex:r+1,startColumnIndex:nc,endColumnIndex:nc+1});
  cells.forEach((x,i)=>{if(x.ins){R.push({insertRange:{range:rng(row0+i),shiftDimension:'ROWS'}});R.push({copyPaste:{source:rng(row0+i-1),destination:rng(row0+i),pasteType:'PASTE_FORMAT'}})}});
  cells.forEach((x,i)=>{if(x.st==='same')return;const bg=hexRgb(CR_BG[x.st]),f={userEnteredFormat:{backgroundColor:bg}};let fields='userEnteredFormat.backgroundColor';
    const c={userEnteredFormat:{backgroundColor:bg}};
    if(x.st!=='del'){c.userEnteredValue={stringValue:x.t};fields+=',userEnteredValue'}else{c.userEnteredFormat.textFormat={strikethrough:true};fields+=',userEnteredFormat.textFormat.strikethrough'}
    R.push({updateCells:{range:rng(row0+i),rows:[{values:[c]}],fields}})});
  if(row0>0)R.push({updateCells:{range:rng(row0-1),rows:[{values:[{userEnteredValue:{stringValue:gdNorm(cols[ci]?.[row0-1]||head[head.length-1]||'')+'\n(change request)'}}]}],fields:'userEnteredValue'}});
  await gdf(`https://sheets.googleapis.com/v4/spreadsheets/${sid}:batchUpdate`,{method:'POST',body:JSON.stringify({requests:R})});
  return `https://docs.google.com/spreadsheets/d/${sid}/edit#gid=${sId}`}
async function gdCreate(kind,col,cells,head,srcSid,gid){GD.busy=true;GD.err='';GD.url='';GD.msg='';route(true);
  try{const f=gdFolder();if(!f)throw new Error('Choose the folder first');let sid,name;
    if(GD.mode==='active'&&GD.active?.length){const a=GD.active.find(x=>x.id===GD.mode_id)||GD.active[0];sid=a.id;name=a.name}
    else{const d=new Date().toISOString().slice(0,10);name=`Change request ${kind==='cefo'?'CEFO':'Stores'} ${d}`;
      const c=await gdf(`https://www.googleapis.com/drive/v3/files/${srcSid}/copy?supportsAllDrives=true&fields=id,name`,{method:'POST',body:JSON.stringify({name,parents:[f.id]})});sid=c.id;GD.loadedFor=''}
    GD.url=await gdWrite(sid,gid,col,cells,head);GD.msg=GD.mode==='active'?`Added beside the original in “${name}”`:`Created “${name}” in ${f.name}`;GD.active=null;GD.loadedFor=''}
  catch(e){GD.err=String(e.message||e)}GD.busy=false;route(true)}
function gdBlock(kind,col,cells,head,d,gid){
  const hq=gdHqs(),f=gdFolder(),n=cells.filter(x=>x.st!=='same').length,connected=GD.tok&&Date.now()<GD.exp;
  const hqSel=hq.length>1?`<select data-gdhq aria-label="HQ">${hq.map(h=>`<option ${h===gdHq()?'selected':''}>${esc(h)}</option>`).join('')}</select>`:'';
  if(connected&&f&&GD.active==null)gdRefresh();
  const act=f?GD.active||[]:[];
  let pick='';
  if(GD.pick||!f)pick=`<div class="gd-pick"><input type="search" data-gdq value="${esc(GD.q)}" placeholder="Find the ${esc(gdHq())} folder in your Drive" aria-label="Folder"><button class="btn" data-gdsearch>Search</button></div>
    ${GD.res?GD.res.length?`<div class="card list">${GD.res.map(x=>`<button class="row gd-hit" data-gdset="${esc(x.id)}|${esc(x.name)}"><span class="t">${esc(x.name)}</span><span class="meta">${x.in?'in '+esc(x.in):''}</span></button>`).join('')}</div>`:'<p class="meta">No folder found</p>':''}`;
  const label=GD.busy?'Working…':GD.mode==='active'&&act.length?'Add to the active sheet':'Create sheet';
  return `<div class="gd"><div class="gd-row"><button class="btn primary" data-gdgo ${n&&f&&!GD.busy?'':'disabled'}>${label}</button>${hqSel}
    ${f?`<span class="meta">in ${esc(f.name)} <button class="link" data-gdchange>change</button></span>`:'<span class="meta">Choose the folder first</span>'}</div>
    ${act.length?`<label class="meta"><input type="checkbox" data-gdmode ${GD.mode==='active'?'checked':''}> Add beside the original in <a class="link" href="${esc(act[0].webViewLink||'#')}" target="_blank" rel="noopener">${esc(act[0].name)}</a></label>`:''}
    ${pick}${GD.msg?`<p class="gd-ok">${esc(GD.msg)} <a class="link" href="${esc(GD.url)}" target="_blank" rel="noopener">Open the sheet</a></p>`:''}${GD.err?`<p class="err">${esc(GD.err)}</p>`:''}</div>`}
const GDX={};
document.addEventListener('click',async e=>{const b=e.target.closest('[data-gdgo],[data-gdsearch],[data-gdset],[data-gdchange]');if(!b)return;const d=b.dataset;
  if(d.gdchange!=null){GD.pick=true;GD.res=null;GD.q=GD.q||'HQ';route(true);return}
  if(d.gdsearch!=null){try{GD.res=null;await gdToken();GD.res=await gdFolders(GD.q.trim()||'HQ');GD.err=''}catch(x){GD.err=x.message;GD.res=[]}route(true);return}
  if(d.gdset){const i=d.gdset.indexOf('|'),s=gdStore();s.folders=s.folders||{};s.folders[gdHq()]={id:d.gdset.slice(0,i),name:d.gdset.slice(i+1)};store('jac-crdrive-v1',s);GD.pick=false;GD.active=null;GD.loadedFor='';route(true);return}
  if(d.gdgo!=null){const x=GDX.cur;if(!x)return;try{await gdToken()}catch(err){GD.err=err.message;route(true);return}gdCreate(x.kind,x.col,x.cells,x.head,x.sid,x.gid)}});
document.addEventListener('change',e=>{const t=e.target;if(t.matches('[data-gdmode]')){GD.mode=t.checked?'active':'new';route(true)}else if(t.matches('[data-gdhq]')){GD.hq=t.value;GD.active=null;GD.loadedFor='';route(true)}});
document.addEventListener('input',e=>{if(e.target.matches('[data-gdq]'))GD.q=e.target.value});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches?.('[data-gdq]'))document.querySelector('[data-gdsearch]')?.click()});
// ---------- the change request editor: one column of a CEFO or stores tab, its lines changed, items added ----------
// The result is the sheet's column, every row as it stands there, with only the changes coloured.
const CRE={kind:null,gid:'',col:null,data:{},loading:{},edits:{},adds:[],q:'',found:[],ml:'',mc:'',picked:false};
async function creLoad(kind,gid){const k=kind+'|'+gid;if(CRE.data[k]||CRE.loading[k])return;CRE.loading[k]=true;
  try{const r=await fetch(`/api/${kind}?tab=${encodeURIComponent(gid)}`,{cache:'no-store'});CRE.data[k]=r.ok?await r.json():{err:r.status}}catch(e){CRE.data[k]={err:String(e)}}CRE.loading[k]=false;route(true)}
const creCols=d=>(d?.[d.roles?'roles':'vehicles']||[]).filter(v=>v.cells?.length);
const vNice=t=>String(t||'').replace(/Ambulance Runner Medical Vehicle/g,'Runner').replace(/Company Medical Vehicle/g,'Coy Med').replace(/Stryker MEV/g,'Boxer MEV');
const creLab=(v,d)=>{const b=[/^stores$/i.test(v.unit)?'':v.unit,v.role].filter((x,i,a)=>x&&a.indexOf(x)===i).join(' / '),n=d?.vehicles?d.vehicles.indexOf(v):-1,w=n>=0?colLabel(d,v,n).what:'';return vNice(w?`${b} – ${w}`:b)};
const creName=v=>[v.unit,v.role].filter((x,i,a)=>x&&a.indexOf(x)===i).join(' / ');
const creHead=col=>col.head?.length?col.head:[col.unit,col.role].filter((x,i,a)=>x&&a.indexOf(x)===i);
function creCells(col){const cells=col.cells.map(t=>({t,st:'same'}));
  col.lines.forEach(ln=>{if(ln.ci==null)return;const e=CRE.edits[ln.ci];if(!e)return;
    if(e.del)cells[ln.ci]={...cells[ln.ci],st:'del'};else if(e.q!=null&&e.q!==ln.qty)cells[ln.ci]={t:crQty(cells[ln.ci].t,e.q),st:'chg',was:cells[ln.ci].t}});
  return crPlace(cells,col,CRE.adds.filter(a=>a.q>0).map(a=>({t:`${a.q}x ${a.n}`,st:'add',c:a.c})))}
// the column to start on: the one used last, else the Chinook for stores
// the RLC preset of a stores column (the Chinook): its items become the change against the sheet's column
function crePreset(kind,gid,col){if(kind!=='stores'||!PR.d)return null;const vk=`${col.unit} / ${col.role}`;
  return PR.d.list.find(p=>p.col&&p.col.split('|')[0]===gid&&p.col.split('|').slice(1).join('|').endsWith('|'+vk)&&p.items.length)||null}
function creApplyPreset(p,col){const cells=crFromItems(col,p.items,prName),edits={},adds=[];
  col.lines.forEach(ln=>{if(ln.ci==null)return;const c=cells[ln.ci];if(!c||c.st==='same')return;
    if(c.st==='del')edits[ln.ci]={del:true};else{const q=+(c.t.match(/^\s*[-•*]?\s*(\d+)\s*x/i)||[])[1];if(q&&q!==ln.qty)edits[ln.ci]={q}}});
  cells.forEach(c=>{if(c.st==='add'&&c.c)adds.push({c:c.c,n:c.t.replace(/^\d+x\s*/,''),q:+(c.t.match(/^(\d+)x/)||[])[1]||1})});
  CRE.edits=edits;CRE.adds=adds}
// the requested changes stay saved for everyone (setting crreq|...) until the sheet shows them; they never touch the CEFO or the stores
const creKey=(kind,gid,col)=>`crreq|${kind}|${gid}|${creName(col)}`.slice(0,100);
const crePend=(kind,gid,col)=>{const s=entry('setting',creKey(kind,gid,col))||{};return Object.keys(s.edits||{}).length+(s.adds||[]).length};
function creSync(kind,gid,col,pre){const k=creKey(kind,gid,col);if(kind==='stores'&&!PR.d&&!PR.err)return;
  if(CRE.key!==k){CRE.key=k;const s=entry('setting',k),lines=new Map(col.lines.filter(l=>l.ci!=null).map(l=>[l.ci,l])),ed={};
    Object.entries(s?.edits||{}).forEach(([ci,e])=>{const ln=lines.get(+ci);if(!ln||col.cells[ci]!==e.t||(!e.del&&e.q===ln.qty))return;ed[ci]=e});
    CRE.edits=ed;CRE.adds=(s?.adds||[]).filter(a=>!col.lines.some(l=>l.opts?.[0]&&lc(l.opts[0])===lc(a.c)&&l.qty===a.q));
    CRE.saved=s?JSON.stringify({edits:s.edits||{},adds:s.adds||[]}):'';
    if(!s&&pre&&!Object.keys(CRE.edits).length&&!CRE.adds.length){creApplyPreset(pre,col);CRE.saved=creSnap(col)}}
  const cur=creSnap(col);
  if(cur!==(CRE.saved||creSnapEmpty)){CRE.saved=cur;const e=Object.keys(CRE.edits).length+CRE.adds.length;
    if(isMember()&&!state.viewAs)saveEntry('setting',k,e?{edits:Object.fromEntries(Object.entries(CRE.edits).map(([ci,x])=>[ci,{...x,t:col.cells[ci]}])),adds:CRE.adds,by:ME?.orbat?.[0]?.name||ME?.name||'',ts:new Date().toISOString()}:null)}}
const creSnapEmpty=JSON.stringify({edits:{},adds:[]});
const creSnap=col=>JSON.stringify({edits:Object.fromEntries(Object.entries(CRE.edits).map(([ci,x])=>[ci,{...x,t:col.cells[ci]}])),adds:CRE.adds});
function creAutoCol(kind,cols){const m=store('jac-cre-v1')?.[kind],i=m?cols.findIndex(v=>creName(v)===m):-1;
  return i>=0?i:kind==='stores'?Math.max(0,cols.findIndex(v=>/chinook/i.test(creName(v)))):0}
function creRememberCol(kind,gid,col){const s=store('jac-cre-v1')||{};s[kind]=col?creName(col):'';s[kind+'-tab']=gid;store('jac-cre-v1',s)}
function renderCRE(kind){if(CRE.kind!==kind){Object.assign(CRE,{kind,gid:'',col:null,edits:{},adds:[],auto:'',key:'',q:'',found:[],picked:false})}
  const title=kind==='cefo'?'CEFO change request':'Stores change request';
  const hd=`<div class="head"><div><h2>${title}</h2></div></div>`;
  const first=CRE.data[kind+'|'];if(!first){creLoad(kind,'');return `<section class="cre-sec" id="cre">${hd}<p class="empty loading">Reading the tabs…</p></section>`}
  const tabs=first.tabs||[first.tab].filter(Boolean);if(!CRE.gid){const t=store('jac-cre-v1')?.[kind+'-tab'];CRE.gid=tabs.some(x=>x.gid===t)?t:first.tab?.gid||''}
  const gid=CRE.gid,d=CRE.data[kind+'|'+gid];if(!d)creLoad(kind,gid);
  const cols=creCols(d);if(d&&!CRE.picked&&cols.length){CRE.col=creAutoCol(kind,cols);CRE.picked=true}
  const col=CRE.col!=null?cols[CRE.col]:null;
  if(kind==='stores'&&!PR.d&&!PR.loading&&!PR.err)prLoad();
  const pre=col?crePreset(kind,gid,col):null,pk=gid+'|'+(col?creName(col):'');
  if(col&&d&&!d.err)creSync(kind,gid,col,pre);
  const picker=`<div class="cre-pick"><div class="cre-chips" role="tablist" aria-label="${kind==='cefo'?'Role':'Vehicle'}">${cols.length>10?`<select data-crecol aria-label="Role">${cols.map((v,n)=>`<option value="${n}" ${n===CRE.col?'selected':''}>${esc(creName(v))}</option>`).join('')}</select>`
      :cols.map((v,n)=>`<button class="chip" role="tab" aria-pressed="${n===CRE.col}" data-crecolb="${n}">${esc(creLab(v,d))}${crePend(kind,gid,v)?` <b class="cre-pend" title="Requested changes, saved until the sheet shows them">${crePend(kind,gid,v)}</b>`:''}</button>`).join('')}</div>
    ${tabs.length>1?`<label class="cre-tab meta">Sheet tab <select data-cretab aria-label="Sheet tab">${tabs.map(t=>`<option value="${esc(t.gid)}" ${t.gid===gid?'selected':''}>${esc(t.name)}</option>`).join('')}</select></label>`:''}</div>`;
  let body='';
  if(d?.err)body='<p class="empty">Could not read this tab</p>';else if(!d)body='<p class="empty loading">Reading…</p>';
  else if(!col)body='<p class="empty">Nothing in this tab</p>';
  else{creRememberCol(kind,gid,col);const lines=new Map(col.lines.filter(l=>l.ci!=null).map(l=>[l.ci,l])),head=creHead(col),cells=creCells(col),key='cre',nch=cells.filter(x=>x.st!=='same').length;CRX[key]={head,cells};
    const row=(t,ci)=>{if(!t)return '';const ln=lines.get(ci),e=CRE.edits[ci]||{};if(!ln)return `<div class="row cre-row cre-note"><span class="meta">${esc(t)}</span><span></span><span></span></div>`;
      const st=e.del?'del':e.q!=null&&e.q!==ln.qty?'chg':'same',c=ln.opts?.[0];
      return `<div class="row cre-row df-${st}"><span class="cre-t"><span class="t">${esc(ln.text)}</span>${c?`<span class="mono meta">${esc(c)}</span>`:''}</span>
        ${e.del?'<span></span>':`<input type="number" min="1" step="1" value="${e.q??ln.qty}" data-creq="${ci}" aria-label="How many ${esc(ln.text)}">`}
        <button class="link" data-credel="${ci}">${e.del?'Restore':'Leave out'}</button></div>`};
    body=`<div class="cre">
      <div class="cre-edit"><div class="cre-sub">Lines <span class="meta">change a count or leave a line out</span></div><div class="card list">${col.cells.map(row).join('')}</div>
        <div class="cre-sub">Add an item <span class="meta">from the arsenal, or typed in</span></div>
        <div class="card list">${CRE.adds.map((a,j)=>`<div class="row cre-row df-add"><span class="cre-t"><span class="t">${esc(a.n)}</span><span class="mono meta">${esc(a.c)}${a.manual?' · typed in':''}</span></span><input type="number" min="1" step="1" value="${a.q}" data-creaq="${j}" aria-label="How many ${esc(a.n)}"><button class="link" data-creadel="${j}">Remove</button></div>`).join('')}
          <div class="row" style="grid-template-columns:1fr;gap:8px"><input type="search" data-creq-s value="${esc(CRE.q)}" placeholder="Search the arsenal" aria-label="Search the arsenal">
            ${CRE.found.map(f=>`<button class="link cefo-hit" data-creadd="${esc(f.c)}" data-cren="${esc(f.n)}">${esc(f.n)} <span class="mono">${esc(f.c)}</span></button>`).join('')}
            <details class="cre-man"><summary class="meta">Not in the arsenal? Type it in</summary><div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;gap:8px;align-items:center;margin-top:8px"><input type="text" data-creml value="${esc(CRE.ml)}" placeholder="Label" aria-label="Label"><input type="text" data-cremc value="${esc(CRE.mc)}" placeholder="Class name" aria-label="Item class name" class="mono"><button class="btn" data-creman>Add</button></div></details></div></div></div>
      <aside class="cre-side"><div class="cre-bar"><span class="t">The sheet column</span><span class="meta">${nch?`${nch} change${nch>1?'s':''} requested, saved until the sheet shows ${nch>1?'them':'it'}`:'no change requested'}</span></div>
        ${crPreview(head,cells,key)}${(GDX.cur={kind,col,cells,head,sid:(d.sheet||'').match(/\/d\/([^/]+)/)?.[1],gid},GD_SHOW&&amCanFix()?gdBlock(kind,col,cells,head,d,gid):'')}</aside></div>`}
  return `<section class="cre-sec" id="cre">${hd}${picker}${body}</section>`}
document.addEventListener('change',e=>{const t=e.target;
  if(t.matches('[data-cretab]')){Object.assign(CRE,{gid:t.value,col:null,edits:{},adds:[],picked:false});route(true)}
  else if(t.matches('[data-crecol]')){Object.assign(CRE,{col:+t.value,edits:{},adds:[]});route(true)}
  else if(t.matches('[data-creq]')){const ci=+t.dataset.creq;CRE.edits[ci]={...(CRE.edits[ci]||{}),q:Math.max(1,parseInt(t.value)||1)};route(true)}
  else if(t.matches('[data-creaq]')){CRE.adds[+t.dataset.creaq].q=Math.max(1,parseInt(t.value)||1);route(true)}
  else if(t.matches('[data-creml]'))CRE.ml=t.value;else if(t.matches('[data-cremc]'))CRE.mc=t.value});
document.addEventListener('input',e=>{const t=e.target;if(t.matches('[data-creml]'))CRE.ml=t.value;else if(t.matches('[data-cremc]'))CRE.mc=t.value;if(!t.matches('[data-creq-s]'))return;CRE.q=t.value;clearTimeout(t._t);
  t._t=setTimeout(async()=>{if(CRE.q.trim().length<2){CRE.found=[];route(true)}else{const r=await fetch(`/api/arsenal/search?q=${encodeURIComponent(CRE.q)}`);CRE.found=r.ok?(await r.json()).slice(0,10):[];route(true)}
    const n=document.querySelector('[data-creq-s]');if(n){n.focus();n.setSelectionRange(n.value.length,n.value.length)}},250)});
document.addEventListener('click',e=>{const b=e.target.closest('[data-credel],[data-creadd],[data-creadel],[data-creman],[data-crecolb],[data-crereset]');if(!b)return;const d=b.dataset;
  if(d.crecolb!=null){Object.assign(CRE,{col:+d.crecolb,edits:{},adds:[],auto:''});route(true);return}
  if(d.crereset!=null){Object.assign(CRE,{edits:{},adds:[]});route(true);return}
  if(d.credel!=null){const ci=+d.credel;CRE.edits[ci]={...(CRE.edits[ci]||{}),del:!CRE.edits[ci]?.del};route(true);return}
  if(d.creadd){const x=CRE.adds.find(a=>lc(a.c)===lc(d.creadd));if(x)x.q++;else CRE.adds.push({c:d.creadd,n:d.cren||d.creadd,q:1});CRE.q='';CRE.found=[];route(true);return}
  if(d.creadel!=null){CRE.adds.splice(+d.creadel,1);route(true);return}
  if('creman'in d){const c=CRE.mc.trim(),n=CRE.ml.trim()||c;if(!c&&!n){toast('Give a label or a class name');return}CRE.adds.push({c:c||'(class name unknown)',n,q:1,manual:true});CRE.ml='';CRE.mc='';route(true)}});
function renderPresets(){const head=`<div class="head"><h2>RLC presets</h2><span class="meta">What the Stores page copies</span></div>`;
  if(!PR.d){if(!PR.loading&&!PR.err)prLoad();return `<section id="presets">${head}<p class="empty ${PR.err?'':'loading'}">${PR.err?'Could not read the presets':'Reading the presets…'}</p></section>`}
  if(!SST.list&&!SST.loading)sstLoad();
  const ed=PR.d.can_edit&&!state.viewAs,rq=PR.d.can_request&&!state.viewAs,lst=prList(),cols=prCols(),dirty=!!PR.draft,reqs=PR.d.requests||{};
  // first import from the document: link each preset to its stores column by name
  if(PR.d.source==='doc'&&ed&&cols.length&&!PR.draft){PR.draft=lst.map(p=>({...p,col:p.col||prGuess(p.name,cols)}));return renderPresets()}
  const colName=k=>cols.find(c=>c.key===k)?.label||'';
  // the items, with what changed against base inline: added green, changed yellow (was), left out red (Restore while editing)
  const items=(p,i,can,base)=>{const rows=base?itemDiff(base,p.items):p.items.map(([c,q])=>({c,q,st:'same'}));
    return `<div class="card list">${base&&dfCount(rows)?`<div class="row" style="grid-template-columns:1fr">${DF_LEGEND}</div>`:''}${rows.map(x=>{const j=p.items.findIndex(y=>y[0]===x.c&&y[1]>0);
      return `<div class="row df-${x.st}" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr) 90px ${can?'70px':''}"><span class="t">${esc(prName(x.c))}${x.st==='chg'?`<span class="meta"> was ${x.was}x</span>`:x.st==='del'?`<span class="meta"> was ${x.was}x</span>`:''}</span><span class="mono meta">${esc(x.c)}</span>
      ${x.st==='del'?`<span></span>${can?`<button class="link" data-prrestore="${i}|${x.was}|${esc(x.c)}">Restore</button>`:''}`:can?`<input type="number" min="0" step="1" value="${x.q}" data-pritq="${i}|${j}" aria-label="How many ${esc(prName(x.c))}" style="width:80px"><button class="link" data-pritdel="${i}|${j}">Remove</button>`:`<span class="mono">${x.q}x</span>`}</div>`}).join('')}
    ${can?`<div class="row" style="grid-template-columns:1fr;gap:8px"><input type="search" data-prq="${i}" value="${esc(PR.q[i]||'')}" placeholder="Add from the arsenal: search" aria-label="Add an item to ${esc(p.name)}">${(PR.found[i]||[]).map(f=>`<button class="link cefo-hit" data-pradd="${i}|${esc(f.c)}">${esc(f.n)} <span class="mono">${esc(f.c)}</span></button>`).join('')}
      <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;gap:8px;align-items:center"><input type="text" data-prml="${i}" value="${esc(PR.ml[i]||'')}" placeholder="Not in the arsenal: label" aria-label="Label"><input type="text" class="mono" data-prmc="${i}" value="${esc(PR.mc[i]||'')}" placeholder="Item class name" aria-label="Item class name"><button class="btn" data-prman="${i}">Add</button></div></div>`:''}</div>`};
  // the change request for the stores sheet: the preset's column as the sheet has it, changed to these items
  const crFor=(p,now,base)=>{if(!base)return '';if(!p.col)return '';const[gid,...r]=p.col.split('|'),vk=r.join('|'),st=(SST.list||[]).find(x=>x.tab.gid===gid),n=st?st.vehicles.findIndex((v,j)=>stVk(v,j)===vk):-1;if(n<0)return '';
    const col=st.vehicles[n],cells=crFromDelta(col,base,now,prName),key='pr|'+p.id,head=[st.tab.name,col.unit,col.role];CRX[key]={head,cells};if(!cells.some(x=>x.st!=='same'))return '';
    return `<details class="st-list"><summary class="head" style="cursor:pointer"><h2 style="display:inline;font-size:14px">Change request for the stores sheet</h2> <span class="meta">${cells.filter(x=>x.st!=='same').length} changes against its column</span></summary>${crPreview(head,cells,key)}</details>`};
  // only for a preset that follows the stores sheet (the Chinook): what the sheet changed against our last seen preset
  const vs=(p,i)=>{const d=p.sheet?prVsSheet(p):null;if(!d||!d.n)return '';
    return `<div class="card" style="padding:12px;display:flex;gap:12px;align-items:center;flex-wrap:wrap;box-shadow:inset 0 0 0 1px var(--caution)"><span style="flex:1"><b>The stores sheet changed ${d.n} item${d.n>1?'s':''}</b> <span class="meta">marked in the list below, against our last seen preset. The presets already copy the sheet's items</span></span>${ed?`<button class="btn" data-prseen="${i}">Seen</button>`:''}</div>`};
  const rows=lst.map((p,i)=>{const r=reqs[p.id],can18=rq&&!ed&&p.req18&&!p.sheet,canI=(ed&&!p.sheet)||can18,dn=prVsSheet(p)?.n||0;
    return `<details class="pr" ${PR.open===p.id?'open':''} data-propen="${esc(p.id)}"><summary class="row" style="cursor:pointer;grid-template-columns:minmax(0,1fr) auto"><span><span class="t">${esc(p.name)}</span><span class="meta">${p.items.length} items${p.col?' · '+esc(colName(p.col)):' · no vehicle'}${p.sheet?' · follows the stores sheet':''}${p.req18&&!p.sheet?' · No. 18 Squadron HQ may ask for changes':''}</span></span><span style="display:flex;gap:6px">${dn&&p.sheet?`<span class="pill soon">Sheet changed (${dn})</span>`:''}${r?'<span class="pill soon">Change requested</span>':''}</span></summary>
      <div style="padding:12px 0;display:grid;gap:12px">
      ${ed?`<div class="fields g2" style="padding:0;border:0"><label>Name<input type="text" data-prf="${i}|name" value="${esc(p.name)}"></label>
        <label>Vehicle (stores column: identifier and spawn)<select data-prf="${i}|col"><option value="">No vehicle</option>${cols.map(c=>`<option value="${esc(c.key)}" ${c.key===p.col?'selected':''}>${esc(c.label)}</option>`).join('')}</select></label>
        <label style="display:flex;gap:8px;align-items:center;justify-content:flex-start;grid-column:1/-1"><input type="checkbox" data-prf="${i}|sheet" ${p.sheet?'checked':''} ${p.col?'':'disabled'}> Follow the stores sheet (the master): the column's items, always as the sheet has them</label>
        <label style="display:flex;gap:8px;align-items:center;justify-content:flex-start;grid-column:1/-1"><input type="checkbox" data-prf="${i}|req18" ${p.req18?'checked':''} ${p.sheet?'disabled':''}> No. 18 Squadron HQ may ask for changes</label><span><button class="link" data-prdel="${i}">Remove this preset</button></span></div>`:''}
      ${vs(p,i)}
      ${p.sheet?`<p class="note-line flush">${PR.d.sheet?.[p.id]?'These are the stores sheet\'s items: change them in the sheet':'Save first: then the stores sheet\'s items show here'}</p>`:''}
      ${r&&ed?`<div class="card" style="padding:12px;display:grid;gap:8px;box-shadow:inset 0 0 0 1px var(--caution)"><b>Change requested</b><span class="meta">${esc(r.by||'')} · ${esc((r.ts||'').slice(0,16).replace('T',' '))}${r.note?' · '+esc(r.note):''}</span>
        ${items({...p,items:r.items},'x',false,p.items)}${crFor(p,r.items,p.items)}
        <span style="display:flex;gap:12px"><button class="btn primary" data-prapprove="${esc(p.id)}">Approve</button><button class="link" data-prreject="${esc(p.id)}">Reject</button></span></div>`:''}
      ${r&&!ed&&rq?`<div style="display:grid;gap:8px"><p class="note-line flush">Your request is waiting for JAC HQ <button class="link" data-prreject="${esc(p.id)}">Withdraw</button></p>${items({...p,items:r.items},'x',false,p.items)}${crFor(p,r.items,p.items)}</div>`:''}
      ${r&&(ed||rq)?'':(()=>{const saved=PR.d.list.find(x=>x.id===p.id),now=can18?PR.req[p.id]||p.items.map(x=>[...x]):prItems(p),
        base=can18?(PR.req[p.id]?p.items:null):p.sheet?(PR.d.sheet?.[p.id]?p.items:null):PR.draft?(saved?saved.items:[]):null;
        return items({...p,items:now},can18?'r:'+p.id:i,canI,base)+crFor(p,now,base)})()}
      ${can18?`<div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><input type="text" data-prnote="${esc(p.id)}" placeholder="Why (optional)" style="flex:1;min-width:200px"><button class="btn primary" data-prask="${esc(p.id)}" ${PR.req[p.id]?'':'disabled'}>Ask JAC HQ for this change</button></div>`:''}
      </div></details>`}).join('');
  return `<section id="presets">${head}
    ${PR.d.source==='doc'?`<p class="note-line">Imported from the <a class="link" href="${esc(PR.d.doc)}" target="_blank" rel="noopener">presets document</a>${ed?'. Check the vehicle of each and save: from then on the cockpit keeps the presets and the document is no longer read':''}</p>`:''}
    <div class="card" style="padding:0 16px">${rows}</div>
    ${ed?`<div style="display:flex;gap:12px;align-items:center;margin-top:12px"><button class="link" data-pradd-preset>Add a preset</button><span style="flex:1"></span>${dirty&&PR.d.source!=='doc'?'<button class="link" data-prundo>Undo</button>':''}<button class="btn primary" data-prsave ${dirty?'':'disabled'}>Save for everyone</button></div>`
      :rq?'<p class="note-line">You can ask for changes to the presets marked for No. 18 Squadron HQ. JAC HQ approves them</p>':''}</section>`}
const prSet=(i,fn)=>{if(String(i).startsWith('r:')){const id=i.slice(2),p=PR.d.list.find(x=>x.id===id);PR.req[id]=PR.req[id]||p.items.map(x=>[...x]);fn(PR.req[id])}else{PR.draft=prList();fn(PR.draft[+i].items)}};
document.addEventListener('toggle',e=>{const t=e.target;if(t.matches?.('details[data-propen]')&&t.open)PR.open=t.dataset.propen},true);
document.addEventListener('change',e=>{const t=e.target;if(!PR.d)return;
  if(t.matches('[data-prf]')){const[i,k]=t.dataset.prf.split('|');PR.draft=prList();PR.draft[+i][k]=k==='req18'||k==='sheet'?t.checked:t.value||null;if(k==='name')PR.draft[+i].name=t.value;route(true);return}
  if(t.matches('[data-pritq]')){const[i,j]=t.dataset.pritq.split(/\|(?=\d+$)/);prSet(i,it=>{it[+j][1]=Math.max(0,parseInt(t.value)||0)});route(true)}});
document.addEventListener('input',e=>{const t=e.target;if(t.matches('[data-prml]')){PR.ml[t.dataset.prml]=t.value;return}if(t.matches('[data-prmc]')){PR.mc[t.dataset.prmc]=t.value;return}if(!t.matches('[data-prq]')||!PR.d)return;const i=t.dataset.prq;PR.q[i]=t.value;clearTimeout(t._t);
  t._t=setTimeout(async()=>{if(t.value.trim().length<2){PR.found[i]=[];route(true);return}const r=await fetch(`/api/arsenal/search?q=${encodeURIComponent(t.value)}`);PR.found[i]=r.ok?(await r.json()).slice(0,10):[];
    PR.found.names=PR.found.names||{};PR.found[i].forEach(f=>PR.found.names[f.c]=f.n);route(true);const n=document.querySelector(`[data-prq="${i}"]`);if(n){n.focus();n.setSelectionRange(n.value.length,n.value.length)}},250)});
document.addEventListener('click',async e=>{const b=e.target.closest('[data-prrestore],[data-prman],[data-prseen],[data-pradd],[data-pritdel],[data-prdel],[data-pradd-preset],[data-prundo],[data-prsave],[data-prask],[data-prapprove],[data-prreject]');if(!b||!PR.d)return;const d=b.dataset;
  if(d.prseen){const i=+d.prseen,list=prList().map((p,j)=>j===i?{...p,items:(PR.d.sheet[p.id]||[]).map(x=>[...x])}:p);
    if(await saveEntry('setting','presets',prPayload(list))){PR.draft=null;PR.d=null;toast('Seen');route(true)}return}
  if(d.prrestore){const id=d.prrestore.match(/^(r:[^|]*|\d+)\|(\d+)\|(.*)$/);if(!id)return;prSet(id[1],it=>{const x=it.find(y=>y[0]===id[3]);if(x)x[1]=+id[2];else it.push([id[3],+id[2]])});route(true);return}
  if(d.prman!=null){const i=d.prman,c=(PR.mc[i]||'').trim(),n=(PR.ml[i]||'').trim();if(!c){toast('The class name is needed: RLC adds items by class');return}if(n)PR.labels[c]=n;
    prSet(i,it=>{const x=it.find(y=>y[0]===c);if(x)x[1]++;else it.push([c,1])});PR.ml[i]='';PR.mc[i]='';route(true);return}
  if(d.pradd){const k=d.pradd.lastIndexOf('|'),i=d.pradd.slice(0,k),c=d.pradd.slice(k+1);prSet(i,it=>{const x=it.find(y=>y[0]===c);if(x)x[1]++;else it.push([c,1])});PR.q[i]='';PR.found[i]=[];route(true);return}
  if(d.pritdel){const[i,j]=d.pritdel.split(/\|(?=\d+$)/);prSet(i,it=>it.splice(+j,1));route(true);return}
  if(d.prdel){if(!confirm('Remove this preset for everyone (once saved)?'))return;PR.draft=prList();PR.draft.splice(+d.prdel,1);route(true);return}
  if('praddPreset'in d){PR.draft=prList();const id='preset-'+Date.now().toString(36);PR.draft.push({id,name:'NEW PRESET',items:[],col:null,req18:false});PR.open=id;route(true);return}
  if('prundo'in d){PR.draft=null;route(true);return}
  if('prsave'in d){const list=prList().map(p=>({id:p.id,name:(p.name||'').trim()||'PRESET',items:p.items.filter(x=>x[1]>0),col:p.col||null,req18:!!p.req18&&!p.sheet,sheet:!!p.sheet&&!!p.col}));
    if(await saveEntry('setting','presets',prPayload(list))){PR.draft=null;PR.d=null;PR.labels={};toast('Saved. The Stores page copies these now');route(true)}return}
  if(d.prask){const id=d.prask,note=document.querySelector(`[data-prnote="${id}"]`)?.value||'';
    if(await saveEntry('setting','presetreq|'+id,{items:PR.req[id],note,by:ME?.orbat?.[0]?.name||ME?.name||'',labels:Object.fromEntries(PR.req[id].filter(x=>PR.labels[x[0]]).map(x=>[x[0],PR.labels[x[0]]]))})){delete PR.req[id];PR.d=null;toast('Sent to JAC HQ');route(true)}return}
  if(d.prapprove){const id=d.prapprove,r=PR.d.requests[id],list=(PR.d.source==='doc'?prList():PR.d.list).map(p=>p.id===id?{...p,items:r.items}:p);
    if(await saveEntry('setting','presets',prPayload(list))&&await saveEntry('setting','presetreq|'+id,null)){PR.d=null;PR.draft=null;toast('Approved. The preset is changed for everyone');route(true)}return}
  if(d.prreject){if(await saveEntry('setting','presetreq|'+d.prreject,null)){PR.d=null;route(true)}}});
document.addEventListener('click',async e=>{const b=e.target.closest('[data-stveh],[data-stcopy],[data-stload],[data-stset],[data-streset],[data-stfind]');if(!b||!STORES.data)return;const s=storesState(),d=b.dataset;
  if('strlc'in d){if(b.disabled)return;b.disabled=true;busy(1);try{const r=await rlcExport(d.strlc==='one'?curN(s):null);try{await navigator.clipboard.writeText(r.text);toast(d.strlc==="one"?"Copied the preset. RLC: paste, Import":`Copied ${r.count} presets from ${r.tabs} tabs. RLC: paste, Import`)}catch(err){const ta=document.createElement('textarea');ta.value=r.text;ta.className='stores-cmd';ta.rows=4;ta.readOnly=true;b.after(ta);ta.focus();ta.select();toast('Selected, press Ctrl+C')}}
    catch(err){toast('Could not read the stores tabs')}finally{b.disabled=false;busy(-1)}return}
  if(d.stveh){s.veh[STORES.data.tab.gid]=d.stveh;storesSave(s);route(true);return}
  if('stload'in d){STORES.data=null;storesLoad(true);route(true);return}
  if('streset'in d){delete s.picks[s.cur];delete s.off[s.cur];storesSave(s);route(true);return}
  if(d.stfind){STORES.q[s.cur+'|'+d.stfind]='';route(true);setTimeout(()=>document.querySelector(`[data-stq="${d.stfind}"]`)?.focus(),0);return}
  if(d.stset){const[i,c]=d.stset.split('|'),f=(STORES.found[s.cur+'|'+i]||[]).find(x=>x.c===c);if(f){STORES.extra[c]=f;s.extraItems=s.extraItems||{};s.extraItems[c]=f}
    delete STORES.q[s.cur+'|'+i];if(STORES.data.night){storesSave(s);stNightSet(curN(s),(x,lk)=>{x.picks=x.picks||{};x.picks[lk[+i]]=c});return}
    (s.picks[s.cur]=s.picks[s.cur]||{})[i]=c;storesSave(s);route(true);return}
  if('stcopy'in d){const t=storesBuild(storesVeh(s),s).text;try{await navigator.clipboard.writeText(t);toast('Copied. Paste it into Execute Code on the vehicle')}catch(err){const ta=$('#stores-text');ta.closest('.st-list').open=true;ta.closest('details').open=true;ta.focus();ta.select();toast('Selected, press Ctrl+C')}}});
document.addEventListener('change',e=>{const t=e.target;if(!STORES.data||!t.matches('[data-stpick],[data-sttake],[data-sttab],[data-stempty]'))return;const s=storesState();
  if(t.matches('[data-sttab]')){s.tab=t.value;storesSave(s);STORES.data=null;STORES.q={};STORES.found={};storesLoad();route(true);return}
  if(t.matches('[data-stempty]')){s.empty=t.checked;storesSave(s);route(true);return}
  const n=curN(s),nd=STORES.data.night;
  if(t.dataset.sttake!=null){const i=+t.dataset.sttake;
    if(nd){stNightSet(n,(x,lk)=>{const o=new Set(x.off||[]);t.checked?o.delete(lk[i]):o.add(lk[i]);x.off=[...o]});return}
    const o=new Set(s.off[s.cur]||[]);t.checked?o.delete(i):o.add(i);s.off[s.cur]=[...o];storesSave(s);route(true);return}
  const i=t.dataset.stpick;if(t.value==='?'){STORES.q[s.cur+'|'+i]='';route(true);setTimeout(()=>document.querySelector(`[data-stq="${i}"]`)?.focus(),0);return}
  if(nd&&!(stIsOr(STORES.data.vehicles[n].lines[i])&&!stCanNight())){stNightSet(n,(x,lk)=>{x.picks=x.picks||{};if(t.value)x.picks[lk[i]]=t.value;else delete x.picks[lk[i]]});return}
  (s.picks[s.cur]=s.picks[s.cur]||{})[i]=t.value;storesSave(s);route(true)});
document.addEventListener('click',async e=>{const b=e.target.closest('[data-stcoy],[data-stcopycoy]');if(!b||!STORES.data)return;const s=storesStore(),d=STORES.data;
  if(b.dataset.stcoy){s.coy=b.dataset.stcoy;storesSave(s);STORES.data=null;storesLoad();route(true);return}
  const from=b.dataset.stcopycoy,src=entry('setting',`stnight|${d.tab.gid}|${from}`);if(!src){toast(`Nothing set for ${from} Coy yet`);return}
  if(!confirm(`Take the picks and the lines left out from ${from} Coy? The identifiers of ${d.night.date} Coy stay`))return;
  const veh={};Object.entries(src.veh||{}).forEach(([k,x])=>{const own=d.night.veh?.[k]||{},v=d.vehicles.find((y,n)=>stVk(y,n)===k),idk=new Set(v?stLineKeys(v).filter((_,i)=>v.lines[i].ident):[]);
    const picks={};Object.entries(x.picks||{}).forEach(([lk,c])=>{if(!idk.has(lk))picks[lk]=c});Object.entries(own.picks||{}).forEach(([lk,c])=>{if(idk.has(lk))picks[lk]=c});veh[k]={picks,off:x.off||[]}});
  if(await saveEntry('setting',`stnight|${d.tab.gid}|${d.night.date}`,{veh})){d.night={...d.night,veh};toast('Copied');route(true)}});
document.addEventListener('input',e=>{const t=e.target;if(!t.matches('[data-stq]')||!STORES.data)return;const s=storesState(),key=s.cur+'|'+t.dataset.stq;STORES.q[key]=t.value;
  clearTimeout(t._t);t._t=setTimeout(async()=>{if(t.value.trim().length<2){STORES.found[key]=[];route(true);return}
    const r=await fetch(`/api/arsenal/search?q=${encodeURIComponent(t.value)}`);STORES.found[key]=r.ok?(await r.json()).slice(0,12):[];
    const id=t.dataset.stq;route(true);const n=document.querySelector(`[data-stq="${id}"]`);if(n){n.focus();n.setSelectionRange(n.value.length,n.value.length)}},250)});
(()=>{const s=storesStore();Object.assign(STORES.extra,s.extraItems||{})})();
