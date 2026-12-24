import unittest
from unittest.mock import Mock
import github_auto_materials as worker

A = {'id': '42', 'repo': 'author/pen'}
B = {'id': '81', 'repo': 'author/ink'}
SHA = 'e' * 40
MODEL = dict(state='read', repo=A['repo'], revision=SHA, directories={'': {'GUIDE.md': 'blob'}},
             doc='README.md', sections=['before-and-after', 'how-it-works'],
             demo='https://author.github.io/pen/')
PRIOR = dict(kind='project', title='Old', url='https://www.youtube.com/watch?v=A1234567890',
             format='Видео', source='YouTube')


class AutoMaterials(unittest.TestCase):
    def test_events(self):
        self.assertEqual(worker.select(['42'], {'d1':['81']}, {'d1':['81','42'], 'd7':['42']}),
                         {'42':['new','d1','d7']})
        self.assertEqual(worker.select([], {'d1':['42']}, {'d1':['42']}), {})
        self.assertEqual(worker.select([], {}, {'early':['42'],'spikes':['81']}),
                         {'42':['early'],'81':['spikes']})
        with self.assertRaises(ValueError):
            worker.select([], {}, {'d7':['42','42']})

    def test_only_repo_materials(self):
        found = worker.materials(A, MODEL)
        self.assertEqual(len(found), 3)
        self.assertTrue(found[0]['url'].endswith('/pen/'))
        self.assertIn('GUIDE.md', str(found))
        self.assertIn('/README.md#before-and-after', str(found))
        self.assertNotIn('README.md#how-it-works', str(found))
        self.assertEqual(worker.materials(A, dict(MODEL,repo=B['repo'])), [])
        self.assertEqual(worker.materials(A, dict(MODEL,state='identity_mismatch')), [])
        self.assertEqual(worker.materials(B, dict(MODEL,repo=B['repo'],demo='https://localhost/',
                                                  directories={},sections=[])), [])

    def test_preserve_old(self):
        self.assertEqual(worker.combine([PRIOR], []), [PRIOR])
        saved = worker.combine([PRIOR], worker.materials(A, MODEL))
        self.assertIn(PRIOR,saved)
        self.assertEqual(len(saved),3)
        self.assertEqual(worker.combine(saved,saved),saved)
        self.assertEqual(worker.combine([dict(PRIOR,kind='topic')],[]),[])
        self.assertEqual(len(worker.combine([dict(PRIOR,url='https://site.org')],
                                            [dict(PRIOR,url='https://site.org/')])),1)

    def test_fragments_and_spam(self):
        raw = '## Usage\n'+'Run example. '*10+'\n~~~\n## Demo\n'+'x'*70+'\n~~~\n## Quick start\n'
        self.assertEqual(list(worker.headings(raw)), ['usage'])
        self.assertEqual(worker.materials(A,dict(MODEL,sections=['usage-data'],directories={},demo='')),[])
        for address in ('https://author.github.io/other/','https://user:pw@host.dev/',
                        'https://10.0.0.1/','https://foo.internal/','http://host.dev','javascript:void(0)'):
            self.assertFalse(worker.materials(A,dict(MODEL,sections=[],directories={},demo=address)))
        self.assertFalse(worker.materials(A,dict(MODEL,sections=[],directories={'':{'logo.png':'blob'}},demo='')))

    def test_quota(self):
        fetch = Mock(return_value={'data':{'rateLimit':{'cost':1,'remaining':99},'r0':None}})
        writes=[]
        stats=worker.process([A],fetch,lambda report:writes.append(report['state']))
        self.assertEqual((stats['state'],stats['points'],stats['requests']),('partial',1,1))
        self.assertEqual(stats['stop'],'reserve')
        self.assertEqual(writes[0],'claimed')
        self.assertEqual(writes[-1],'partial')
        reply=worker.process([B],lambda q:{'data':{}},lambda report:None)
        self.assertEqual(reply['stop'],'unknown_quota')
        self.assertTrue(reply['uncertain'])
        self.assertEqual(worker.process([],fetch,lambda report:None)['requests'],0)
        fetch.assert_called_once()

    def test_identity(self):
        for node in [dict(isPrivate=True),dict(isPrivate=False,fullDatabaseId=7),
                     dict(isPrivate=False,fullDatabaseId=42,nameWithOwner='somebody/else')]:
            self.assertEqual(worker.extract(A,node)['state'],'identity_mismatch')
        self.assertRaises(ValueError, worker.query, [dict(A,repo='author/pen"){viewer')])
        self.assertRaises(ValueError, worker.query, [A]*13)


    def test_documented_example(self):
        raw='## 🚀 Usage\n'+'An actual working example for this tool. '*2+'\n```sh\nrun example\n```'
        self.assertEqual(worker.walkthrough(raw),'walkthrough')
        self.assertIsNone(worker.walkthrough('## Usage data\n'+raw.split('\n',1)[1]))
        self.assertIsNone(worker.walkthrough('## Examples\nTODO'))
        self.assertIsNone(worker.walkthrough('## Sponsors\n'+raw.split('\n',1)[1]))

    def test_quiet_failure_and_checkpoint(self):
        fetch=Mock(side_effect=TimeoutError())
        out=worker.process([A],fetch,lambda report:None)
        self.assertTrue(out['uncertain'])
        self.assertEqual(out['stop'],'TimeoutError')
        self.assertEqual(out['requests'],1)
        self.assertRaises(ValueError,worker.process,[A,A],fetch,lambda report:None)
        self.assertRaises(ValueError,worker.query,[dict(A,repo='owner/..')])

    def test_no_external_call_from_document(self):
        item=dict(isPrivate=False,fullDatabaseId=42,nameWithOwner=A['repo'],
                  defaultBranchRef={'target':{'oid':SHA}},
                  t0={'entries':[{'type':'tree','name':'examples'}]},
                  d0={'oid':'b'*40,'text':'# Demo\n[Live Demo](https://unrelated.test/path)\n'},
                  homepageUrl='https://unrelated.test/path')
        fetch=Mock(return_value={'data':{'rateLimit':{'cost':1,'remaining':2500},'r0':item}})
        out=worker.process([A],fetch,lambda report:None)
        self.assertEqual(out['count'],1)
        self.assertEqual(out['records']['42']['materials'][0]['url'],
                         'https://github.com/author/pen/tree/'+SHA+'/examples')
        fetch.assert_called_once()

if __name__=='__main__':
    unittest.main()
