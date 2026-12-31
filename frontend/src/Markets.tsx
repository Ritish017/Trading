import {useEffect,useMemo,useState} from 'react';
import {RefreshCw,Search,ArrowUpRight,Star,ChartCandlestick,ChartLine,Layers,Newspaper,ShieldCheck} from 'lucide-react';
import './markets.css';
import {Desk,Status} from './Desk';

const starter=[
  ['NIFTY 50','Nifty 50','NSE','N'],['BTC','Bitcoin','Crypto','₿'],['GOLD','Gold','MCX','Au'],
  ['RELIANCE.NS','Reliance','NSE','R'],['ETH','Ethereum','Crypto','Ξ'],['SILVER','Silver','MCX','Ag'],
  ['TCS.NS','TCS','NSE','T'],['SOL','Solana','Crypto','S'],['INFY.NS','Infosys','NSE','I'],
  ['HDFCBANK.NS','HDFC Bank','NSE','H'],['SBIN.NS','SBI','NSE','S']
];
const fmt=(x:number)=>Number.isFinite(x)?x.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
const stamp=(x:number)=>x?new Date(x*1000).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Kolkata'})+' IST':'No timestamp';
const sign=(x:number)=>Number.isFinite(x)?(x>0?'+':'')+fmt(x)+'%':'—';
const tone=(x:number)=>x>0?'up':x<0?'down':'';
const currency=(a:string[])=>a[2]==='Crypto'?'$':'₹';
const market=(g:string)=>starter.filter(a=>a[2]===g).map(a=>a[0]);
const get=async(path:string,signal:AbortSignal)=>{
  const response=await fetch('/api/'+path,{signal,cache:'no-store'});
  if(!response.ok)throw Error();
  return response.json();
};
function graphData(bars:any[]){
  return bars.filter(b=>Number.isFinite(b.time)&&b.time>0&&[b.open,b.close,b.high,b.low].every(v=>Number.isFinite(v)&&v>0))
    .sort((a,b)=>a.time-b.time).slice(-96);
}
function Graph({bars,candles}:{bars:any[],candles:boolean}){
  const [hover,set]=useState<number|null>(null);
  const i=Math.min(hover??bars.length-1,bars.length-1),bar=bars[i];
  const top=Math.max(...bars.map(b=>b.high)),bottom=Math.min(...bars.map(b=>b.low));
  const x=(n:number)=>8+n*682/(bars.length-1),y=(n:number)=>14+230*(top-n)/(top-bottom||1);
  const points=bars.map((b,j)=>x(j)+','+y(b.close)).join(' ');
  const color=bars[bars.length-1].close>=bars[0].open?'#34d399':'#fb7185';
  return <div className="mgraph">
    <div className="mohlc"><span>{stamp(bar.time)}</span>{['open','high','low','close'].map(k=><span key={k}>{k.toUpperCase()[0]} <b>{fmt(bar[k])}</b></span>)}</div>
    <div className="mplot">
    <svg role="img" aria-label="Price history. Use the range below to inspect each bar" viewBox="0 0 700 260" preserveAspectRatio="none"
     onPointerMove={e=>{const r=e.currentTarget.getBoundingClientRect();set(Math.round(Math.max(0,Math.min(1,((e.clientX-r.left)/r.width*700-8)/682))*(bars.length-1)))}}
     onPointerLeave={()=>set(null)}>
      <defs><linearGradient id="area" x2="0%" y2="100%"><stop stopColor={color} stopOpacity=".25"/><stop offset="1" stopColor={color} stopOpacity="0"/></linearGradient></defs>
      {[14,71.5,129,186.5,244].map(h=><path key={h} d={'M0 '+h+' H700'} stroke="#383a47" strokeDasharray="4 5"/>)}
      {candles?bars.map((b,j)=><g key={j} stroke={b.close>=b.open?'#34d399':'#fb7185'}>
        <line x1={x(j)} x2={x(j)} y1={y(b.high)} y2={y(b.low)}/>
        <line x1={x(j)} x2={x(j)} y1={y(b.open)} y2={y(b.close)+.2} strokeWidth={430/bars.length}/>
      </g>):<><polygon points={'8,260 '+points+' 690,260'} fill="url(#area)"/><polyline points={points} fill="none" stroke={color} strokeWidth="2.5" vectorEffect="non-scaling-stroke"/></>}
      <path stroke="#8294ae" d={'M'+x(i)+' 0 V260'} strokeDasharray="4 4"/><circle cx={x(i)} cy={y(bar.close)} r="4" fill="white"/>
    </svg><aside>{[0,.25,.5,.75,1].map(f=><span key={f}>{fmt(top-f*(top-bottom))}</span>)}</aside></div>
    <input type="range" aria-label="Inspect bar" min={0} max={bars.length-1} value={i} onChange={e=>set(+e.target.value)}/>
    <div className="mbetween"><span>{stamp(bars[0].time)}</span><span>{stamp(bars.at(-1).time)}</span></div>
  </div>
}
export default function Markets({initial}:{initial:string}){
  const [group,filter]=useState(initial),[ticker,pick]=useState(initial==='Crypto'?'BTC':initial==='MCX'?'GOLD':'NIFTY 50');
  const [search,find]=useState(''),[version,refresh]=useState(0),[quotes,q]=useState<Record<string,any>>({});
  const [history,setBars]=useState<any>(null),[candles,style]=useState(false);
  const [stars,star]=useState<string[]>(()=>{try{const a=JSON.parse(localStorage.getItem('apex.pinned')||'[]');return Array.isArray(a)?a:[]}catch{return []}});
  const [dirs,save]=useState<Record<string,string[][]>>({});
  const [limit,more]=useState(40);
  useEffect(()=>{
    const ctrl=new AbortController();
    if(initial!=='All')return;
    for(const ex of ['NSE','BSE']){
      get('listings/'+ex,ctrl.signal).then(rows=>{
        if(!ctrl.signal.aborted)save(prev=>({...prev,[ex]:Array.isArray(rows)?rows:[]}));
      }).catch(()=>{if(!ctrl.signal.aborted)save(prev=>({...prev,[ex]:[]}))});
    }
    return ()=>ctrl.abort();
  },[version]);
  const universe=useMemo(()=>{
    const rows=[...(dirs.NSE||[]),...(dirs.BSE||[])];
    // Exchange names may be truncated. Match fund labels on the same ISIN only.
    const funds=new Set(rows.filter(a=>a[0].includes('|INF')&&(a[4]==='ETF'||a[3].endsWith('ETF')||(a[2]==='BSE'&&a[4]==='E'))).map(a=>a[0].split('|')[1]));
    const merged=starter.map(a=>a.slice());
    const extras:string[][]=[];
    for(const row of rows){
      const a=row.slice();
      if(funds.has(a[0].split('|')[1]))a[4]='ETF';
      const saved=a[2]==='NSE'&&merged.find(x=>x[0]===a[3]+'.NS');
      if(saved){saved[6]=a[0];saved[7]=a[1];saved[8]=a[5]}
      else extras.push(a);
    }
    return [...merged,...extras];
  },[dirs]);
  const active=universe.find(a=>a[0]===ticker)||starter[0],crypto=active[2]==='Crypto',mcx=active[2]==='MCX';
  const external=ticker.includes('_EQ|');
  const listingKey=external?ticker:active[6];
  const current=quotes[ticker],price=(a:string[])=>quotes[a[0]]?.price?currency(a)+fmt(quotes[a[0]].price):quotes[a[0]]?'—':a[4]&&a[0]!==ticker?'View':'…';
  const clean=(s:string)=>s.toUpperCase().replace(/[^A-Z0-9]/g,'');
  const needle=clean(search);
  const symbol=(a:string[])=>a[4]!==undefined?a[3]:a[0].split('.')[0];
  const matches=(a:string[],g:string)=>g==='All'||(g==='Pinned'?stars.includes(a[0])&&(initial==='All'||a[2]===initial):g==='ETFs'?a[4]==='ETF':a[2]===g);
  const listed=universe.filter(a=>matches(a,group)&&(!needle||clean([a[0],a[1],symbol(a),a[4],a[5],a[6],a[7],a[8]].join(' ')).includes(needle)))
  const rank=(a:string[])=>clean(symbol(a))===needle?0:clean(symbol(a)).startsWith(needle)?1:clean(a[1]).startsWith(needle)?2:3;
  if(needle)listed.sort((a,b)=>rank(a)-rank(b));
  function choose(a:string[]){
    pick(a[0])
    if(window.matchMedia('(max-width:760px)').matches)
      requestAnimationFrame(()=>document.querySelector('.mfocus')?.scrollIntoView({block:'start'}))
  }
  useEffect(()=>{more(40)},[group,search]);
  useEffect(()=>{
    if(!listingKey)return;
    const ctrl=new AbortController();
    const update=(v:any)=>{if(!ctrl.signal.aborted)q(prev=>({...prev,[listingKey]:v}))};
    get('listing-detail?key='+encodeURIComponent(listingKey),ctrl.signal).then(update).catch(()=>update({bars:[]}));
    return ()=>ctrl.abort();
  },[listingKey,version]);
  function pin(id:string){const a=stars.includes(id)?stars.filter(x=>x!==id):[...stars,id];star(a);try{localStorage.setItem('apex.pinned',JSON.stringify(a))}catch{}}
  useEffect(()=>{
    const ctrl=new AbortController(),signal=ctrl.signal;q({});
    async function load(g:string){
      const ids=market(g),updates:Record<string,any>={};
      for(const id of ids)updates[id]={};
      try{
        if(g==='Crypto'){
          const d=await get('research/crypto-spot',signal);
          for(const id of ids)if(d[id]?.source==='Kraken'&&d[id].price>0&&d[id].asof<=Date.now()/1000&&Date.now()/1000-d[id].asof<1080)updates[id]=d[id];
        }else{
          const data=await get('market/quotes?symbols='+encodeURIComponent(ids.join(',')),signal);
          for(const x of data){
            if(!ids.includes(x.symbol)||x.source!=='UPSTOX'||!(x.ltp>0)||!x.provider_timestamp)continue;
            updates[x.symbol]={price:x.ltp,source:'Upstox',asof:x.provider_timestamp,change:g==='MCX'?null:x.change_percent,
              contract:x.trading_symbol,unit:x.unit,high:x.high,low:x.low,open:x.open,volume:x.volume};
          }
        }
      }catch{/* Show unavailable, never substitute synthetic prices. */}
      if(!signal.aborted)q(prev=>({...prev,...updates}));
    }
    for(const g of ['NSE','Crypto','MCX'])load(g);
    return ()=>ctrl.abort();
  },[version]);
  useEffect(()=>{
    const ctrl=new AbortController();setBars(null);
    if(!crypto&&!external)get('market/candles/'+encodeURIComponent(ticker)+'?interval=5m&count=75&adjustment_mode=RAW',ctrl.signal)
      .then(d=>{if(!ctrl.signal.aborted)setBars({ticker,data:graphData(d.candles.filter((b:any)=>b.source==='UPSTOX'||(!mcx&&b.source==='YAHOO_FINANCE'&&b.symbol===ticker&&b.adjustment_status==='RAW_EXCHANGE_PRICE')))})})
      .catch(()=>{if(!ctrl.signal.aborted)setBars({ticker,data:[]})});
    return ()=>ctrl.abort();
  },[ticker,version]);
  const bars=crypto||external?current?.bars:history?.ticker===ticker?history.data:null;
  const detail=current?.price?current:null;
  const tools=[['#options','Options lab','Build spreads and inspect expiry risk',Layers],['#today','Market briefing','Read news and market context',Newspaper],['#setup','Trading setup','Review watchlists and paper controls',ShieldCheck]] as const;
  return <main className="markets">
    <div className="mbetween mtitle"><div><small>Market overview</small><h1>{group==='All'?'All markets':group==='Crypto'?'Crypto markets':group==='MCX'?'Commodity futures':group==='ETFs'?'Exchange-traded funds':group==='NSE'||group==='BSE'?group+' listings':'Pinned markets'}</h1></div>
      <div className="mrow"><span className="badge">Snapshots · Read only</span><button onClick={()=>refresh(x=>x+1)}><RefreshCw size={15}/> Refresh</button></div></div>
    <Status quotes={quotes} version={version}/>
    <div className="mstrip" data-group={initial}>{(initial==='All'?[universe[0],universe[1],universe[2],universe[4]]:starter.map((_,i)=>universe[i]).filter(a=>a[2]===initial)).map(a=><button key={a[0]} onClick={()=>{filter(initial);find('');choose(a)}} aria-pressed={a===active}>
      <span className="mbetween"><span>{a[1]}</span><small>{a[2]==='Crypto'?'USD · 24H':a[2]==='MCX'?'MCX · FUT':'NSE'}</small></span>
      <strong>{price(a)}</strong> <span className={tone(quotes[a[0]]?.change)}>{a[2]==='MCX'?' / 10g':sign(quotes[a[0]]?.change)}</span>
    </button>)}</div>
    <nav className="quick" aria-label="Dashboard shortcuts">
      <button onClick={()=>window.scrollTo(0,0)}>Overview</button>
      <button onClick={()=>document.getElementById('explorer')?.scrollIntoView()}>Search</button>
      <button onClick={()=>document.getElementById('chart')?.scrollIntoView()}>Chart</button>
      <button onClick={()=>document.getElementById('research')?.scrollIntoView()}>Research</button>
      
    </nav>
    <div className="mgrid"><section className="mwatch" id="explorer"><h2>Market explorer</h2>
      <label><Search size={16}/><input placeholder="Name, ticker or ISIN" aria-label="Name, ticker or ISIN" value={search} onChange={e=>find(e.target.value)}/></label>
      <div className="mfilters">{(initial==='All'?['All','NSE','BSE','ETFs','Crypto','MCX','Pinned']:[initial,'Pinned']).map(g=><button key={g} aria-pressed={g===group} onClick={()=>{filter(g);const a=universe.find(a=>matches(a,g)&&(!needle||clean(symbol(a))===needle));if(a)pick(a[0])}}>{g}</button>)}</div>
      <p role="status">{listed.length.toLocaleString('en-IN')} results · Select for price &amp; chart<br/>
      {initial==='All'&&['NSE','BSE'].map(ex=><span key={ex}>{ex} {dirs[ex]?.length?.toLocaleString('en-IN')|| (dirs[ex]?'unavailable · retry with Refresh':'loading…')} &nbsp;</span>)}</p>
      <div className="mlist" key={group+search}>{listed.slice(0,limit).map(a=><div className="mitem" key={a[0]} data-selected={a===active}>
        <button aria-label={'Pin '+a[1]} aria-pressed={stars.includes(a[0])} onClick={()=>pin(a[0])}><Star size={14} fill={stars.includes(a[0])?'currentColor':'none'}/></button>
        <button onClick={()=>choose(a)}><span>{a[4]!==undefined?symbol(a):a[1]}<small>{a[2]} · {a[4]!==undefined?a[1]:symbol(a)}</small></span><span>{price(a)}<small className={tone(quotes[a[0]]?.change)}>{a[2]==='MCX'?'Futures':!quotes[a[0]]&&a[4]?a[4]:sign(quotes[a[0]]?.change)}</small></span></button>
      </div>)} {listed.length>limit&&<button className="nextPage" onClick={()=>more(limit+40)}>Show more results</button>}{!listed.length&&<p>{group==='Pinned'?'Use the stars to pin markets.':!dirs.NSE||!dirs.BSE?'Loading exchange listings…':'No matches in this filter. Try All.'}</p>}</div>
      <p>{initial==='All'?'Indian change vs previous close. ETF labels are inferred. Search All for untagged funds. Crypto uses 24h change.':initial==='Crypto'?'USD spot · Change over 24 hours.':'MCX futures · Check the contract and unit.'} All times in IST.</p>
    </section>
    <div className="mfocus" id="chart"><section>
      <div className="mbetween"><div><small>{active[2]} &nbsp; / &nbsp; {crypto?'USD SPOT':mcx?'FUTURES':external?active[3]+' · '+ticker.split('|')[1]:'INR'}</small>
      <h2>{detail?.contract||active[1]} {crypto?'· '+ticker+'/USD':''}</h2></div>
      {bars?.length>1&&<div className="mrow">{[ChartLine,ChartCandlestick].map((Icon,i)=><button key={i} aria-label={i?'Candles':'Line'} aria-pressed={candles===!!i} onClick={()=>style(!!i)}><Icon size={18}/></button>)}</div>}</div>
      <div className="mprice">{price(active)} <span className={tone(detail?.change)}>{mcx?detail?.unit:sign(detail?.change)}</span></div>
      <p>{detail?detail.source+' · '+(crypto?'15 min close':'Last quote')+' · '+stamp(detail.asof):current?'Quote unavailable':'Retrieving quote…'}</p>
      {bars?.length>1?<Graph key={ticker} bars={bars} candles={candles}/>:bars&&detail&&detail.high>detail.low&&detail.low>0&&detail.price>=detail.low&&detail.price<=detail.high?
        <div className="sessionRange">
          <small>SESSION RANGE</small>
          <div className="track"><i style={{left:((detail.price-detail.low)/(detail.high-detail.low)*100)+'%'}}/></div>
          <div className="mbetween"><span>Low ₹{fmt(detail.low)}</span><span>High ₹{fmt(detail.high)}</span></div>
          <p>Open ₹{fmt(detail.open)} · Volume {detail.volume?.toLocaleString('en-IN')}</p>
          <p>The marker shows the last price. Intraday history is unavailable.</p>
        </div>:<div className="mempty">{(!current||(!external&&!crypto&&bars===null))?'Loading history…':'Verified history unavailable for this instrument.'}</div>}
      <p>{crypto?'Kraken · Last 96 completed 15-minute bars':bars?.length>1?(bars.some((b:any)=>b.source==='YAHOO_FINANCE')?'Yahoo Finance · Delayed 5-minute history':'Upstox · 5-minute history'):'Upstox snapshot'} · Refresh for updates. Quotes can reflect the previous session.</p>
    </section>
    <Desk key={ticker} bars={bars} crypto={crypto} detail={listingKey?quotes[listingKey]:detail} cash={!!listingKey}/>
    <div className="mtools">{tools.map(([href,name,note,Icon])=><a key={name} href={href}><div className="mbetween"><Icon size={19}/><ArrowUpRight size={16}/></div><strong>{name}</strong><p>{note}</p></a>)}</div>
    </div></div>

  </main>
}
