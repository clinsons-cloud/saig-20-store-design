"""HTTPS 反向代理与独立浏览器工作区。"""
import json
import threading
import unittest
from http.client import HTTPConnection
from tempfile import TemporaryDirectory
from unittest.mock import patch

from backend.catalog import example
from backend.server import Studio, serve_at
from backend.storage import Conflict

class PublicSiteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        directory = TemporaryDirectory()
        cls.addClassCleanup(directory.cleanup)
        cls.app = Studio(directory.name, 0, 'https://demo.example/20/')
        cls.http = serve_at(cls.app, '127.0.0.1')
        threading.Thread(target=cls.http.serve_forever, daemon=True).start()
        cls.addClassCleanup(cls.http.server_close)
        cls.addClassCleanup(cls.http.shutdown)

    def call(self, path, cookie='', data=None, **override):
        headers = {'Host':'demo.example', 'X-Forwarded-Proto':'https', 'Cookie':cookie,
                   'Content-Type':'application/json','Origin':'https://demo.example', 'X-Studio':'20'}
        client = HTTPConnection(*self.http.server_address, timeout=5)
        try:
            client.request('GET' if data is None else 'POST', path,
                           None if data is None else json.dumps(data), {**headers, **override})
            response = client.getresponse()
            return response.status, response.getheader('Set-Cookie'), json.loads(response.read())
        finally:
            client.close()

    def visit(self):
        code, cookie, data = self.call('/api/studio')
        self.assertEqual(code, 200)
        self.assertTrue(data['cloud'])
        self.assertFalse(data['local'])
        for field in ('Secure','HttpOnly','Path=/20/','SameSite=Strict'):
            self.assertIn(field, cookie)
        return cookie.split(';')[0]

    def test_isolated_works_logs_and_images(self):
        a, b = self.visit(), self.visit()
        status, _, work = self.call('/api/works', a, dict(label='独立', book=example(), page=0))
        self.assertEqual(status, 200)
        self.assertEqual(self.call('/api/works', b)[2], [])
        self.assertEqual(self.call('/api/work/'+work['id']+'/1', b)[0], 404)
        self.assertEqual(self.call('/api/works', a)[2][0]['id'], work['id'])
        from backend.storage import PHOTO_FILES
        with patch('backend.server.create_photo', return_value=PHOTO_FILES[0].read_bytes()):
            result, _, photo = self.call('/api/generate', a, dict(kind='image',dish='热干面',brief=''))
        self.assertEqual(result, 200)
        self.assertEqual(self.call('/thumb/'+photo['id'], b)[0], 404)
        self.assertEqual(self.call('/api/admin', b)[2]['counts'], [0,0,0])
        self.assertEqual(self.call('/api/admin', a)[2]['counts'], [1,1,1])
        self.assertFalse(self.call('/api/admin', b)[2]['events'])

    def test_reject_cross_origin_and_local_controls(self):
        c = self.visit()
        for header in ({'Origin':'http://demo.example'}, {'Host':'other'}, {'X-Forwarded-Proto':'http'}, {'X-Studio':''}):
            self.assertEqual(self.call('/api/log', c, {'action':'应用文案'}, **header)[0], 403)
        for route in ('activate','pair','revoke'):
            self.assertEqual(self.call('/api/'+route, c, {})[0], 403)
        self.assertEqual(self.call('/api/admin')[0], 403)
        self.assertEqual(self.call('/api/admin', 'store20='+'a'*64)[0], 403)

    def test_quota(self):
        public = self.app.cloud
        for _ in range(2):
            public.consume('test', 'same', 2, 3)
        with self.assertRaises(Conflict):
            public.consume('test', 'same', 2, 3)
        public.consume('test', 'other', 2, 3)
        with self.assertRaises(Conflict):
            public.consume('test', 'new', 2, 3)
