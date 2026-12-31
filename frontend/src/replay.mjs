// Bar-close observations only. No order transport. One long position at most.
export function replay(input,seconds,cost,style,delay=1){
  if(!Array.isArray(input)||!Number.isFinite(cost)||cost<0||cost>500||![1,2].includes(delay))return null
  const bars=input.filter(b=>b.time+seconds<=Date.now()/1000)
  if(bars.length<24)return null
  let start=bars.length-1
  while(start>0&&bars[start].time-bars[start-1].time===seconds)start--
  const rows=bars.slice(start)
  if(rows.length<24||rows.some(b=>![b.time,b.open,b.close,b.low,b.high].every(x=>Number.isFinite(x)&&x>0)||b.low>Math.min(b.open,b.close)||b.high<Math.max(b.open,b.close)))return null
  const trades=[]
  let wealth=1,peak=1,drawdown=0
  for(let i=20;i+delay+3<rows.length;i++){
    const previous=rows.slice(i-20,i)
    const mean=previous.reduce((v,b)=>v+b.close,0)/20
    const sd=Math.sqrt(previous.reduce((v,b)=>v+(b.close-mean)**2,0)/20)
    const trigger=style==='breakout'?rows[i].close>Math.max(...previous.map(b=>b.high)):rows[i].close<mean-2*sd
    if(!trigger)continue
    const entry=rows[i+delay],exit=rows[i+delay+3]
    const net=exit.open*(1-cost/10000)/(entry.open*(1+cost/10000))-1
    wealth*=1+net
    peak=Math.max(peak,wealth)
    drawdown=Math.max(drawdown,1-wealth/peak)
    trades.push({time:entry.time,net,entry:entry.open,exit:exit.open})
    i+=delay+2
  }
  const last=rows.at(-1),before=rows.slice(-21,-1)
  return {trades,net:wealth-1,drawdown,count:rows.length,
    rangeHigh:Math.max(...before.map(b=>b.high)),rangeLow:Math.min(...before.map(b=>b.low)),
    momentum:last.close/rows.at(-6).close-1,
    mean:before.reduce((v,b)=>v+b.close,0)/20}
}
