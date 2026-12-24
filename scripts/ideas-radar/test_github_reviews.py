import unittest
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
