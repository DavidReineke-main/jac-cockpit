/* JAC Cockpit: Logistics: orders for the night, receipt creator, order limit check. */
'use strict';
/* ---------- Logistics: orders for the night, receipt creator, order limit check ---------- */
function seeded(s){let h=2166136261;for(const c of String(s))h=Math.imul(h^c.charCodeAt(0),16777619);return((h>>>0)%1000)/1000}
const pkgOf=type=>{const t=(type||'').toLowerCase(),P=D.receipt?.packages||{};return P[t]||P[t.replace(/s$/,'')]||Object.values(P).find(p=>t.startsWith(p.name.toLowerCase().slice(0,4)))||null};
function suggestWeight(type,ref){const p=pkgOf(type);if(!p||!p.weight)return'N/A';return Math.round(p.weight*(1+seeded(ref)*4))+'kg'}
const dotDate=s=>s?s.split('-').reverse().join('.'):'';
const slashDate=s=>s?s.split('-').reverse().join('/'):'';
function receiptFrom(o){const type=(o?.type||'PALLET').toUpperCase(),p=pkgOf(type);
  return{auto:!o,ref:o?.ref||nextRef(),shipper:myName()||o?.ship||'',consignee:o?.req||'',grid:o?.to||'',pc:o?.pc||'1',pcs:o?.pcs||'1',type,weight:o?suggestWeight(type,o.ref):'',
    dims:p?.dims||'N/A',eta:o?.eta||nightsFor(defFlight())[0]||state.night,status:'PENDING',date:TODAY(),img:'',
    from:o?.from||'',coy:o?.coy||'',link:o?.link||'',flight:o?.flight||defFlight()}}
const defFlight=()=>FLIGHT_NAME[FLIGHT_OF_DAY[WD(state.night)]]||'';
const nextRef=()=>{const used=new Set((D.logi||[]).map(o=>o.ref));for(let n=1;n<=300;n++){const r='PALADIN'+String(n).padStart(3,'0');if(!used.has(r))return r}return''};
// next op nights of one flight, for the delivery date suggestions
function nightsFor(flight,n=5){const u=Object.keys(FLIGHT_NAME).find(k=>FLIGHT_NAME[k]===flight);if(!u)return[];
  return opNights(TODAY(),iso(new Date(NOW().getTime()+60*DAY))).filter(s=>FLIGHT_OF_DAY[WD(s)]===u).slice(0,n)}
const isJacPerson=p=>/^(JAC|No\. 18|No\. 662|ALIC)/.test(p?.sq||'')||/ALIC|Air Land/.test(p?.sq||'');
const C39={ref:'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-',codes:'101000111011101,111010001010111,101110001010111,111011100010101,101000111010111,111010001110101,101110001110101,101000101110111,111010001011101,101110001011101,111010100010111,101110100010111,111011101000101,101011100010111,111010111000101,101110111000101,101010001110111,111010100011101,101110100011101,101011100011101,111010101000111,101110101000111,111011101010001,101011101000111,111010111010001,101110111010001,101010111000111,111010101110001,101110101110001,101011101110001,111000101010111,100011101010111,111000111010101,100010111010111,111000101110101,100011101110101,100010101110111'.split(','),edge:'100010111011101'};
const LOGO='static/img/receipt-logo.png';
let logoImg=null;const getLogo=()=>{if(!logoImg){logoImg=new Image();logoImg.onload=()=>updatePrev();logoImg.src=LOGO}return logoImg};
const excelSerial=s=>{if(!s)return'';const[y,m,d]=s.split('-').map(Number);return String(Math.round((Date.UTC(y,m-1,d)-Date.UTC(1899,11,30))/864e5))};
const barcodeText=r=>{const n=excelSerial(r.date);return`${r.ref}-${n.slice(0,2)}${n.slice(-2)}`};
function forumLine(r){return `Received & Pending: [X] Date: ${dotDate(r.date)}\n${r.img?`[img]${r.img}[/img]`:'[img]paste the image link here[/img]'}`}
// Draws the shipping label exactly like the Receipt tab of the logistics sheet
function drawReceipt(r,s=2){const W=448,H=946,U=D.receipt?.unit||['Royal Air Force, RAF Odiham','No. 18 Squadron'],M='Inconsolata, ui-monospace, monospace';
  const c=document.createElement('canvas');c.width=W*s;c.height=H*s;const x=c.getContext('2d');x.scale(s,s);x.fillStyle='#fff';x.fillRect(0,0,W,H);
  const fit=(t,w,px,wt='400')=>{t=String(t||'');while(px>12){x.font=`${wt} ${px}px ${M}`;if(x.measureText(t).width<=w)break;px--}x.font=`${wt} ${px}px ${M}`;return t};
  const text=(t,xx,y,px,o={})=>{x.fillStyle=o.col||'#000';x.textAlign=o.al||'left';t=o.w?fit(t,o.w,px,o.wt):(x.font=`${o.wt||'400'} ${px}px ${M}`,String(t||''));x.fillText(t,xx,y);return t};
  const hl=y=>x.fillRect(0,y-2,W,4),vl=(xx,y1,y2)=>x.fillRect(xx-2,y1,4,y2-y1);
  x.setLineDash([2,3]);x.strokeStyle='#000';x.lineWidth=1;x.strokeRect(1,1,W-2,H-2);x.setLineDash([]);
  const lg=getLogo();if(lg.complete&&lg.naturalWidth)x.drawImage(lg,W/2-57,4,114,114);
  text(U[0],W/2,148,19,{al:'center'});text(U[1],W/2,178,19,{al:'center'});
  x.fillStyle='#000';[214,281,347,425,503,571,639,707].forEach(hl);vl(298,425,503);vl(152,571,707);
  const lab=(t,xx,y)=>text(t,xx,y+24,18,{wt:'700'});
  lab('SHIPPER',6,214);text(r.shipper,6,214+56,26,{w:430});
  lab('CONSIGNEE',6,281);text(r.consignee,6,281+56,26,{w:430});
  lab('REFERENCE#',6,347);text('DATE:',246,347+24,18,{wt:'700'});text(dotDate(r.date),346,347+24,18);text(r.ref,W/2,347+67,38,{al:'center',wt:'700',w:420});
  text(r.grid,149,425+62,28,{al:'center',w:270});lab('PCS',306,425);text(`${r.pc} OF  ${r.pcs}`,308,425+66,37,{w:132});
  lab('TYPE',6,503);text(r.type,W/2,503+57,28,{al:'center',w:420});
  lab('UNIT WEIGHT',6,571);text(r.weight,76,571+56,28,{al:'center',w:136});lab('DIMENSIONS',158,571);text(r.dims,298,571+56,28,{al:'center',w:276});
  lab('EST DELIVERY',6,639);text(slashDate(r.eta),76,639+56,28,{al:'center',w:140});lab('STATUS',158,639);text(r.status,298,639+56,28,{al:'center',w:276});
  const code='*'+barcodeText(r)+'*',bits=C39.edge+[...code.slice(1,-1)].map(ch=>{const i=C39.ref.indexOf(ch);return i<0?'':C39.codes[i]}).join('')+C39.edge,bw=414/bits.length;
  x.fillStyle='#000';for(let i=0;i<bits.length;i++)if(bits[i]==='1')x.fillRect(16+i*bw,712,bw+.4,132);
  text(barcodeText(r),W/2,872,18,{al:'center'});
  text('4th Infantry Brigade',6,935,19);const lk=text('www.4thib.co.uk',W-18,935,19,{al:'right',col:'#1a55c8'});const lw=x.measureText(lk).width;x.fillStyle='#1a55c8';x.fillRect(W-18-lw,938,lw,1);
  return c}
function updatePrev(){const im=document.getElementById('rc-prev');if(im&&state.rc)im.src=drawReceipt(state.rc,1).toDataURL()}
function checkOrder(text){const lines=String(text||'').split(/\n/).map(l=>l.trim().match(/^(\d+)\s*x\s*(.+)$/i)).filter(Boolean).map(m=>({n:+m[1],item:m[2]}));
  return(D.limits||[]).map(L=>{let re=null;try{re=new RegExp(L.pattern,'i')}catch(e){}const used=re?lines.filter(x=>re.test(x.item)).reduce((a,x)=>a+x.n,0):0;return{...L,used,excess:Math.max(0,used-L.limit)}})}
function orderDecision(res){const over=res.filter(r=>r.excess>0);
  return over.length?`Action: Rejected\nReason: The request is over the authorised limits:\n${over.map(r=>`- ${r.cat}: ${r.used} requested, limit ${r.limit} (${r.excess} too many)`).join('\n')}\nPlease resubmit within the limits.`
    :'Action: Approved\nReason: All quantities are within authorised limits'}
// Fills receipt fields from a pasted request. Understands "Label: value" lines and a grid like 123 456
function parseRequest(t){const o={},get=(re)=>{for(const l of String(t||'').split(/\n/)){const m=l.match(/^\s*[-*•]?\s*([^:=]{2,40})\s*[:=]\s*(.+?)\s*$/);if(m&&re.test(m[1].trim()))return m[2].replace(/\[\/?[a-z]+[^\]]*\]/gi,'').trim()}return''};
  o.consignee=get(/^(requested by|requester|requesting|name|callsign|consignee|for|recipient|member)/i);
  o.grid=get(/^(grid|location|destination|drop|delivery (grid|location|point)|to)/i);
  if(!o.grid){const m=String(t).match(/\b\d{3,4}\s*[-/. ]\s*\d{3,4}\b/);if(m)o.grid=m[0].trim()}
  const ty=get(/^(type|package|delivery type|transport)/i).toUpperCase()||String(t).toUpperCase();
  o.type=/R\s*&\s*R|RNR/.test(ty)?'R&R CONT.':/CONTAINER/.test(ty)?'CONTAINER':/VEHICLE/.test(ty)?'VEHICLE(S)':/AIRFRAME|HELI|AIRCRAFT/.test(ty)?'AIRFRAME(S)':/PALLET/.test(ty)?'PALLET':'';
  const pc=get(/^(pieces|pcs|quantity|amount)/i).match(/(\d+)\s*(?:of|\/)\s*(\d+)/i);if(pc){o.pc=pc[1];o.pcs=pc[2]}
  const fl=(get(/^(flight|delivery flight)/i)+' '+String(t).split(/\n/).slice(0,40).join(' ')).match(/\b(Alpha|Bravo|Charlie)\b/i);if(fl)o.flight=fl[1][0].toUpperCase()+fl[1].slice(1).toLowerCase();
  const eta=get(/^(eta|est|date|delivery date|night|when)/i).match(/(\d{4}-\d{2}-\d{2})|(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if(eta)o.eta=eta[1]||`${eta[4]}-${eta[3].padStart(2,'0')}-${eta[2].padStart(2,'0')}`;
  Object.keys(o).forEach(k=>{if(!o[k])delete o[k]});return o}
function prepLogistics(d,u){
  const orders=(D.logi||[]);document.fonts?.load('700 20px Inconsolata').then(()=>document.fonts.load('400 20px Inconsolata')).then(updatePrev);getLogo();
  const step=state.rcStep||0,r=state.rc,res=checkOrder(state.orderText),pasted=(state.orderText||'').trim();
  const inp=(k,l,cls='')=>`<label class="${cls}">${l}<input type="text" data-rc="${k}" value="${esc(r?.[k]||'')}"></label>`;
  const steps=n=>`<div class="note-line" style="display:flex;gap:16px;margin:0 0 12px"><b style="color:${n===1?'var(--fg)':'var(--fg2)'}">1 Details</b><b style="color:${n===2?'var(--fg)':'var(--fg2)'}">2 Receipt for the forum</b></div>`;
  let main='';
  if(step===0)main=(pdtOff(d,'logistics')?'<div class="banner" style="margin-bottom:12px">PDT week: usually no deliveries, and the checklist leaves logistics out. Receipts and the order check work as usual</div>':'')+renderLogi(d);
  else if(step===1)main=`<section>${secHead('New receipt','<button class="btn" data-rcback>Back to orders</button>')}${steps(1)}
    <div class="staff">
      <div class="card fields" style="border-top:0;margin-bottom:12px"><label>Paste the request, the fields below fill in. You can still edit them<textarea id="rc-paste" rows="4" placeholder="Paste the forum request here"></textarea></label><p class="note-line" id="rc-pasted" style="margin:0"></p></div>
      <div class="card fields g2" style="border-top:0">
        ${inp('ref','Reference')}${inp('shipper','Shipper')}<label class="full">Consignee, who is it for<input type="text" data-rc="consignee" list="rc-people" value="${esc(r.consignee)}" placeholder="Pick from the ORBAT or type"></label><datalist id="rc-people">${PEOPLE.map(p=>`<option value="${esc(pname(p))}">`).join('')}</datalist>
        ${inp('grid','To (grid)')}<label>Type<select data-rc="type">${['PALLET','CONTAINER','R&R CONT.','VEHICLE(S)','AIRFRAME(S)'].map(t=>`<option ${t===r.type?'selected':''}>${t}</option>`).join('')}</select></label>
        ${inp('pc','Piece')}${inp('pcs','Of pieces')}${inp('weight','Unit weight')}${inp('dims','Dimensions')}
        <label>Delivery flight<select data-rc="flight">${['Alpha','Bravo','Charlie'].map(f=>`<option ${f===r.flight?'selected':''}>${f}</option>`).join('')}</select></label>
        <label>Est. delivery<input type="text" data-rc="eta" id="rc-eta" list="rc-nights" value="${esc(r.eta)}" placeholder="Pick a ${esc(r.flight)} night"></label><datalist id="rc-nights">${nightsFor(r.flight).map(s=>`<option value="${s}" label="${dayLabel(s)} · ${esc(r.flight)} Flight">`).join('')}</datalist>
        ${inp('date','Date (YYYY-MM-DD)')}${inp('status','Status')}
        <div class="full"><button class="btn primary" data-rcmake>Create receipt</button></div>
      </div>
      <div><img id="rc-prev" alt="Receipt preview" style="width:100%;max-width:300px;border:1px solid var(--line,#ddd);background:#fff" src="${drawReceipt(r,1).toDataURL()}"></div>
    </div></section>`;
  else main=`<section>${secHead('Receipt ready','<button class="btn" data-rcback>Back to orders</button>')}${steps(2)}
    <div class="staff">
      <div><img id="rc-prev" alt="Receipt" style="width:100%;max-width:300px;border:1px solid var(--line,#ddd);background:#fff" src="${drawReceipt(r,1).toDataURL()}"></div>
      <div style="display:grid;gap:12px;align-content:start"><div class="card fields" style="border-top:0">
        <p class="note-line" style="margin:0">${r.img?`Image is hosted here. Paste the reply below into the forum`:`${esc(r.hostErr||'Image not hosted')}. Host it yourself and paste the link`}</p>
        <label>Image link<input type="url" data-rc="img" value="${esc(r.img)}" placeholder="https://img.lightshot.app/….png"></label>
        <textarea rows="3" readonly id="rc-post" aria-label="Forum reply">${esc(forumLine(r))}</textarea>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" data-copy="rc-post">Copy forum reply</button><button class="btn" data-rcnew>Make another</button><button class="btn" data-rcedit>Edit</button></div></div></div>
    </div></section>`;
  return `${main}
  ${step?'':`<section>${secHead('Order check','<span class="meta">Replaces the Order Limit Checker. Limits from its sheet</span>')}
    <div class="staff">
      <div class="card fields" style="border-top:0"><label>Company request<textarea id="order-text" rows="10" placeholder="Paste the full request. Lines like “5x Bandolier (Rifle)” are counted">${esc(state.orderText||'')}</textarea></label>
        ${pasted?`<textarea id="order-decision" rows="6" readonly aria-label="Decision">${esc(orderDecision(res))}</textarea><div><button class="btn" data-copy="order-decision">Copy decision</button></div>`:''}</div>
      <div class="card limits">${res.map(x=>`<div class="${!pasted?'':x.excess?'over':'ok'}"><b>${esc(x.cat)}</b><span>${pasted?`${x.used} of ${x.limit}${x.excess?`, ${x.excess} over`:''}`:`Limit ${x.limit}`}</span></div>`).join('')||'<p class="empty" style="margin:0">Loading the limits</p>'}</div>
    </div></section>`}`}
function logiRow(o,receipt=false){return `<div class="row" style="grid-template-columns:96px minmax(0,1fr) auto"><span class="mono" style="color:var(--fg2)">${esc(o.ref)}</span>
    <span style="min-width:0"><span class="t">${esc((o.type||'Order').toLowerCase().replace(/^./,c=>c.toUpperCase()))} to ${esc(o.to)}</span><span class="meta">${esc(o.coy)} · from ${esc(o.from)} · shipper ${esc(o.ship||'not set')}</span></span>
    <span class="right">${receipt?`<button class="btn" data-rcnew="${esc(o.ref)}">Receipt</button>`:''}<span class="st ${o.status==='Completed'?'ok':o.status==='Rejected'?'late':'open'}">${esc(o.status||'Open')}</span>${o.link?`<a class="link" href="${esc(o.link)}" target="_blank" rel="noopener">Thread</a>`:''}</span></div>`}
function renderLogi(d){if(!ready('logi'))return failBlock('logi');const fl=FLIGHT_NAME[FLIGHT_OF_DAY[WD(d)]],due=D.logi.filter(o=>o.eta===d&&o.flight===fl),recent=D.logi.filter(o=>o.flight===fl).slice(-3);
  return `<section><div class="head"><h2>Orders for ${esc(fl)} Flight, ${shortDate(d)}</h2><span><button class="btn primary" data-rcnew>Make new receipt</button> <a class="link" href="${sheetUrl(SHEETS.logi)}" target="_blank" rel="noopener">Open logistics sheet</a></span></div>
    <p class="note-line lead">Orders due this night go into the mission summary. Make a receipt for each one</p>
    <div class="card list">${due.length?due.map(o=>logiRow(o,true)).join(''):`<p class="empty" style="margin:0">No orders due on ${shortDate(d)}. Orders show up once they are in Requested Logistics with this flight and ETA</p>`}</div>
    ${due.length||!recent.length?'':`<p class="note-line" style="margin:16px 0 8px">Last orders ${esc(fl)} flew</p><div class="card list">${recent.map(o=>logiRow(o,true)).join('')}</div>`}</section>`}
