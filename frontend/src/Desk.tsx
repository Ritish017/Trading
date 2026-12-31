import {useEffect,useState} from 'react'
import {Activity,ArrowDownUp,ChartNoAxesCombined,ShieldCheck} from 'lucide-react'
import {replay} from './replay.mjs'
const num=(v:number)=>v.toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2})
const pc=(n:number)=>(n>0?'+':'')+num(n*100)+'%'
const clock=(s:number)=>new Date(s*1000).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour12:false})
function cell(name:string,value:string){return <div><small>{name}</small><strong>{value}</strong></div>}
export function Status({quotes,version}:{quotes:Record<string,any>,version:number}){
 const [net,state]=useState<any>({}),[now,tick]=useState(Date.now()/1000)
 useEffect(()=>{
  const c=new AbortController()
  state({})
  async function probe(){
   if(document.hidden)return
   const start=performance.now()
   try{
    const r=await fetch('/health',{signal:c.signal,cache:'no-store'})
    const api=await r.json()
    const latency=Math.round(performance.now()-start)
    let w:any={}
    try{w=await (await fetch('/health/worker',{signal:c.signal,cache:'no-store'})).json()}catch{}
    const active=w.is_stale===false&&Number.isFinite(w.heartbeat_age_seconds)&&w.heartbeat_age_seconds>=0&&w.heartbeat_age_seconds<=60&&['ONLINE','RUNNING','HEALTHY'].includes(w.worker_status)
    if(!c.signal.aborted)state({ok:r.ok&&api.status==='ONLINE',latency,active,at:Date.now()/1000})
   }catch{if(!c.signal.aborted)state({ok:false,at:Date.now()/1000})}
  }
  probe()
  const pulse=setInterval(probe,60000),count=setInterval(()=>tick(Date.now()/1000),5000)
  document.addEventListener('visibilitychange',probe)
  return ()=>{clearInterval(pulse);clearInterval(count);document.removeEventListener('visibilitychange',probe);c.abort()}
 },[version])
 const age=(id:string)=>{const s=Math.floor(now-quotes[id]?.asof);return !Number.isFinite(s)||s<0?'Unverified':s<60?s+'s ago':s<3600?Math.floor(s/60)+'m ago':Math.floor(s/3600)+'h ago'}
 const recent=net.at&&now-net.at<90
 return <details className="pulse"><summary><Activity size={16}/> System health <b>{!net.at?'Checking':!recent?'Check expired':!net.ok?'API unavailable':net.active?'Worker reporting':'Snapshots only'}</b><span>Details</span></summary>
 <div className="numbers">{cell('API round trip',recent&&net.ok?net.latency+' ms':'Unverified')}{cell('Worker heartbeat',recent&&net.active?'Recent':'Unverified')}{cell('Nifty quote',age('NIFTY 50'))}{cell('BTC bar close',age('BTC'))}{cell('Gold quote',age('GOLD'))}{cell('Real orders','Off')}</div>
 <p>Health checks run every minute while visible. Refresh prices manually. API response time excludes exchange and order latency.</p></details>
}
export function Desk({bars,crypto,detail,cash}:{cash:boolean,bars:any[],crypto:boolean,detail:any}){
 const [style,mode]=useState('breakout'),[cost,fee]=useState(10),[delay,wait]=useState(1)
 const [tab,open]=useState('Replay')
 const book=detail?.book
 const seconds=crypto?900:300
 const stats=replay(bars,seconds,cost,style,delay)
 const twice=replay(bars,seconds,cost*2,style,delay)
 const [capital,fund]=useState('100000'),[entry,price]=useState(''),[stop,loss]=useState('')
 const e=Number(entry||detail?.price),s=Number(stop),budget=Number(capital)
 const unit=e-s+e*.003
 const units=Math.floor(Math.min(budget*.0025/unit,budget*.10/e))
 const ok=Number.isSafeInteger(units)&&units>0&&s>0&&s<e&&budget>0
 return <section className="desk" id="research">
 <div className="mbetween"><h2>Research desk</h2><small>SIMULATION ONLY</small></div>
 <div className="mfilters">{[['Replay',ChartNoAxesCombined],['Depth',ArrowDownUp],['Risk',ShieldCheck]].map(([name,Icon]:any)=><button key={name} aria-pressed={tab===name} onClick={()=>open(name)}><Icon size={15}/>{name}</button>)}</div>
 {tab==='Replay'&&<>{stats?<><div className="numbers">{cell('5-bar move',pc(stats.momentum))}{cell('Prior 20 low',num(stats.rangeLow))}{cell('Prior 20 high',num(stats.rangeHigh))}</div>
 <div className="options"><select aria-label="Replay rule" value={style} onChange={e=>mode(e.target.value)}><option value="breakout">20-bar breakout</option><option value="revert">Mean reversion</option></select>
 <select aria-label="Execution delay" value={delay} onChange={e=>wait(+e.target.value)}><option value="1">Next open</option><option value="2">One bar later</option></select></div>
 <label>Cost per side · {cost} bps<input type="range" aria-label="Cost per side in basis points" min="0" max="75" value={cost} onChange={e=>fee(+e.target.value)}/></label>
 <div className="numbers">{cell('Completed trades',String(stats.trades.length))}{cell('Net return',stats.trades.length?pc(stats.net):'—')}{cell('Double costs',stats.trades.length&&twice?pc(twice.net):'—')}</div>
 <p>{style==='breakout'?'Enter after a close above the prior 20 highs.':'Enter after a close two standard deviations below the prior 20-bar mean.'} Hold three bars. Long only, one position at a time, full simulated allocation. Costs are illustrative.</p>
 {stats.trades.length>0&&<details><summary>Inspect simulated fills · IST</summary>{stats.trades.map((t:any)=><div className="mbetween" key={t.time}><span>{clock(t.time)}</span><span>{num(t.entry)} → {num(t.exit)}</span><strong>{pc(t.net)}</strong></div>)}</details>}
 <p>{stats.trades.length>0?'Max drawdown at exits '+pc(stats.drawdown)+' · ':''}{stats.count} consecutive completed bars · Small sample. This replay cannot establish profitability.</p></>:<p>Replay needs at least 24 consecutive completed bars with valid prices. Gaps and overnight breaks reset the sample.</p>}</>}
 {tab==='Depth'&&<>{book?<><div className="numbers">{cell('Best bid',num(book.bid))}{cell('Spread',book.spreadBps+' bps')}{cell('Best ask',num(book.ask))}</div>
 <div className="ladder"><small>Bid units</small><small>Bid</small><small>Ask</small><small>Ask units</small>{book.bids.map((b:number[],i:number)=><div key={i}><span>{b[1]}</span><b className="up">{num(b[0])}</b><b className="down">{num(book.asks[i][0])}</b><span>{book.asks[i][1]}</span></div>)}</div>
 <div className="depthbar"><div style={{width:book.bidShare+'%'}}/></div>
 <p>Bid share {book.bidShare}% over {book.levels} levels · Size-weighted midpoint ₹{book.weightedMid}. Snapshot only. Resting orders can change or disappear.</p></>:<p>No verified two-sided book. Select an NSE or BSE stock or ETF during trading hours. Empty, crossed and one-sided books are suppressed.</p>}</>}
 {tab==='Risk'&&<>{!cash?<p>This calculator covers long cash equities and ETFs only.</p>:<>
 <div className="numbers">{[['Paper cash ₹',capital,fund],['Entry ₹',entry,price],['Stop ₹',stop,loss]].map(([name,value,set]:any)=><label key={name}>{name}<input type="number" min="0" inputMode="decimal" value={value} placeholder={name==='Entry ₹'?String(detail?.price||''):''} onChange={e=>set(e.target.value)}/></label>)}</div>
 {ok?<div className="numbers">{cell('Units',String(units))}{cell('Allocation','₹'+num(units*e))}{cell('Modeled loss','₹'+num(units*unit))}</div>:<p>{stop?'Size blocked. Check prices and budget.':'Enter a stop below entry to model a long cash position.'}</p>}
 <p>Illustration only · 0.25% risk budget, 10% allocation cap and 30 bps reserve. Gaps can cause larger losses. No broker orders.</p></>}</>}
 </section>
}
