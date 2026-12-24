"""Evidence for specific public projects. Offline read path. No network access."""
import re
from html import unescape
from urllib.parse import parse_qs, urlsplit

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
    if isinstance(url,str) and re.fullmatch(r'https://medium[.]com/@[a-zA-Z0-9_-]+/[a-zA-Z0-9_-]+-[a-f0-9]{12}',url):
        return 'Medium'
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
    for r in sorted(reviews,key=lambda e:(e['relation']!='external',e['relation']=='documentation',-e['priority'],e['url'])):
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


# Only destinations of publications in known formats. Never follow redirects,
# interpolate a network host or send the contents of a document to a provider.

_VIDEO = re.compile(r'[A-Za-z0-9_-]{11}')
_HOSTS = {'youtube.com','m.youtube.com','www.youtube.com','www.youtube-nocookie.com','youtu.be'}
_DIGEST = re.compile('[0-9a-f]{40}')
_BAD_SECTION = re.compile(r'(?i)\b(?:sponsors?|sponsored|supporters?|advertisement|advertising|donat\w*|'
    r'affiliates?|alternatives?|credits|acknowledg\w+|inspired|unrelated|dependencies|other tools|related projects|'
    r'partners?|prerequisites?|badge|реклам\w*|спонсор\w*|альтернатив\w*|другие проекты)\b')
_USAGE = re.compile(r'(?i)\b(?:demos?|showcases?|walkthroughs?|tutorials?|in action|examples?|quick[ -]?start|'
    r'getting started|video guide|introduction|video overview|the long version|full write.up|blog post|на хабре|watch (?:the |our |full |a )?(?:launch|video|on youtube)|'
    r'how (?:to|it works)|reviews?|case studies|articles?|community videos?|обзор\w*|видео\w*|стать[яиею]|'
    r'демонстрац\w*|руководств\w*|пример\w*|как (?:работает|использовать))\b|演示|示例|紹介|介紹影片|教程|使用例')
_DIRECT = re.compile(r'''(?:\]\(\s*<?|\bhref\s*=\s*["']|\bsrc\s*=\s*["']|^\s*(?:[-*>]\s*)?<?|\s+<?)(https://[^\s<>"'()]{4,560})''',re.I)
_DEF = re.compile(r'^\s{0,3}\[([^\]]{1,90})\]:\s*<?(https://[^\s<>]{4,560})>?')
_REF = re.compile(r'\]\[([^\]]{1,90})\]')
_TITLE = re.compile(r'^ {0,3}(#{1,6})\s+(.{1,200})')
_DOCS = ('README.md','readme.md','README.MD','README.rst','README','docs/README.md','.github/README.md')


def destination(raw):
    if not isinstance(raw,str) or len(raw)>560 or re.search(r'[\s<>\\\x00-\x1f]',raw):
        return None
    try:
        u=urlsplit(unescape(raw))
        query=parse_qs(u.query,keep_blank_values=True,max_num_fields=24)
    except ValueError:
        return None
    h=u.netloc.lower()
    if u.scheme!='https' or not re.fullmatch('[a-z0-9.-]+',h) or '..' in u.path or '%' in u.path:
        return None
    path=u.path.rstrip('/')
    if h in _HOSTS:
        identifier=None
        if h=='youtu.be':
            identifier=path[1:]
        elif path=='/watch' and h!='www.youtube-nocookie.com':
            ids=query.get('v',[])
            if len(ids)==1:
                identifier=ids[0]
        elif match:=re.fullmatch(r'/(?:shorts|embed|live)/([a-zA-Z0-9_-]{11})',path):
            identifier=match[1]
        if identifier and _VIDEO.fullmatch(identifier):
            return 'https://www.youtube.com/watch?v='+identifier
        return None
    if h=='habr.com':
        path=re.sub(r'^/(ru|en)/(?:post|amp/publications)/',r'/\1/articles/',path)+'/'
    if h=='news.ycombinator.com' and path=='/item' and len(query.get('id',[]))==1:
        path+='?id='+query['id'][0]
    if h=='medium.com' and re.fullmatch(r'/@[a-zA-Z0-9_-]+/[\w-]+-[a-f0-9]{12}',path):
        return 'https://'+h+path
    if h=='dev.to' and path.split('/')[1:2] in (['search'],['tags'],['t'],['users'],['settings'],['api']):
        return None
    link='https://'+h+path
    return link if site(link) else None


def _lines(text):
    fence=None
    comment=False
    for line in text.splitlines():
        if comment:
            if '-->' not in line:
                continue
            line=line.partition('-->')[2]
            comment=False
        if '<!--' in line:
            comment='-->' not in line.partition('<!--')[2]
            line=line.partition('<!--')[0]
        marker=re.match(r'^ {0,3}(`{3,}|~{3,})',line)
        if marker:
            if not fence:
                fence=marker[1]
            elif marker[1].startswith(fence):
                fence=None
            continue
        if fence or len(line)>4096:
            continue
        yield re.sub(r'`[^`]*`','',line)


def documented(repo,node,revision):
    """Extract contextual links without retaining source text or claiming independence."""
    name=repo.lower().split('/')[-1]
    if (not _DIGEST.fullmatch(revision) or
            re.search(r'(^awesome(?:[-_.]|$)|(?:[-_.]|^)(?:registry|curated|newsletter|link-list|swift-news)$|cracked|keygen)',name)):
        return []
    brand=re.sub('[^a-z0-9]','',name)
    found={}
    for i,path in enumerate(_DOCS):
        doc=node.get('d'+str(i)) or {}
        raw=doc.get('text')
        if not isinstance(raw,str) or not _DIGEST.fullmatch(str(doc.get('oid') or '')):
            continue
        lines=list(_lines(raw[:160000]))
        definitions={}
        for line in lines:
            m=_DEF.match(line)
            if m:
                key=m[1].casefold()
                definitions[key]=None if key in definitions else m[2]
        headers={}
        other_project=False
        for line in lines:
            heading=_TITLE.match(line)
            if heading:
                level=len(heading[1])
                if level==1:
                    # Forks sometimes append an upstream README after their own.
                    other_project=1 in headers and brand not in re.sub('[^a-z0-9]','',heading[2].lower())
                headers={k:v for k,v in headers.items() if k<level}
                headers[level]=heading[2]
            if other_project or _DEF.match(line) or ('https://' not in line and '][' not in line):
                continue
            if _BAD_SECTION.search(' '.join(headers.values())+' '+line):
                continue
            context=' '.join(list(headers.values())[-1:])+' '+line
            clean=re.sub(r'https?://[^\s<>"\x27()]+','',context)
            urls=[m[1].rstrip('.,;') for m in _DIRECT.finditer(line)]
            urls.extend(definitions.get(m[1].casefold()) for m in _REF.finditer(line))
            for raw_url in urls:
                url=destination(raw_url)
                if not url or url in found:
                    continue
                label=re.sub(r'https?://[^\s<>"\x27()]+','',line)
                explicit=len(brand)>=5 and brand in re.sub('[^a-z0-9]','',label.lower())
                named_video=site(url)=='YouTube' and re.search(r'(?i)\[(?:video|видео)\]',label)
                if not (_USAGE.search(clean) or explicit or named_video):
                    continue
                found[url]=dict(url=url,source=site(url),document=path,blob=doc['oid'],revision=revision)
                if len(found)>=16:
                    return list(found.values())
    return list(found.values())


def retained(*groups):
    valid_links={}
    for group in groups:
        for r in group:
            if not isinstance(r,dict):
                continue
            url=r.get('url')
            if (not url or destination(url)!=url or not site(url) or r.get('source')!=site(url)
                    or r.get('document') not in _DOCS or not _DIGEST.fullmatch(str(r.get('blob')))
                    or not _DIGEST.fullmatch(str(r.get('revision')))):
                continue
            valid_links.setdefault(url,{k:r[k] for k in ('url','source','document','blob','revision')})
    return list(valid_links.values())[:16]


def unique_links(rows):
    """A repeated demo in documentation of unrelated projects is ambiguous."""
    owners={}
    for r in rows:
        card=r.get('card') or {}
        for item in retained((card.get('automatic') or {}).get('linked') or []):
            owners.setdefault(item['url'],set()).add(str(r['id']))
        for item in (card.get('reviews') or [])+(card.get('direct') or []):
            url=destination(item.get('url'))
            if url:
                owners.setdefault(url,set()).add(str(r['id']))
        url=destination(r.get('watchVideo'))
        if url:
            owners.setdefault(url,set()).add(str(r['id']))
    for r in rows:
        card=r.get('card')
        if not card:
            continue
        card.pop('documented',None)
        if not card.get('automatic'):
            continue
        posts=card['documented']=[]
        for n,item in enumerate(retained(card['automatic'].get('linked') or [])):
            if len(owners[item['url']])!=1:
                continue
            source=item['source']
            video=source=='YouTube'
            posts.append(dict(repo=r['repo'],title=('Видео из документации' if video else 'Публикация из документации'),
                              url=item['url'],relation='documentation',proof='documentation',
                              priority=(35 if source=='Хабр' else 17)-n))
