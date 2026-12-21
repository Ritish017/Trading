'use strict';
const $ = id => document.getElementById(id);
const format = n => n.toLocaleString('en-IN',{maximumFractionDigits:2});
const money = n => n===null?'Unbounded':(n<0?'−₹':'₹')+format(Math.abs(n));
const presets = {
  'Call spread': [['call',0,1],['call',2,-1]],
  'Put spread': [['put',0,1],['put',-2,-1]],
  'Iron condor': [['put',-4,1],['put',-2,-1],['call',2,-1],['call',4,1]],
  'Long straddle': [['put',0,1],['call',0,1]]
};
let chain, atm, version=0, rows=[], preset='Call spread';
function invalidate(){
  version++; $('out').hidden=true; $('error').textContent='';
}
function quote(r){
  const data=chain.strikes[r.i][r.type];
  if(!data || !(data.ask>0 && data.bid>0 && data.ask>=data.bid))return '';
  return r.qty>0?data.ask:data.bid;
}
function pricing(){
  const n=rows.filter(r=>r.manual).length;
  const missing=rows.filter(r=>!(r.premium>0)).length;
  $('pricing').textContent=missing?missing+' missing or crossed quotes. Enter a positive premium for each.':n?n+' manual premium(s) included.':'Bid and ask estimates from the displayed snapshot.';
  $('add').disabled=!chain||rows.length>=8;
}
function redraw(){
  invalidate(); $('legs').replaceChildren();
  rows.forEach((r,index)=>{
    const row=document.createElement('div');row.className='legs';
    row.innerHTML='<label>Direction<select><option value="call">Call</option><option value="put">Put</option></select></label><label>Strike<select></select></label><label>Lots (+ buy, − sell)<input type="number" min="-100" max="100" required></label><label>Premium (₹)<input type="number" min="0.000001" max="10000000" step="any" required placeholder="Manual"></label><button type="button" aria-label="Remove leg">×</button>';
    const [kind,strike,qty,price,del]=row.querySelectorAll('select,input,button');
    kind.value=r.type;qty.value=r.qty;price.value=r.premium;
    chain.strikes.forEach((x,i)=>strike.add(new Option(format(x.strike),String(i))));
    strike.value=r.i;
    function reprice(){
      r.type=kind.value;r.i=+strike.value;r.manual=false;
      price.value=r.premium=quote(r);invalidate();pricing();
    }
    kind.onchange=strike.onchange=reprice;
    qty.oninput=()=>{const old=r.qty;r.qty=+qty.value;if(Math.sign(old)!==Math.sign(r.qty))reprice();invalidate()};
    price.oninput=()=>{r.manual=true;r.premium=+price.value;invalidate();pricing()};
    del.disabled=rows.length===1;
    del.onclick=()=>{rows.splice(index,1);redraw()};
    $('legs').append(row);
  });
  pricing();
}
function leg(type,offset,qty){
  const r={type,i:atm+offset,qty,manual:false};r.premium=quote(r);return r;
}
function choose(name){
  preset=name;rows=presets[name].map(args=>leg(...args));
  for(const b of $('presets').children)b.setAttribute('aria-pressed',String(b.textContent===name));
  redraw();
}
$('add').onclick=()=>{if(chain&&rows.length<8){rows.push(leg('call',0,1));redraw()}};
$('position').oninput=invalidate;
async function load(){
  invalidate();chain=null;rows=[];$('legs').replaceChildren();$('presets').replaceChildren();
  $('go').disabled=$('refresh').disabled=$('add').disabled=true;$('pricing').textContent='';
  $('status').dataset.ok='no';$('status').textContent='Loading Upstox snapshot…';
  try{
    const res=await fetch('/api/market/option-chain/NIFTY%2050',{cache:'no-store'});
    const d=await res.json();
    if(!res.ok||d.status!=='AVAILABLE'||d.symbol!=='NIFTY 50'||d.source!=='UPSTOX'||!Number.isFinite(d.spotPrice)||d.spotPrice<=0||
       !/^\d{4}-\d\d-\d\d$/.test(d.expiryDate)||!Array.isArray(d.strikes)||!d.strikes.every((s,i)=>Number.isFinite(s.strike)&&s.strike>0&&(!i||s.strike>d.strikes[i-1].strike)))throw Error();
    atm=d.strikes.reduce((j,x,i)=>Math.abs(x.strike-d.spotPrice)<Math.abs(d.strikes[j].strike-d.spotPrice)?i:j,0);
    if(atm<4||atm+4>=d.strikes.length||Date.parse(d.expiryDate+'T15:30:00+05:30')<=Date.now())throw Error();
    chain=d;
    for(const name of Object.keys(presets)){
      const b=document.createElement('button');b.textContent=name;b.onclick=()=>choose(name);$('presets').append(b);
    }
    choose(preset);$('go').disabled=false;
    $('status').textContent='Upstox snapshot · Spot '+format(d.spotPrice)+' · Expiry '+d.expiryDate+' · '+d.strikes.length+' strikes';
    $('status').dataset.ok='yes';
    if(rows.every(r=>r.premium>0))$('position').requestSubmit();
  }catch{
    $('status').textContent='Usable Upstox chain unavailable. Refresh to retry.';
  }finally{$('refresh').disabled=false}
}
$('refresh').onclick=load;
$('position').onsubmit=async e=>{
  e.preventDefault();invalidate();const rev=version;
  if(!chain||rows.some(x=>!x.qty||!(x.premium>0))){$('error').textContent='Each leg needs nonzero lots and a positive premium.';return}
  const body={expiry:chain.expiryDate,spot:chain.spotPrice,multiplier:+$('units').value,fee_bps:+$('fee').value,
    legs:rows.map(r=>({option_type:r.type,strike:chain.strikes[r.i].strike,qty:r.qty,premium:+r.premium}))};
  try{
    const res=await fetch('/api/research/expiry-payoff',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!res.ok)throw Error();
    const report=await res.json();if(rev!==version)return;
    $('basis').textContent=body.multiplier+' UNITS / LOT · FEES '+money(report.fees);
    $('cash').textContent=money(-report.entry_cost);$('best').textContent=money(report.best);$('worst').textContent=money(report.worst);
    $('roots').textContent=[...report.breakevens.map(format),...report.flat_intervals.map(([a,b])=>format(a)+'–'+(b===null?'∞':format(b)))].join(', ')||'None';
    $('risk').textContent=report.unbounded_loss?'Unbounded loss above the chart range. This position has uncovered short calls.':'Expiry only. Price gaps and margin calls may force an earlier exit.';
    $('risk').className=report.unbounded_loss?'warn':'';
    $('out').hidden=false;plot(report.curve);
  }catch{if(rev===version){$('out').hidden=true;$('error').textContent='Calculation failed. Review inputs and retry.'}}
};
function plot(points){
  const w=$('chart').clientWidth||620,h=248,x0=points[0][0],x1=points.at(-1)[0];
  const ys=points.map(p=>p[1]),lo=Math.min(0,...ys),hi=Math.max(0,...ys);
  const X=x=>12+(x-x0)/(x1-x0)*(w-24),Y=y=>22+(hi-y)/(hi-lo||1)*187;
  const base=Y(0),line=points.map(([x,y])=>X(x)+','+Y(y)).join(' ');
  $('chart').setAttribute('viewBox','0 0 '+w+' '+h);
  $('chart').innerHTML='<defs><clipPath id="profit"><rect width="'+w+'" height="'+base+'"/></clipPath></defs>'+
    '<path stroke="#566479" stroke-dasharray="4 4" d="M12 '+base+' H'+(w-12)+'"/>'+
    '<path stroke="#8190aa" stroke-dasharray="2 5" d="M'+X(chain.spotPrice)+' 10 V215"/>'+
    ['#ff9e92','#64dfb2'].map((color,i)=>'<g '+(i?'clip-path="url(#profit)"':'')+'><polygon points="12,'+base+' '+line+' '+(w-12)+','+base+'" fill="'+(i?'#163b37':'#402933')+'"/><polyline points="'+line+'" fill="none" stroke="'+color+'" stroke-width="2.5"/></g>').join('')+
    '<g fill="#b7c5da" font-size="12"><text x="12" y="239">'+format(x0)+'</text><text x="'+(w-12)+'" y="239" text-anchor="end">'+format(x1)+'</text><text text-anchor="middle" x="'+X(chain.spotPrice)+'" y="13">Spot</text></g><circle id="dot" r="5" fill="#fff"/>';
  const slider=$('slider');slider.max=points.length-1;slider.value=points.findIndex(p=>p[0]===chain.spotPrice);
  slider.oninput=()=>{const [x,y]=points[+slider.value];$('point').textContent='At '+format(x)+'  ·  P&L '+money(y);$('dot').setAttribute('cx',X(x));$('dot').setAttribute('cy',Y(y))};slider.oninput();
}
load();
