"""Refresh the checked-in catalog from the publisher. Run from the repository root."""
import sys, re, json, html, email.utils, urllib.request, xml.etree.ElementTree as ET
from pathlib import Path

feed = 'https://feeds.transistor.fm/optometrists-building-empires'
dest = Path('src/data/podcast/catalog.json')
raw = Path(sys.argv[1]).read_bytes() if len(sys.argv)>1 else urllib.request.urlopen(feed, timeout=25).read(4000000)
rows = []
for item in ET.fromstring(raw).findall('channel/item'):
    def get(name):
        return item.findtext('{*}'+name, '').strip()
    n = 0 if get('episodeType') == 'trailer' else int(get('episode'))
    link = get('link')
    audio = item.find('enclosure').get('url')
    if not re.fullmatch(r'https://share\.transistor\.fm/s/[a-f0-9]+',link) or not re.fullmatch(r'https://op3\.dev/e/media\.transistor\.fm/[a-f0-9]+/[a-f0-9]+\.mp3',audio):
        raise ValueError(f'Check publisher URLs on episode {n}')
    title = re.split(r'\s*[-–|]\s*Optometrists Building Empires\s*[-–|]',get('title'),flags=re.I)[0].strip()
    paragraphs = re.findall(r'<p[^>]*>(.*?)</p>',get('description'),re.S)
    desc = re.sub(r'<[^>]*>', ' ', get('description'))
    desc = next((re.sub(r'<[^>]*>', ' ', p) for p in paragraphs if len(re.sub(r'<[^>]*>', '',p)) > 105),desc)
    desc = ' '.join(html.unescape(desc).split())
    desc = re.sub(r'^E\d+ .+?The short version ','',desc)
    if len(desc)>395:
        end = list(re.finditer(r'[.?!](?= )',desc[:395]))
        desc = desc[:end[-1].end()] if end and end[-1].end()>100 else desc[:376].rsplit(' ',1)[0]+'…'
    transcript = any(t.get('url')==link+'/transcript.txt' for t in item.findall('{*}transcript'))
    rows.append(dict(n=n,title=title,date=str(email.utils.parsedate_to_datetime(get('pubDate')).date()),
                     seconds=int(get('duration')),desc=desc,audio=audio,url=link,transcript=transcript))
if len(set(r['n'] for r in rows)) != len(rows) or not rows:
    raise ValueError('Missing or duplicate episode numbers')
if dest.exists() and not {r['n'] for r in json.loads(dest.read_text())}.issubset(r['n'] for r in rows):
    raise ValueError('Publisher feed dropped existing episodes. Review before changing URLs.')
dest.write_text('[\n'+',\n'.join(json.dumps(r,ensure_ascii=False,separators=(',',':')) for r in rows)+'\n]\n')
print(f'{len(rows)} records and {sum(r["transcript"] for r in rows)} publisher transcripts')
