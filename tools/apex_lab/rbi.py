"""Capture RBI press release receipt times in a private local SQLite file."""
import sqlite3
import time
from email.utils import parsedate_to_datetime
from urllib.parse import urlsplit
from urllib.request import urlopen
from xml.etree import ElementTree
from lab import INBOX

URL = 'https://rbi.org.in/pressreleases_rss.xml'


def capture(db, raw, now):
    if len(raw)>1000000 or b'<!DOCTYPE' in raw.upper() or b'<!ENTITY' in raw.upper():
        raise ValueError('Invalid feed')
    records = []
    for item in ElementTree.fromstring(raw).findall('./channel/item'):
        link = item.findtext('link','').strip()
        if urlsplit(link).hostname not in ('rbi.org.in','www.rbi.org.in'):
            continue
        title = item.findtext('title','').strip()
        pub = parsedate_to_datetime(item.findtext('pubDate',''))
        if not title or not pub.tzinfo or pub.timestamp()*1000 > now:
            continue
        records.append((link,title,int(pub.timestamp()*1000),now))
    if not records:
        raise ValueError('No usable releases')
    with db:
        db.execute('CREATE TABLE IF NOT EXISTS releases(url,title,published,received,PRIMARY KEY(url,title,published))')
        db.execute('CREATE TABLE IF NOT EXISTS polls(ms INTEGER PRIMARY KEY)')
        db.executemany('INSERT OR IGNORE INTO releases VALUES(?,?,?,?)',records)
        db.execute('INSERT OR IGNORE INTO polls VALUES(?)',(now,))


def attach(data, db):
    start = data['books'][0]['received_ms']-1800000
    end = data['books'][-1]['received_ms']
    data['news_heartbeats_ms'] = [r[0] for r in db.execute(
        'SELECT ms FROM polls WHERE ms BETWEEN ? AND ? ORDER BY ms',(start,end))]
    for url,title,pub,seen in db.execute(
            'SELECT * FROM releases WHERE received BETWEEN ? AND ?',(start,end)):
        data['news'].append(dict(symbol='*',source=url,headline=title,
                                 impact='unknown',published_ms=pub,received_ms=seen))


if __name__=='__main__':
    INBOX.mkdir(parents=True,exist_ok=True)
    db=sqlite3.connect(INBOX/'rbi.sqlite')
    while True:
        try:
            with urlopen(URL, timeout=12) as response:
                raw=response.read(1000001)
            capture(db,raw,int(time.time()*1000))
            print('RBI poll recorded',flush=True)
        except Exception as exc:
            print('RBI unavailable',type(exc).__name__,flush=True)
        time.sleep(180)
