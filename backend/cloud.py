"""仅在显式指定公网 HTTPS 入口时启用。由本机反向代理移除目录前缀。"""
import hashlib
from http.cookies import SimpleCookie, CookieError
import re
import secrets
import shutil
import time
from urllib.parse import urlsplit

from .storage import Conflict, Store

class Site:
    def __init__(self, address, control):
        url = urlsplit(address)
        if (url.scheme != 'https' or not re.fullmatch(r'[a-z0-9.-]+', url.netloc)
                or not re.fullmatch(r'/(?:[a-zA-Z0-9_-]+/)*', url.path) or url.query or url.fragment):
            raise ValueError('公网入口请填写以 / 结尾的 HTTPS 网址')
        self.host = url.netloc
        self.prefix = url.path
        self.control = control
        self.folder = control.path.parent / 'visitors'
        self.folder.mkdir(mode=0o700, exist_ok=True)
        with control.connect() as db:
            db.execute('CREATE TABLE IF NOT EXISTS usage(bucket INTEGER, action TEXT, visitor TEXT)')

    def check(self, headers, post):
        if (headers.get('Host') != self.host or headers.get('X-Forwarded-Proto') != 'https'
                or (post and headers.get('Origin') != 'https://' + self.host)):
            raise PermissionError()

    def consume(self, action, visitor, personal, total):
        bucket = int(time.time() // 3600)
        with self.control.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            db.execute('DELETE FROM usage WHERE bucket < ?', (bucket,))
            count, own = db.execute('SELECT count(*), count(CASE WHEN visitor=? THEN 1 END) '
                                    'FROM usage WHERE bucket=? AND action=?', (visitor, bucket, action)).fetchone()
            if count >= total or own >= personal:
                raise Conflict('本小时的演示额度已用完，请稍后再试')
            db.execute('INSERT INTO usage VALUES(?,?,?)', (bucket, action, visitor))

    def workspace(self, headers, start, post):
        try:
            cookie = SimpleCookie(headers.get('Cookie', '')).get('store20')
        except CookieError:
            cookie = None
        token = cookie.value if cookie else ''
        def directory(value):
            return self.folder / hashlib.sha256(value.encode()).hexdigest()
        issued = None
        if not re.fullmatch('[a-f0-9]{64}', token) or not (directory(token)/'studio.sqlite3').is_file():
            if not start:
                raise PermissionError()
            self.consume('visit', 'all', 600, 600)
            token = secrets.token_hex(32)
            issued = f'store20={token}; Path={self.prefix}; HttpOnly; Secure; SameSite=Strict; Max-Age=604800'
        folder = directory(token)
        if post or issued:
            if shutil.disk_usage(self.folder).free < 1024**3:
                raise Conflict('暂时无法保存，请先把作品导出到本机')
            if post:
                self.consume('write', folder.name, 180, 3000)
        return Store(folder, self.control.images), issued
