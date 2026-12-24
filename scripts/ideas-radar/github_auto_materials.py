"""Event-driven project materials. Receives an authenticated GraphQL callable.
No request is ever made to a URL from a repository or its documentation.
"""
from __future__ import annotations

import re
import time
import github_reviews
from urllib.parse import urlsplit

BOARDS = ('d1', 'd7', 'd30', 'spikes', 'early')
BATCH = 12
MAX_CALLS = 240
MAX_POINTS = 500
RESERVE = 100
SLUG = re.compile(r'[A-Za-z0-9-]+/[A-Za-z0-9._-]+')
SHA = re.compile(r'[a-f0-9]{40}')
DOCS = ('README.md', 'readme.md', 'README.MD', 'README.rst', 'README',
        'docs/README.md', '.github/README.md')
TREES = ('', 'docs', 'examples', 'screenshots', 'docs/images', 'assets')
SAFE_FILE = re.compile(r'[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,99}')


def query(projects):
    if not 0 < len(projects) <= BATCH:
        raise ValueError('batch size')
    parts = ['rateLimit {cost remaining resetAt}']
    trees = ' '.join(f't{j}:object(expression:"HEAD:{path}")' +
                     '{... on Tree{entries{name type}}}' for j, path in enumerate(TREES))
    docs = ' '.join(f'd{j}:object(expression:"HEAD:{path}")' +
                    '{... on Blob{oid text isTruncated}}' for j, path in enumerate(DOCS))
    for i, item in enumerate(projects):
        if item['repo'].split('/')[-1] in ('.','..') or not SLUG.fullmatch(item['repo']) or not str(item['id']).isdecimal():
            raise ValueError('identity')
        owner, name = item['repo'].split('/')
        parts.append(f'r{i}:repository(owner:"{owner}",name:"{name}")' +
                     '{nameWithOwner fullDatabaseId isPrivate description homepageUrl '
                     'defaultBranchRef{target{oid}} ' + trees + ' ' + docs + '}')
    return 'query RadarMaterials {' + ' '.join(parts) + '}'


def headings(markdown):
    """Index only unambiguous simple Markdown headings with substantive content."""
    fence = None
    entries = []
    for line in markdown.splitlines():
        marker = re.match(r'^ {0,3}(`{3,}|~{3,})', line)
        if marker:
            if fence is None:
                fence = marker[1]
            elif marker[1].startswith(fence):
                fence = None
            continue
        heading = not fence and re.match(r'^#{1,6}\s+(.+?)\s*$', line)
        if heading:
            entries.append([heading[1], 0])
        elif entries and not line.lstrip().startswith(('<!--', '[!', '![', '<img')):
            entries[-1][1] += len(line.strip())
    seen = set()
    for title, size in entries:
        if not re.fullmatch(r'[\w]+(?:[ -][\w]+){0,8}', title) or len(title) > 80:
            continue
        key = title.lower().replace(' ', '-')
        if key not in seen and size >= 55 and re.search(
            r'(?i)\b(?:guide|example[s]?|usage|quick ?start|getting started|demo|playground|'
            r'showcase|screenshots|walkthrough|how (?:to|it)|before and after|tutorial|'
            r'use cases?|workflow|features|capabilities|commands|configuration|api|installation|'
            r'примеры?|использование|возможности|быстрый старт)\b|示例|用法|使用方法|快速开始', title):
            yield key
        seen.add(key)


def walkthrough(text):
    """A specific labelled section with an example, code sample or steps."""
    for section in re.split(r'(?m)^#{1,5} +', text)[1:]:
        title, _, body = section.partition('\n')
        if len(title)>95 or len(body.strip())<80 or re.search('contribut|telemetry|usage data|sponsor',title,re.I):
            continue
        if not re.search(r'(?i)\b(?:examples?|usage|demo|getting started|tutorial|quick ?start|how to use|'
                         r'screenshots?|walkthrough|workflow|installation|setup|guide|use cases?|'
                         r'примеры?|использование|установка)\b|用法|快速开始|使用方法|示例',title):
            continue
        if re.search(r'(?m)^ *1[.)] .+\n(?:.*\n){0,4} *2[.)] |^```[^\n]*\n[^\n]{6,}|!\[[^\]]*\]\(',body[:3000]):
            return 'setup' if re.search(r'(?i)install|setup|установка',title) else 'walkthrough'
    return None


def extract(project, node):
    """Keep compact evidence, not complete README documents or remote instructions."""
    if node is None:
        return {'state': 'unavailable'}
    if (node.get('isPrivate') is not False or str(node.get('fullDatabaseId')) != str(project['id'])
            or node.get('nameWithOwner', '').casefold() != project['repo'].casefold()):
        return {'state': 'identity_mismatch'}
    rev = ((node.get('defaultBranchRef') or {}).get('target') or {}).get('oid', '')
    if not SHA.fullmatch(rev):
        return {'state': 'missing_revision'}
    directories = {}
    for i, path in enumerate(TREES):
        entries = (node.get(f't{i}') or {}).get('entries') or []
        files = {entry['name']: entry['type'] for entry in entries
                 if SAFE_FILE.fullmatch(entry.get('name', '')) and entry.get('type') in ('blob', 'tree')
                 and not re.search(r'(?i)secret|token|credential|password|privat[e]|\.pem$', entry['name'])}
        if files:
            directories[path] = dict(list(files.items())[:180])
    result = dict(state='read', repo=project['repo'], revision=rev, directories=directories,
                  linked=github_reviews.documented(project['repo'],node,rev))
    for i, name in enumerate(DOCS):
        doc = node.get(f'd{i}') or {}
        if not doc.get('text') or not SHA.fullmatch(doc.get('oid', '')):
            continue
        raw = doc['text'][:160000]
        result.update(doc=name, blob=doc['oid'], sections=list(headings(raw))[:30],
                      truncated=bool(doc.get('isTruncated')) or len(raw) < len(doc['text']))
        if not result['sections']:
            # A rendered emoji heading has no dependable fragment. Require an
            # actual example or documented steps before pointing at the file.
            result['walkthrough'] = walkthrough(raw)
        home = node.get('homepageUrl') or ''
        if home and len(home) < 280 and home in raw and re.search(
                r'(?i)\[(?:live (?:studio|demo|preview)|demo|playground|showcase|try it(?: live)?)\]\('
                + re.escape(home) + r'/?\)', raw):
            try:
                u = urlsplit(home)
                if (u.scheme == 'https' and re.fullmatch(r'[a-z0-9.-]+\.[a-z]{2,}', u.netloc)
                        and re.fullmatch(r'/[\w/-]*', u.path or '/') and not u.query and not u.fragment
                        and '..' not in home):
                    result['demo'] = home
            except ValueError:
                pass
        break
    return result


def select(new, previous, current):
    """A project enters once per day, retaining the reasons across boards."""
    result = {str(i): ['new'] for i in new}
    for name in BOARDS:
        ids = list(map(str, current.get(name, [])))
        if len(ids) > 10 or len(set(ids)) != len(ids) or not all(i.isdecimal() for i in ids):
            raise ValueError('invalid ranking')
        old = set(map(str, previous.get(name, [])))
        for key in ids:
            if key not in old:
                result.setdefault(key, []).append(name)
    return result


def canonical(value):
    if not isinstance(value, str) or len(value) > 550 or re.search(r'[\s<>\\\x00-\x1f]', value):
        return None
    try:
        u = urlsplit(value)
        host = u.netloc.lower()
        if (u.scheme != 'https' or not re.fullmatch(r'[a-z0-9.-]+\.[a-z]{2,}', host)
                or host.endswith(('.local', '.internal', '.invalid', '.test', '.localhost', '.example'))
                or '..' in host or re.search(r'(?i)(?:^|/)(?:\.\.?|users|private/tmp|[a-z]:)/|%|//',u.path)
                or u.query and not (host in ('youtube.com', 'www.youtube.com') and u.path=='/watch'
                                    and re.fullmatch(r'v=[\w-]{11}',u.query))):
            return None
        return u._replace(netloc=host,path=u.path or '/').geturl()
    except ValueError:
        return None


def combine(*groups):
    """Merge in order. An empty refresh cannot remove a valid previous destination."""
    result = {}
    for group in groups:
        for post in group:
            if post.get('kind') != 'project':
                continue
            link = canonical(post.get('url'))
            if link and post.get('title') and post.get('source') and post.get('format') in ('Текст','Пример','Видео'):
                result.setdefault(link, dict(post, url=link))
            if len(result) == 3:
                return list(result.values())
    return list(result.values())


SECTIONS = (
    (r'before-and-after', 'Сравнить результат до и после', 'Пример'),
    (r'(?:examples?|demos?|showcase|playground|screenshots|примеры?|示例)(?:-of-.*)?', 'Примеры из документации', 'Пример'),
    (r'(?:quick-?start|getting-started|быстрый-старт|快速开始)', 'Как начать работу', 'Текст'),
    (r'(?:usage|basic-usage|how-to-use(?:-it)?|использование|用法|使用方法)', 'Как пользоваться инструментом', 'Текст'),
    (r'(?:how-it-works|workflow|example-workflows?|use-cases?|how-to-use-in-[\w-]+)', 'Как устроена работа с инструментом', 'Текст'),
    (r'(?:[\w]+-){0,3}(?:examples?|workflow|walkthrough|tutorial|use-cases?|demo)(?:-(?:usage|video|gallery|projects|prompts|and-examples))?', 'Примеры применения', 'Пример'),
    (r'(?:[\w]+-){0,3}(?:usage|quick-?start|guide|getting-started)(?:-with-[\w-]+)?', 'Как начать работу', 'Текст'),
    (r'(?:cli-)?(?:commands|api|api-reference|configuration)', 'Настройка и команды', 'Текст'),
    (r'(?:tutorial|guide|walkthrough)', 'Руководство по работе', 'Текст'),
    (r'(?:features|key-features|возможности|capabilities|core-capabilities)', 'Что умеет инструмент', 'Текст'),
    (r'installation', 'Как установить инструмент', 'Текст'),
)


def materials(project, evidence):
    """Every local path comes from a tree entry or a heading in the same Git revision."""
    slug = project['repo']
    rev = evidence.get('revision', '')
    if (not SLUG.fullmatch(slug) or re.search('cracked|keygen', slug, re.I)
            or evidence.get('state') != 'read' or evidence.get('repo','').lower() != slug.lower()
            or not SHA.fullmatch(rev)):
        return []
    base = 'https://github.com/' + slug + '/'
    folders = evidence.get('directories', {})
    options = []
    def add(weight, url, title, kind='Текст', site='GitHub'):
        options.append((weight,dict(url=url,title=title,kind='project',format=kind,source=site)))
    demo = canonical(evidence.get('demo'))
    if demo:
        u = urlsplit(demo)
        owner, name = slug.lower().split('/')
        pages = u.hostname == owner+'.github.io' and (
            name == u.hostname or u.path.strip('/').split('/')[0].lower() == name)
        if pages:
            add(110,demo,'Открыть интерактивный пример','Пример','GitHub Pages')
    for folder, files in folders.items():
        if folder not in TREES:
            continue
        for name, typ in sorted(files.items()):
            if not SAFE_FILE.fullmatch(name):
                continue
            path = (folder+'/' if folder else '') + name
            if typ == 'tree' and re.fullmatch('examples?|demos?|samples?|showcase|gallery|playground',name,re.I):
                add(94,base+'tree/'+rev+'/'+path,'Примеры от разработчиков','Пример')
            if typ == 'tree' and not folder and name.lower() in ('skills','templates','prompts','workflows','screenshots'):
                title = {'skills':'Навыки для агента','templates':'Готовые шаблоны','prompts':'Примеры запросов',
                         'workflows':'Рабочие сценарии','screenshots':'Снимки интерфейса'}[name.lower()]
                add(85,base+'tree/'+rev+'/'+path,title,'Пример')
            if typ != 'blob':
                continue
            url = base+'blob/'+rev+'/'+path
            if re.fullmatch(r'(?:user[-_]?guide|guide|usage|tutorial|quick[-_]?start|getting[-_]?started)\.mdx?',name,re.I):
                add(100,url,'Руководство разработчиков')
            elif re.fullmatch(r'(?:demos?|samples?|examples?|showcase|use[-_]?cases?)\.mdx?',name,re.I):
                add(99,url,'Как применить инструмент','Пример')
            elif re.fullmatch(r'(?:demo|preview|walkthrough|usage|tutorial|showcase|animation)[\w.-]*\.(?:gif|mp4|webm|mov)',name,re.I):
                add(104,url,'Демонстрация работы','Видео')
            elif re.fullmatch(r'(?:screenshot|demo|preview|example|showcase|result|before-after|interface)[\w.-]*\.(?:png|webp|jpe?g)',name,re.I):
                add(80,url,'Пример результата','Пример')
            elif folder=='docs' and re.fullmatch(r'[\w.-]*(?:[-_.]|^)(?:guide|usage|features|workflow|tutorial|examples|quickstart|use-cases)\.mdx?',name,re.I):
                add(78,url,'Инструкция из документации проекта')
            elif folder in ('screenshots','docs/images') and name.lower().endswith(('.png','.webp','.jpg','.jpeg')) and not re.search(r'logo|badge|avatar|cover|sponsor|banner|icon|header|qr[-_]?code',name,re.I):
                if folder=='screenshots' or re.search(r'preview|sample|screenshot|interface|editor|workflow|output|dashboard|tutorial',name,re.I):
                    add(81,url,'Снимок из документации','Пример')
            elif name.lower()=='skill.md' and not folder:
                add(67,url,'Как агент применяет навык')
    doc = evidence.get('doc')
    if doc in DOCS and doc.lower().endswith('.md'):
        for idx,(pattern,title,kind) in enumerate(SECTIONS):
            key = next((s for s in evidence.get('sections',[]) if re.fullmatch(pattern,s)
                        and re.fullmatch(r'[\w-]+',s)),None)
            if key:
                add(101 if idx==0 else 89-idx,base+'blob/'+rev+'/'+doc+'#'+key,title,kind)
                break
    if doc in DOCS and evidence.get('walkthrough') and not any('#' in o[1]['url'] for o in options):
        title = ('Как установить инструмент' if evidence['walkthrough']=='setup'
                 else 'Инструкция с примерами в README')
        add(55,base+'blob/'+rev+'/'+doc,title)
    # Avoid a wall of near-identical screenshots and prefer different formats.
    unique = {}
    for _, candidate in sorted(options,key=lambda pair:-pair[0]):
        unique.setdefault(candidate['title'], candidate)
    first, rest, formats = [], [], set()
    for post in unique.values():
        (rest if post['format'] in formats else first).append(post)
        formats.add(post['format'])
    return combine(first, rest)


def process(projects, fetch, persist, *, enrich=None, pause=time.sleep, prior=None):
    """Persist the claim before each call and checkpoint partial results. No implicit retries."""
    prior = prior or {}
    report = dict(state='claimed', requested=len(projects), requests=0, points=0,
                  uncertain=False, stop=None, records={})
    if len({p['id'] for p in projects}) != len(projects):
        raise ValueError('duplicate project')
    for start in range(0,len(projects),BATCH):
        if report['requests']>=MAX_CALLS or report['points']>=MAX_POINTS:
            report['stop']='budget'
            break
        batch=projects[start:start+BATCH]
        q=query(batch)
        if start:
            pause(1)
        report.update(state='claimed', requests=report['requests']+1, uncertain=True,
                      pending=[p['id'] for p in batch])
        persist(report)
        try:
            response=fetch(q)
            data=response.get('data') or {}
            rate=data.get('rateLimit') or {}
            if not all(type(rate.get(k)) is int and rate[k]>=0 for k in ('cost','remaining')):
                report['stop']='unknown_quota'
                break
            report.update(points=report['points']+rate['cost'],uncertain=False,remaining=rate['remaining'])
            if rate['remaining']<=max(RESERVE,rate['cost']):
                report['stop']='reserve'
            errors=response.get('errors') or []
            if any(e.get('type') in ('FORBIDDEN','ABUSE_DETECTED','RATE_LIMITED') for e in errors):
                report['stop']='denied'
            for i,p in enumerate(batch):
                key=p['id']
                alias='r'+str(i)
                node=data.get(alias)
                try:
                    evidence=extract(p,node)
                    if any(not e.get('path') or e['path'][0]==alias for e in errors):
                        evidence={'state':'graphql_error'}
                    item=dict(repo=p['repo'],reasons=p.get('reasons',[]),state=evidence['state'])
                    if evidence['state']=='read':
                        extra=enrich(p,node,evidence) if enrich else {}
                        old=prior.get(key,{})
                        saved=old.get('materials',[]) if old.get('repo')==p['repo'] else []
                        items=combine(extra.pop('materials',[]),materials(p,evidence),saved)
                        older=old.get('linked',[]) if old.get('repo')==p['repo'] else []
                        linked=github_reviews.retained(evidence['linked'],older)
                        item.update(revision=evidence['revision'],materials=items,linked=linked,**extra)
                        item['state']='ready' if items or linked else 'no_material'
                except (KeyError,ValueError,TypeError,AttributeError,IndexError):
                    item=dict(repo=p['repo'],state='invalid')
                report['records'][key]=item
            report.pop('pending',None)
        except Exception as error:
            report['stop']=type(error).__name__
        if report['stop']:
            break
        report['state']='running'
        persist(report)
    values=list(report['records'].values())
    report['linked_projects']=sum(bool(v.get('linked')) for v in values)
    report['linked_urls']=sum(len(v.get('linked',[])) for v in values)
    report['count']=sum(bool(v.get('materials') or v.get('linked')) for v in values)
    report['state']='partial' if (report['stop'] or len(values)!=len(projects) or
        any(v['state'] not in ('ready','no_material') for v in values)) else 'ok'
    persist(report)
    return report


def _ranking(db, profile, day):
    """Use the two most recent completed snapshots. Never recompute positions here."""
    if db.execute("SELECT to_regclass('radar_github_top_days')").fetchone()[0]:
        source = "SELECT day,snapshot->'rankings' FROM radar_github_top_days WHERE profile=%s AND day<=%s"
    else:
        source = """SELECT day,receipt->'interest_rankings'->'rankings' FROM radar_project_runs
                    WHERE profile=%s AND day<=%s AND channel='github' AND receipt ? 'interest_rankings'"""
    return dict(db.execute(source + ' ORDER BY day DESC LIMIT 2', (profile,day)))


def latest(db, profile, day):
    """Read the last useful version for each ID. Do not resurrect a mismatched identity."""
    rows=db.execute("""
        SELECT DISTINCT ON (entry.key) entry.key,entry.value
        FROM radar_project_runs AS r
        CROSS JOIN LATERAL jsonb_each(
            coalesce(r.receipt->'documentation_import'->'records','{}'::jsonb)
            || coalesce(r.receipt->'auto_materials'->'records','{}'::jsonb)
        ) AS entry
        WHERE r.profile=%s AND r.channel='github' AND r.day<=%s
          AND (r.receipt ? 'auto_materials' OR r.receipt ? 'documentation_import')
          AND entry.value->>'state' IN ('ready','identity_mismatch','no_material')
        ORDER BY entry.key,r.day DESC""",(profile,day))
    return dict(rows)


def attach(db, profile, day, rows):
    """Only read saved data into this page. No network and no ranking changes."""
    versions=latest(db,profile,day)
    for row in rows:
        version=versions.get(str(row['id']))
        card=row.get('card')
        if not version or not card or version['repo'].casefold()!=row['repo'].casefold():
            continue
        if version['state']=='identity_mismatch':
            card['enriched']={'identityMismatch':True,'materials':[]}
            continue
        # Keep the private archive, hand-reviewed cards and newer direct links authoritative.
        card['automatic']=version


def summary(result):
    return {key:result[key] for key in ('state','requested','count','requests','points','remaining',
                                      'uncertain','stop','linked_projects','linked_urls') if key in result}


def run_day(connect, profile, day, fetch, *, enrich=None, pause=time.sleep):
    """Single writer per day. The receipt is separate from the committed measurement fields."""
    from psycopg.types.json import Jsonb
    args=(profile,day)
    with connect() as db:
        db.execute("SELECT pg_advisory_xact_lock(hashtext('ideas-radar-github'))")
        # Only allow new work on the latest measured day, and never re-issue uncertain requests.
        last=db.execute("""SELECT day,receipt->'auto_materials' FROM radar_project_runs
                        WHERE profile=%s AND channel='github' ORDER BY day DESC LIMIT 1 FOR UPDATE""",
                        (profile,)).fetchone()
        if not last or last[0]!=day:
            return dict(state='not_current',requests=0,points=0)
        if last[1] is not None:
            return dict(summary(last[1]),reused=True,requests=0,points=0)
        history=_ranking(db,profile,day)
        current=history.pop(day,None)
        if current is None:
            # Do not infer board entries on a day with incomplete measurements.
            current={}
        rows=db.execute("""SELECT g.external_id,g.slug,p.first_day FROM radar_project_profiles p
                           JOIN radar_projects g USING(channel,external_id)
                           WHERE p.channel='github' AND p.profile=%s AND p.first_day<=%s
                           ORDER BY g.external_id""",args).fetchall()
        slugs={str(key):slug for key,slug,_ in rows}
        reasons=select([key for key,_,first in rows if first==day],next(iter(history.values()),{}),current)
        if not reasons.keys()<=slugs.keys():
            raise ValueError('unknown repository')
        targets=[dict(id=key,repo=slugs[key],reasons=why) for key,why in reasons.items()
                 if SLUG.fullmatch(slugs[key]) and not re.search('cracked|keygen',slugs[key],re.I)]
        targets.sort(key=lambda p:('new' in p['reasons'] and len(p['reasons'])==1,int(p['id'])))
        prior=latest(db,profile,day)
        claim=dict(state='claimed',requested=len(targets),records={},points=0,requests=0)
        if db.execute("""UPDATE radar_project_runs SET receipt=jsonb_set(receipt,'{auto_materials}',%s)
                         WHERE profile=%s AND channel='github' AND day=%s AND NOT (receipt ? 'auto_materials')""",
                      (Jsonb(claim),*args)).rowcount!=1:
            raise RuntimeError('conflicting claim')
    def save(report):
        with connect() as db:
            if db.execute("""UPDATE radar_project_runs SET receipt=jsonb_set(receipt,'{auto_materials}',%s)
                             WHERE profile=%s AND channel='github' AND day=%s AND
                             receipt->'auto_materials'->>'state' IN ('claimed','running')""",
                          (Jsonb(report),*args)).rowcount!=1:
                raise RuntimeError('lost claim')
    return summary(process(targets,fetch,save,enrich=enrich,pause=pause,prior=prior))
