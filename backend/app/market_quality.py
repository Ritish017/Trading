"""Quality gates for trade snapshots. Never promote packet arrival time to trade time."""
from collections import Counter, OrderedDict, deque
from math import isfinite


class TickGate:
    def __init__(self, max_age=10, capacity=4096):
        self.max_age, self.capacity = max_age, capacity
        self.last, self.counts = OrderedDict(), Counter()
        self.delays = deque(maxlen=2048)

    def trade(self, key, timestamp, price, volume, now):
        try:
            t = float(timestamp)
            t = t / 1000 if t > 1e11 else t
            if not key or not isfinite(price) or price <= 0 or not isfinite(t) or t <= 0 or volume < 0:
                raise ValueError()
        except (ValueError, TypeError, OverflowError):
            self.counts['invalid'] += 1
            return None
        previous = self.last.get(key)
        if t > now or now-t > self.max_age:
            self.counts['clock_skew' if t>now else 'stale'] += 1
            return None
        if previous and t < previous[0]:
            self.counts['late'] += 1
            return None
        seen = previous[1] if previous and previous[0]==t else set()
        if (price,volume) in seen or len(seen)>=128:
            self.counts['duplicate_or_overflow'] += 1
            return None
        seen.add((price,volume))
        self.last[key] = (t,seen)
        self.last.move_to_end(key)
        if len(self.last)>self.capacity:
            self.last.popitem(last=False)
        self.delays.append((now-t)*1000)
        self.counts['accepted'] += 1
        return t

    def metrics(self, now):
        delays=sorted(self.delays)
        return dict(counts=dict(self.counts), recent_keys=sum(0<=now-v[0]<=self.max_age for v in self.last.values()),
                    p95_trade_age_ms=round(delays[int(.95*(len(delays)-1))],2) if delays else None)


def book(depth):
    """Top-of-book weighted mid plus imbalance over equal numbers of displayed levels."""
    def levels(side,reverse):
        pairs=[(float(r['price']),int(r['quantity'])) for r in depth[side][:5]]
        return sorted([(p,q) for p,q in pairs if isfinite(p) and p>0 and q>0],reverse=reverse)
    try:
        bids,asks=levels('buy',True),levels('sell',False)
        (bid,bq),(ask,aq)=bids[0],asks[0]
        if bid>=ask:
            return None
        n=min(len(bids),len(asks))
        b,a=sum(q for _,q in bids[:n]),sum(q for _,q in asks[:n])
        mid=(ask+bid)/2
        return dict(bid=bid,ask=ask,bidQty=bq,askQty=aq,spreadBps=round((ask-bid)*1e4/mid,2),
                    weightedMid=round((ask*bq+bid*aq)/(bq+aq),4),levels=n,
                    bidShare=round(100*b/(a+b),2),bids=bids[:n],asks=asks[:n])
    except (ValueError,TypeError,KeyError,OverflowError,IndexError):
        return None
