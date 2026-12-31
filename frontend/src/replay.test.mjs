import {test} from 'node:test'
import assert from 'node:assert/strict'
import {replay} from './replay.mjs'
const rows=Array.from({length:45},(_,i)=>({time:1700000000+300*i,open:100+i,close:101+i,low:99+i,high:101+i}))
test('next bar execution and disjoint trades',()=>{
 let a=replay(rows,300,0,'breakout')
 assert.equal(a.trades[0].entry,121)
 assert.equal(a.trades[0].exit,124)
 assert.ok(a.trades.every((x,i)=>!i||x.time-a.trades[i-1].time>=1200))
 assert.equal(replay(rows,300,0,'breakout',2).trades[0].entry,122)
 assert.ok(replay(rows,300,15,'breakout').net<a.net)
})
test('no trades, missing bars, invalid costs and malformed OHLC',()=>{
 assert.equal(replay(rows,300,0,'revert').trades.length,0)
 assert.equal(replay(rows.filter((_,i)=>i!==34),300,0,'breakout'),null)
 assert.equal(replay(rows,300,NaN,'breakout'),null)
 assert.equal(replay([...rows.slice(0,-1),{...rows.at(-1),high:1}],300,0,'breakout'),null)
})
