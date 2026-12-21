"""Single-contract event replay. No network or broker adapter."""
from bisect import bisect_right
from math import isfinite
from lab import consensus, validate, votes


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def number(x, integer=False):
    require(type(x) in ((int,) if integer else (int, float)) and isfinite(x) and x > 0,
            'Expected finite positive value')
    return x


def news_index(data):
    """Incoming events are append-only. Do not retroactively overwrite corrections."""
    times, alerts = [], []
    for e in data['news']:
        require(e['source'].strip() and e['headline'].strip(), 'Missing news attribution')
        t = number(e['received_ms'], True)
        require(number(e['published_ms'], True) <= t, 'Invalid publication time')
        require(e['impact'] in ('high','normal','unknown'), 'Invalid impact')
        if e['symbol'] in ('*', data['symbol']) and e['impact'] != 'normal':
            alerts.append((t, e['headline']))
    alerts.sort()
    for t in data['news_heartbeats_ms']:
        require(number(t, True) and (not times or t > times[-1]), 'Bad news heartbeat')
        times.append(t)
    return times, alerts, [a[0] for a in alerts]


def blackout(idx, t):
    beats, alerts, times = idx
    i = bisect_right(beats, t)-1
    if i < 0 or t-beats[i] > 300000:
        return 'NEWS_STALE'
    j = bisect_right(times, t)-1
    if j >= 0 and t-times[j] < 1800000:
        return 'EVENT_RISK'
    return None


def check_book(b, previous, contract):
    require(b['instrument'] == contract['id'], 'Wrong contract')
    seq = number(b['sequence'], True)
    t = number(b['received_ms'], True)
    require(0 <= t-number(b['exchange_ms'], True) <= 1000, 'Delayed book')
    if previous:
        require(seq == previous['sequence']+1 and t > previous['received_ms']
                and b['exchange_ms'] >= previous['exchange_ms'], 'Book sequence gap')
    for key, sign in [('asks',1), ('bids',-1)]:
        levels = b[key]
        require(1 <= len(levels) <= 100, 'Bad depth')
        for i,(p,q) in enumerate(levels):
            number(p, True)
            number(q, True)
            require(not i or sign*(p-levels[i-1][0]) > 0, 'Unsorted depth')
    require(b['asks'][0][0] > b['bids'][0][0], 'Crossed book')
    return t


def sweep(levels, lots, limit, side):
    """IOC marketable limit against visible depth. Prices in ticks."""
    total = filled = 0
    for p,q in levels:
        if (p-limit)*side > 0 or filled == lots:
            break
        n = min(q,lots-filled)
        total += n*p
        filled += n
    return filled, total


def replay_depth(data):
    validate(data)
    c = data['contract']
    kind = c['kind']
    require(kind in ('spot','call','put','future') and c['id'].strip()
            and c['underlying'] == data['symbol'], 'Bad contract')
    number(c['tick'])
    number(c['multiplier'])
    number(c['max_lots'], True)
    if kind != 'spot':
        require(number(c['exit_ms'],True) < number(c['expiry_ms'],True), 'Bad exit cutoff')
    if kind in ('call','put'):
        number(c['strike'])
    require(1 <= len(data['books']) <= 100000, 'Bad snapshot count')
    if data.get("rbi_only") is True:
        import sqlite3
        from contextlib import closing
        from lab import INBOX
        from rbi import attach
        data = dict(data, news=list(data["news"]))
        with closing(sqlite3.connect((INBOX/"rbi.sqlite").as_uri()+"?mode=ro", uri=True)) as db:
            attach(data, db)
    news = news_index(data)
    bars = data['bars']
    closes = [(b['time']+900)*1000 for b in bars]
    cache = {}
    prev = None
    events = []
    for b in data['books']:
        t = check_book(b,prev,c)
        prev = b
        if kind != 'spot':
            require(t < c['expiry_ms'], 'Expired contract in replay')
        if kind == 'future':
            number(b['margin_per_lot'])
        k = bisect_right(closes,t)-1
        if k not in cache:
            signals = votes(bars[max(0,k-249):k+1]) if k >= 19 else {}
            if kind == 'put':
                signals = {s:(f,-side) for s,(f,side) in signals.items()}
            cache[k] = consensus(signals)
        events.append((b,k,cache[k],blackout(news,t)))
    return dict(mode='DEPTH_REPLAY_ONLY', contract=c['id'], currency=data['currency'],
                source=data['source'], snapshots=len(events),
                base=execute(data,events,1,100), stress=execute(data,events,2,500))


def execute(data, events, stress, latency):
    c = data['contract']
    tick_value = c['tick']*c['multiplier']
    cost = data['cost_bps']*stress/10000
    initial = peak = data['capital']
    pnl = basis = lots = dd = 0
    halted = exiting = False
    last_attempt = -1
    pending = None
    fills, blocks = [], {}
    def block(reason):
        blocks[reason] = blocks.get(reason,0)+1

    for b,k,(buy,sell),risk in events:
        t = b['received_ms']
        bid, ask = b['bids'][0][0], b['asks'][0][0]
        marked = initial+pnl+lots*(bid*tick_value*(1-cost)-basis)
        peak = max(peak,marked)
        dd = max(dd,1-marked/peak)
        halted |= dd >= .02
        cutoff = c['kind'] != 'spot' and t >= c['exit_ms']
        margin = b.get('margin_per_lot',0) if c['kind']=='future' else 0
        if lots and (sell or halted or cutoff or lots*margin > marked):
            exiting = True
        stale = k < 0 or t-(data['bars'][k]['time']+900)*1000 >= 900000
        reason = (risk or ('HALTED' if halted else 'CUTOFF' if cutoff else
                  'STALE_SIGNAL' if stale else 'SPREAD' if (ask-bid)/bid > .005 else None))
        if pending:
            side, sent, limit, qty, signal_bar = pending
            if side == 1 and (reason or not buy or signal_bar != k):
                block(reason or 'WITHDRAWN')
                pending = None
            elif t-sent > 2000:
                block('TIMEOUT')
                pending = None
            elif t-sent >= latency and b['exchange_ms'] >= sent+latency:
                if side == 1 and margin:
                    qty = min(qty, int(.1*marked/margin))
                n, total = sweep(b['asks'] if side==1 else b['bids'],qty,limit,side)
                if n:
                    px = total*tick_value/n
                    if side == 1:
                        basis = px
                        pnl -= n*px*cost
                    else:
                        pnl += n*(px*(1-cost)-basis)
                    lots += n*side
                    fills.append(dict(ms=t, side=side, lots=n, requested=qty,
                                      price=total*c['tick']/n, delay_ms=t-sent))
                    if lots == 0:
                        exiting = False
                else:
                    block('UNFILLED')
                pending = None
        marked = initial+pnl+lots*(bid*tick_value*(1-cost)-basis)
        peak = max(peak,marked)
        dd = max(dd,1-marked/peak)
        halted |= dd >= .02
        if not pending and exiting and lots:
            pending = (-1,t,max(1,bid-2),lots,k)
        elif not pending and not lots and buy and k > last_attempt and not halted:
            if reason:
                block(reason)
                continue
            limit = ask+2
            qty = min(c['max_lots'],int(.1*marked/max(limit*tick_value*(1+cost),margin)))
            last_attempt = k
            if qty:
                pending = (1,t,limit,qty,k)
            else:
                block('INSUFFICIENT_BUDGET')
    return dict(fills=fills, blocks=blocks, open_lots=lots, pending=bool(pending),
                halted=halted, max_drawdown_pct=dd*100, marked_net=marked-initial,
                exit_unresolved=bool(lots and (exiting or halted)),
                complete=not lots and not pending, latency_ms=latency)
