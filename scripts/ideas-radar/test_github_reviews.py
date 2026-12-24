import unittest
from unittest.mock import Mock
import github_auto_materials as worker
import github_reviews as r

YT='https://www.youtube.com/watch?v=0123456789A'
PAGE='https://dev.to/writer/sample-123'
POST=dict(url=PAGE,title='Как собрать прототип',relation='external',proof='repository',repo='org/tool',priority=40)
def link(url,fmt):
    return dict(kind='project',title='Пример',format=fmt,source='Example',url=url)

class Reviews(unittest.TestCase):
    def test_exact_addresses_only(self):
        for u in ('https://dev.to/','https://dev.to/one/two?a=1','https://dev.to.evil/one/two',
                  'https://private@dev.to/one/two','https://www.youtube.com/results?search_query=x',
                  'http://dev.to/name/abc','https://dev.to/a/..','https://dev.to/search/page'):
            self.assertIsNone(r.site(u),u)
        self.assertEqual(r.site(PAGE),'DEV')
        self.assertEqual(r.site(YT),'YouTube')

    def test_review_and_binding(self):
        self.assertTrue(r.valid(POST,'org/tool'))
        for change in (dict(repo='wrong/repo'),dict(proof='title'),dict(title=''),dict(priority=True),
                       dict(url='https://localhost/x/y'),dict(relation='unknown'),dict(extra='secret')):
            self.assertFalse(r.valid(dict(POST,**change),'org/tool'))

    def test_preserve_video_and_example(self):
        guide=link('https://github.com/org/tool/blob/main/guide.md','Текст')
        demo=link('https://github.com/org/tool/tree/main/examples','Пример')
        v=dict(POST,url=YT,proof='video_identity')
        old=[guide,demo]
        out=r.combine(old,[POST,v,POST],None)
        self.assertEqual([t['url'] for t in out],[YT,PAGE,demo['url']])
        self.assertEqual(len(old),2)
        self.assertEqual(len(r.combine(old,[POST,v],YT)),2)
        self.assertEqual(r.combine(old,[],None),old)
        self.assertEqual(len(r.combine([link(YT,'Видео'),demo],[v,POST],YT)),3)

    def test_reject_ambiguous_and_no_relabel(self):
        self.assertFalse(r.valid(dict(POST,proof='video_identity'),'org/tool'))
        self.assertFalse(r.valid(dict(POST,url=YT),'org/tool'))
        url='https://habr.com/ru/articles/123456/'
        self.assertEqual(r.site(url),'Хабр')
        self.assertIsNone(r.site('https://habr.com/ru/search/'))
        self.assertEqual(r.combine([link(PAGE,'Текст')],[POST],None),[link(PAGE,'Текст')])

    def test_latest_snapshot_and_identity(self):
        from unittest.mock import Mock
        db=Mock()
        db.execute.return_value=[(1,'org/tool',[POST]),(2,'org/renamed',[POST])]
        rows=[{'id':str(n),'repo':'org/tool','card':{}} for n in [1,2,3]]
        catalog=dict(design=True,summary={'profile':'example'},rows=rows)
        r.attach(db,catalog,'2026-01-01')
        self.assertEqual(rows[0]['card']['reviews'],[POST])
        self.assertNotIn('reviews',rows[1]['card'])
        self.assertNotIn('reviews',rows[2]['card'])
        self.assertEqual(db.execute.call_args.args[1],('example','2026-01-01'))
        db.execute.return_value=[]
        r.attach(db,catalog,'2025-12-31')
        self.assertNotIn('reviews',rows[0]['card'])

    def test_curated_three_formats_survive_refresh(self):
        old=[link('https://habr.com/ru/articles/123456/','Текст'),link('https://example.org/demo','Пример')]
        self.assertEqual(r.combine(old,[POST],YT),old)

    def test_independent_walkthrough_wins_over_author_post(self):
        author=dict(POST,url='https://dev.to/author/sample-2',relation='creator',priority=99)
        demo=link('https://example.org/demo','Пример')
        out=r.combine([demo],[author,POST],YT)
        self.assertEqual([m['url'] for m in out],[PAGE,demo['url']])


VIDEO='https://www.youtube.com/watch?v=AbCdEFg_123'
HABR='https://habr.com/ru/companies/sample/articles/123456/'
ARTICLE='https://dev.to/tester/inkpad-in-action-123'
PROJECT=dict(id='9',repo='studio/inkpad')
REV='a'*40
def document(text,**extra):
    obj=dict(nameWithOwner=PROJECT['repo'],isPrivate=False,fullDatabaseId=9,
        defaultBranchRef={'target':{'oid':REV}},d0=dict(text=text,oid=REV))
    obj.update(extra)
    return obj
def links(text,**extra):
    return worker.extract(PROJECT,document(text,**extra))['linked']

class DocumentationLinks(unittest.TestCase):
    def test_address_variants(self):
        for literal in ('https://youtu.be/AbCdEFg_123?si=x','https://m.youtube.com/shorts/AbCdEFg_123?t=60',
                        'https://youtube.com/watch?list=x&v=AbCdEFg_123&t=1','https://www.youtube-nocookie.com/embed/AbCdEFg_123'):
            self.assertEqual(r.destination(literal),VIDEO)
        self.assertEqual(r.destination(HABR[:-1]+'?utm_campaign=x#comments'),HABR)
        self.assertEqual(r.destination('https://habr.com/ru/post/364123/'),'https://habr.com/ru/articles/364123/')
        for literal in (VIDEO+'&v=AbCdEFg_123','https://youtu.be/videos','https://youtu.be.evil.test/AbCdEFg_123',
                        'https://youtube.com@site.com/watch?v=AbCdEFg_123',HABR+'comments/', 'javascript:'+VIDEO,
                        'https://youtube.com/playlist?list=id','https://youtube.com/@ink','https://dev.to/test',
                        'https://habr.com/ru/search/?q=inkpad','https://youtube.com/watch?v=INVALID', 'https://[::'):
            self.assertIsNone(r.destination(literal),literal)

    def test_multiple_documents_and_deduplication(self):
        result=links('[![Video demo](thumb.png)](https://youtu.be/AbCdEFg_123?si=X)\n[Watch demo]('+VIDEO+')',
                    d5=dict(text='## Обзоры\n[Как использовать Inkpad][a]\n\n[a]: '+HABR,oid='b'*40))
        self.assertEqual([v['url'] for v in result],[VIDEO,HABR])
        self.assertEqual(result[1]['document'],'docs/README.md')
        self.assertEqual(result[1]['blob'],'b'*40)
        self.assertNotIn('Как использовать Inkpad',str(result))

    def test_context(self):
        for text in ('[Other app]('+ARTICLE+')','[Sponsor demo]('+VIDEO+')','## Alternatives\n[Demo]('+VIDEO+')',
                     '~~~md\n[Demo]('+VIDEO+')\n~~~','<!-- [Demo]('+VIDEO+') -->','`[Demo]('+VIDEO+')`',
                     '[Demo](https://other.org/?q='+VIDEO+')','[Demo](https://localhost/)',
                     '## Реклама\n[Подробный обзор]('+HABR+')','[Demo](http://example.org)'):
            self.assertEqual(links(text),[],text)
        self.assertEqual(links('[How to use Inkpad]('+ARTICLE+')')[0]['source'],'DEV')
        self.assertEqual(links('## Demo\n<a href="'+VIDEO+'">▶</a>')[0]['url'],VIDEO)
        self.assertEqual(links('[Демонстрация]('+VIDEO+')',d5=dict(oid='?',text='[Обзор]('+HABR+')'))[0]['url'],VIDEO)
        obj=document('[Demo]('+VIDEO+')',nameWithOwner='studio/awesome-tools')
        self.assertFalse(worker.extract(dict(PROJECT,repo='studio/awesome-tools'),obj)['linked'])
        self.assertNotIn('linked',worker.extract(PROJECT,document('[Demo]('+VIDEO+')',fullDatabaseId=3)))

    def test_no_network_or_duplicate_billing(self):
        fetch=Mock(return_value=dict(data=dict(rateLimit=dict(cost=1,remaining=200),r0=document('[Video demo]('+VIDEO+')'))))
        out=worker.process([PROJECT],fetch,lambda x:None)
        self.assertEqual((out['linked_projects'],out['linked_urls'],out['requests'],out['points']),(1,1,1,1))
        fetch.assert_called_once()
        old=out['records']
        fetch.return_value['data']['r0']=document('No new publications')
        out=worker.process([PROJECT],fetch,lambda x:None,prior=old)
        self.assertEqual(out['records']['9']['linked'][0]['url'],VIDEO)
        fetch.return_value['data']['r0']=document('No new publications',fullDatabaseId=800)
        self.assertFalse(worker.process([PROJECT],fetch,lambda x:None,prior=old)['records']['9'].get('linked'))

    def test_collisions_and_priority(self):
        refs=links('[Demo]('+VIDEO+')\n[Обзор Inkpad]('+HABR+')')
        rows=[dict(id=str(i),repo=repo,card={'automatic':{'linked':refs}}) for i,repo in enumerate(['studio/inkpad','team/other'])]
        r.unique_links(rows)
        self.assertEqual(rows[0]['card']['documented'],[])
        r.unique_links(rows[:1])
        posts=rows[0]['card']['documented']
        example=dict(kind='project',url='https://github.com/studio/inkpad/blob/abc/image.png',title='Пример',format='Пример',source='GitHub')
        self.assertEqual([x['url'] for x in r.combine([example],posts,None)],[VIDEO,HABR,example['url']])
        self.assertFalse(r.valid(dict(posts[0],url='https://evil.test/watch?v=AbCdEFg_123'),PROJECT['repo']))
        rows[0]['card']['automatic']['linked']=[dict(refs[0],blob=''),dict(refs[1],url='javascript:alert(1)')]
        r.unique_links(rows[:1])
        self.assertFalse(rows[0]['card']['documented'])

    def test_embedded_readme_for_another_product(self):
        md='# Inkpad\n## Our demo\n[Demo]('+VIDEO+')\n# Separate toolkit\n## Tutorial\n[Watch video](https://youtu.be/BbCdEFg_123)'
        self.assertEqual([r['url'] for r in links(md)],[VIDEO])
        self.assertFalse(links('[![cover](https://i.ytimg.com/vi/AbCdEFg_123/0.jpg)]('+VIDEO+')'))
        self.assertEqual(links('The long version: [Why visual diffs matter]('+ARTICLE+')')[0]['url'],ARTICLE)
        self.assertEqual(links('## Обзор\n[Статья на Хабре]('+HABR+')')[0]['url'],HABR)
        self.assertEqual(links('## Setup\n[Video](https://youtu.be/AbCdEFg_123)')[0]['url'],VIDEO)
