"""Evidence for specific public projects. Offline read path. No network access."""
import re
from urllib.parse import urlsplit

SITES = {
    'www.youtube.com': ('YouTube',r'/watch\?v=[a-zA-Z0-9_-]{11}'),
    'habr.com': ('Хабр',r'/(?:ru|en)/(?:companies/[\w-]+/)?(?:articles|posts|news)/\d+/'),
    'dev.to': ('DEV',r'/(?!search/|tags/|t/)[\w-]+/[\w-]+/?'),
    'qiita.com': ('Qiita',r'/[\w-]+/items/[a-zA-Z0-9]+/?'),
    'zenn.dev': ('Zenn',r'/[\w-]+/(?:articles|scraps)/[\w-]+/?(?:\?locale=en)?'),
    'news.ycombinator.com': ('Hacker News',r'/item\?id=\d+'),
    'www.reddit.com': ('Reddit',r'/r/\w+/comments/[a-z0-9]+/[\w-]+/'),
    'vc.ru': ('vc.ru',r'/[\w-]+/[0-9]+-[\w-]+'),
}
FIELDS = {'repo','title','url','proof','relation','priority'}

def site(url):
    if not isinstance(url,str) or not re.fullmatch(r'https://[a-z0-9.]+/[a-zA-Z0-9_?=/.-]{1,420}',url):
        return None
    parts=urlsplit(url)
    host=parts.netloc
    if re.fullmatch('[a-z0-9-]+[.]medium[.]com',host) and re.fullmatch(r'/[\w-]+-[a-f0-9]{12}',parts.path):
        return 'Medium'
    source,pattern=SITES.get(host,(None,''))
    if source and re.fullmatch(pattern,url[len('https://'+host):]):
        return source
    return None

def valid(row,repo):
    if not isinstance(row,dict) or row.keys()!=FIELDS or row['repo']!=repo:
        return False
    source=site(row['url'])
    title=row['title']
    return bool(source and isinstance(repo,str) and re.fullmatch(r'[\w-]+/[\w.-]+',repo)
                and isinstance(title,str) and re.fullmatch(r'[^<>\x00-\x1f]{5,128}',title) and title==title.strip()
                and row['relation'] in ('external','creator','discussion','tutorial')
                and type(row['priority']) is int and 0<row['priority']<=100
                and row['proof']==('video_identity' if source=='YouTube' else 'repository'))

def attach(db,catalog,day):
    profile=catalog.get('summary',{}).get('profile')
    if not profile or not catalog.get('design'):
        return
    records=db.execute("""SELECT DISTINCT ON (external_id) external_id,slug,entries
        FROM radar_github_reviews WHERE profile=%s AND day<=%s
        ORDER BY external_id,day DESC""",(profile,day))
    lookup={str(rid):(slug,entries) for rid,slug,entries in records}
    for row in catalog['rows']:
        card=row['card']
        card.pop('reviews',None)
        slug,entries=lookup.get(row['id'],(None,None))
        if slug==row['repo'] and isinstance(entries,list):
            card['reviews']=[r for r in entries if valid(r,slug)]

def combine(old,reviews,watch):
    """Keep a working first-party example. Only one video slot, up to three links in total."""
    if (any(site(x['url'])=='Хабр' for x in old) and
            any(x.get('format')=='Пример' for x in old) and
            (site(watch)=='YouTube' or any(site(x['url'])=='YouTube' for x in old))):
        return old
    seen={x['url'] for x in old}
    video=next((x for x in old if site(x['url'])=='YouTube'),None)
    reserved=bool(watch and not video and site(watch)=='YouTube')
    fresh=[]
    for r in sorted(reviews,key=lambda e:(e['relation']!='external',-e['priority'],e['url'])):
        src=site(r['url'])
        if not src or r['url'] in seen or (src=='YouTube' and (video or reserved)):
            continue
        seen.add(r['url'])
        post=dict(kind='project',format='Видео' if src=='YouTube' else 'Текст',
                  title=r['title'],source=src,url=r['url'])
        if src=='YouTube':
            video=post
        else:
            fresh.append(post)
    if not fresh and (not video or video in old):
        return old
    result=[video] if video else []
    rest=[p for p in old if p is not video]
    # A dedicated video stored separately occupies the first slot in Funban.
    size=2 if reserved else 3
    if fresh:
        result.append(fresh.pop(0))
    if rest:
        example=next((x for x in rest if x.get('format')=='Пример'),rest[0])
        result.append(example)
        rest.remove(example)
    return (result+fresh+rest)[:size]
