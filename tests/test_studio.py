import json
import os
from pathlib import Path
import secrets
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from backend.catalog import example
from backend import models
from backend.storage import Store, Conflict, photo_bytes
from backend.server import Studio

class DownloadedConfigTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        change = patch.object(models, 'ROOT', self.root)
        change.start()
        self.addCleanup(change.stop)
        self.file = self.root / '.env'
        isolated = patch.dict(os.environ, {'SAIG_API_KEY': ''})
        isolated.start()
        self.addCleanup(isolated.stop)

    def test_downloaded_environment(self):
        contents = 'SAIG_API_KEY=' + secrets.token_hex(16) + '\n'
        self.file.write_text(contents)
        self.file.chmod(0o644)
        self.assertFalse(models.model_config())
        self.assertTrue(models.prepare_config())
        self.assertEqual(self.file.stat().st_mode & 0o777, 0o600)
        self.assertTrue(self.file.read_text() == contents)
        self.assertTrue(models.model_config())

    def test_no_environment_keeps_manual_mode(self):
        self.assertFalse(models.prepare_config())
        self.assertFalse(self.file.exists())

    def test_first_start_installs_blank_settings_only(self):
        example = self.root / '.env.example'
        example.write_text('SAIG_API_KEY=\n')
        self.assertFalse(models.prepare_config())
        self.assertEqual(self.file.read_bytes(), example.read_bytes())
        self.assertEqual(self.file.stat().st_mode & 0o777, 0o600)

    def test_managed_host_does_not_write_credentials(self):
        value = secrets.token_hex(16)
        with patch.dict(os.environ, {'SAIG_API_KEY': value}):
            self.assertTrue(models.prepare_config())
            self.assertTrue(models.model_config() == value)
            self.assertFalse(self.file.exists())
        self.assertFalse(models.model_config())

    def test_never_chmod_a_link(self):
        other = self.root / 'other'
        other.write_text('SAIG_API_KEY=' + secrets.token_hex(16))
        other.chmod(0o644)
        self.file.symlink_to(other)
        self.assertFalse(models.prepare_config())
        self.assertEqual(other.stat().st_mode & 0o777, 0o644)
        self.file.unlink()
        os.link(other, self.file)
        self.assertFalse(models.prepare_config())
        self.assertEqual(other.stat().st_mode & 0o777, 0o644)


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
