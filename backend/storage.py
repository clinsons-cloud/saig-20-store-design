"""作品、版本、图片和运行记录。每个工作区使用独立的 SQLite 文件。"""
from contextlib import contextmanager
import hashlib
import io
import json
from pathlib import Path
import re
import sqlite3
from uuid import uuid4
from PIL import Image, ImageOps, UnidentifiedImageError

ROOT = Path(__file__).resolve().parents[1]
MEDIA = ROOT / '03_源文件' / 'AI原图'
PHOTO_FILES = sorted(MEDIA.glob('*.png'))
SAMPLES = [ROOT/'01_印刷'/name for name in ['A2_过早.png','A2_拌面.png','A4_菜单.png']]
SAMPLES += sorted((ROOT/'02_图文').glob('*.jpg'))
SOURCES = [ROOT/'03_源文件'/(f.stem+'.svg') for f in SAMPLES]
PHOTO_NAMES = [f.stem.split('_',1)[1] for f in PHOTO_FILES]
SAMPLE_IDS = ['p'+str(i) for i in range(6)]
KINDS = ('poster','vertical','menu')+('story',)*6
PALETTES = ('red','gold','jade','blue','plum')
MAX_PIXELS=24000000
DDL = """
CREATE TABLE IF NOT EXISTS works(
 id TEXT NOT NULL, version INTEGER NOT NULL, label TEXT NOT NULL, page INTEGER NOT NULL,
 body TEXT NOT NULL, created TEXT DEFAULT (datetime('now','localtime')),
 PRIMARY KEY(id,version));
CREATE TABLE IF NOT EXISTS photos(
 id TEXT PRIMARY KEY, origin TEXT NOT NULL, content BLOB NOT NULL,
 thumb BLOB NOT NULL, prompt TEXT NOT NULL, created TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS events(
 id INTEGER PRIMARY KEY, action TEXT NOT NULL, result TEXT NOT NULL,
 created TEXT DEFAULT (datetime('now','localtime')));
"""
class Conflict(Exception):
    pass

def photo_bytes(raw):
    try:
        with Image.open(io.BytesIO(raw),formats=('JPEG','PNG','WEBP')) as img:
            if img.width*img.height > MAX_PIXELS or min(img.size)<160:
                raise ValueError('图片短边须至少 160 像素，画面最多 2400 万像素')
            photo=ImageOps.exif_transpose(img).convert('RGB')
            photo.thumbnail((3000,4000),Image.Resampling.LANCZOS)
            return jpeg(photo),thumb(photo)
    except (UnidentifiedImageError,OSError,Image.DecompressionBombError,SyntaxError):
        raise ValueError('请选用完整的 PNG、JPG 或 WebP 照片') from None

def jpeg(img):
    out=io.BytesIO()
    img.convert('RGB').save(out,'JPEG',quality=94,subsampling=0)
    return out.getvalue()

def thumb(img):
    small=img.copy()
    small.thumbnail((340,480),Image.Resampling.LANCZOS)
    return jpeg(small)

def verify_text(s, width, required=True):
    if (not isinstance(s,str) or len(s)>width or
        (required and not s.strip()) or re.search('[\x00-\x08\x0b-\x1f]',s)):
        raise ValueError('请核对文字是否为空、超长或含特殊控制符')

def verify_document(book, allowed):
    if not isinstance(book,dict) or set(book)!={'brand','pages','items','confirmed','post','review'}:
        raise ValueError('请使用当前版本的作品')
    verify_text(book['brand'],8)
    verify_text(book['post'],1000,False)
    verify_text(book['review'],500,False)
    if type(book['confirmed']) is not bool or not isinstance(book['pages'],list) or len(book['pages'])!=9:
        raise ValueError('作品结构不完整')
    for kind,page in zip(KINDS,book['pages']):
        if not isinstance(page,dict) or page.get('photo') not in allowed or page.get('tone') not in PALETTES:
            raise ValueError('配图或配色不可用')
        limits={'poster':{'title':10,'sub':14,'note':18,'tag':9},
                'vertical':{'title':3,'sub':3,'note':10,'tag':14},
                'menu':{'title':8,'sub':12},
                'story':{'title':10,'sub':24}}[kind]
        if set(page)!=set(limits)|{'tone','photo'}:
            raise ValueError('请检查页面字段')
        for field,width in limits.items():
            verify_text(page[field],width)
    if not isinstance(book['items'],list) or not 1<=len(book['items'])<=12:
        raise ValueError('菜单支持 1 至 12 个品项')
    for item in book['items']:
        if not isinstance(item,dict) or set(item)!={'price','name','unit'}:
            raise ValueError('请核对菜单内容')
        verify_text(item['name'],12)
        verify_text(item['unit'],4)
        if not isinstance(item['price'],str) or not re.fullmatch(r'\d{1,3}(?:\.\d{1,2})?',item['price']):
            raise ValueError('请填写 0 至 999.99 的单价，最多两位小数')

class Store:
    def __init__(self, folder, images=None):
        self.path = Path(folder)/'studio.sqlite3'
        if images is not None and self.path.is_file():
            self.images=images
            return
        self.path.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
        with self.connect() as db:
            db.executescript(DDL)
        self.path.chmod(0o600)
        if images is not None:
            self.images=images
            return
        self.images={}
        for key,path in list(zip(SAMPLE_IDS,PHOTO_FILES))+[('t'+str(i),p) for i,p in enumerate(SAMPLES)]:
            with Image.open(path) as im:
                self.images[key]=thumb(im)

    @contextmanager
    def connect(self):
        db=sqlite3.connect(self.path,timeout=8)
        db.row_factory=sqlite3.Row
        try:
            with db:
                yield db
        finally:
            db.close()

    def log(self,action,result):
        with self.connect() as db:
            db.execute('INSERT INTO events(action,result) VALUES(?,?)',(action,result))

    def add_photo(self,raw,origin,prompt=''):
        data,thumbnail=photo_bytes(raw)
        key=hashlib.sha256(origin.encode()+data).hexdigest()[:24]
        with self.connect() as db:
            db.execute('INSERT OR IGNORE INTO photos(id,origin,content,thumb,prompt) VALUES(?,?,?,?,?)',
                       (key,origin,data,thumbnail,prompt))
            db.execute('INSERT INTO events(action,result) VALUES(?,?)',(origin,'配图已入库'))
        return {'id':key,'origin':origin,'prompt':prompt}

    def get_photo(self,key,small=False):
        if small and key in self.images:
            return self.images[key],'image/jpeg'
        if key in SAMPLE_IDS:
            return PHOTO_FILES[int(key[1])].read_bytes(),'image/png'
        with self.connect() as db:
            row=db.execute('SELECT thumb FROM photos WHERE id=?' if small else
                           'SELECT content FROM photos WHERE id=?',(key,)).fetchone()
        if not row:
            raise KeyError()
        return row[0],'image/jpeg'

    def photos(self):
        with self.connect() as db:
            return [dict(r) for r in db.execute('SELECT id,origin,prompt FROM photos ORDER BY rowid DESC')]

    def save(self,data):
        label,book,page=data.get('label'),data.get('book'),data.get('page')
        verify_text(label,45)
        if type(page) is not int or not 0<=page<9:
            raise ValueError('请先选好模板')
        key=data.get('id') or uuid4().hex
        if not isinstance(key,str) or not re.fullmatch('[a-f0-9]{32}',key):
            raise ValueError('作品编号格式错误')
        with self.connect() as db:
            allowed=set(SAMPLE_IDS)|{r[0] for r in db.execute('SELECT id FROM photos')}
            verify_document(book,allowed)
            db.execute('BEGIN IMMEDIATE')
            top=db.execute('SELECT coalesce(max(version),0) FROM works WHERE id=?',(key,)).fetchone()[0]
            if data.get('version',0)!=top:
                raise Conflict('另一台设备已保存新版本，请另存为新作品或从作品库打开新版')
            db.execute('INSERT INTO works(id,version,label,page,body) VALUES(?,?,?,?,?)',
                       (key,top+1,label,page,json.dumps(book,ensure_ascii=False)))
            db.execute('INSERT INTO events(action,result) VALUES(?,?)',('保存作品',f'{label} · v{top+1}'))
        return {'id':key,'label':label,'version':top+1}

    def list_works(self):
        with self.connect() as db:
            rows=db.execute('''SELECT id,label,page,version,created,body
                     FROM works JOIN (SELECT id,max(version) AS version FROM works GROUP BY id)
                     USING(id,version) ORDER BY works.rowid DESC''')
            origins={p[0]:p[1] for p in db.execute('SELECT id,origin FROM photos')}
            works=[]
            for row in rows:
                record=dict(row)
                book=json.loads(record.pop('body'))
                key=book['pages'][row['page']]['photo']
                record.update(photo=key,origin=origins.get(key,'AI 生成'),preview=book)
                works.append(record)
            return works

    def load(self,key,version):
        with self.connect() as db:
            row=db.execute('SELECT body,page,label FROM works WHERE id=? AND version=?',(key,version)).fetchone()
            if not row:
                raise KeyError()
            latest=db.execute('SELECT max(version) FROM works WHERE id=?',(key,)).fetchone()[0]
            return {'id':key,'version':latest,'loaded':version,'page':row['page'],
                    'label':row['label'],'book':json.loads(row['body'])}

    def stats(self):
        with self.connect() as db:
            counts=db.execute('SELECT count(distinct id),count(*),(SELECT count(*) FROM photos) FROM works').fetchone()
            logs=db.execute('SELECT action,result,created FROM events ORDER BY id DESC LIMIT 30').fetchall()
            return dict(counts=list(counts),events=[dict(r) for r in logs])
