import json
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from backend.catalog import example
from backend import models
from backend.storage import Store, Conflict, photo_bytes
from backend.server import Studio

class Tests(unittest.TestCase):
    def setUp(self):
        self.dir = TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.db = Store(self.dir.name)
        self.work = dict(book=example(),label='门口',page=0)

    def test_non_destructive_versions(self):
        old = self.db.save(self.work)
        self.work.update(old)
        self.work['book']['pages'][0]['title']='试做新品'
        saved = self.db.save(self.work)
        with self.assertRaises(Conflict):
            self.db.save(self.work)
        reopened=Store(self.dir.name)
        self.assertEqual(reopened.load(saved['id'],2)['book']['pages'][0]['title'],'试做新品')
        self.assertEqual(reopened.load(saved['id'],1)['book']['pages'][0]['title'],'鱼籽炸酱面')
        self.assertEqual(reopened.list_works()[0]['version'],2)
        self.assertEqual(reopened.list_works()[0]['preview']['pages'][0]['title'],'试做新品')

    def test_invalid_input(self):
        with self.assertRaises(ValueError):
            photo_bytes(b'not an image')
        for invalid in ('-9','1000','15.999',''):
            self.work['book']['items'][0]['price']=invalid
            with self.assertRaises(ValueError):
                self.db.save(self.work)

    def test_expired_mobile(self):
        app=Studio(self.dir.name,18725)
        app.code='example'
        app.deadline=0
        with self.assertRaises(PermissionError):
            app.auth('example')

    def test_local_address_rejected(self):
        for url in ['http://localhost', 'https://127.0.0.1/','https://localhost/']:
            with patch('backend.models.api',return_value={'data':[{'url':url}]}):
                with self.assertRaises(models.GenerationError):
                    models.create_photo('test')

    def test_menu_matches_source(self):
        answer={'items':[{'name':'鱼籽面','price':'17','unit':'碗'}]}
        with patch('backend.models.api',return_value={'choices':[{'message':{'content':json.dumps(answer)}}]}):
            for row in ['鱼籽面 -17元/碗','鱼籽面 17元/4碗','鱼籽面 17元/份','鱼籽面 19元/碗，牛肉面 17元/碗']:
                with self.subTest(row=row), self.assertRaises(models.GenerationError):
                    models.create_copy(row,'鱼籽面','menu')
            for row in ['鱼籽面 17元/碗','鱼籽面，￥17 / 碗','鱼籽面卖17元一碗']:
                self.assertEqual(models.create_copy(row,'鱼籽面','menu'),answer)

    def test_reply_checks(self):
        with patch('backend.models.api',return_value={'choices':[{'message':{'content':json.dumps(
                {'items':[{'name':'面','price':'32','unit':'碗'}]},ensure_ascii=False)}}]}):
            with self.assertRaises(models.GenerationError):
                models.create_copy('面 12 元/碗','面','menu')

if __name__=='__main__':
    unittest.main()
