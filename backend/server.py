"""门店海报和图文系统。Python 3.9+，本机门店或独立的 HTTPS 演示工作区。"""
import argparse
import ipaddress
import json
import mimetypes
import os
from pathlib import Path
import re
import secrets
import sqlite3
import threading
import time
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
import webbrowser

from .catalog import catalog
from .cloud import Site
from .mobile import qr, local_networks
from .models import TEXT, IMAGE, CAUTION, prepare_config, create_copy, create_photo, image_prompt, GenerationError
from .storage import ROOT, Store, Conflict, KINDS, SOURCES, SAMPLES, verify_text

PUBLIC = {p.name:p for p in (ROOT/'frontend').iterdir() if p.is_file() and p.suffix in {'.js','.html','.svg','.css'}}
REVISION = os.getenv('STUDIO_REVISION','')
VERSION = REVISION[:12] if re.fullmatch('[0-9a-f]{40}',REVISION) else '本地开发版'
MAX_PHOTO = 12*1024*1024
PAIR_TTL = 180
SESSION_TTL = 8*3600

class Studio:
    def __init__(self, folder, port, public_url=None):
        self.store=Store(folder)
        self.cloud=Site(public_url,self.store) if public_url else None
        self.port=port
        self.model=threading.Lock()
        self.lock=threading.RLock()
        self.mobile=None
        self.code=None
        self.sessions={}
        self.hosts={'127.0.0.1','localhost'}
        self.events=self.store.log

    def activate(self):
        with self.lock:
            if not self.mobile:
                addresses=local_networks()
                if not addresses:
                    raise ValueError('未找到可用的局域网，请先将电脑连接到店内 Wi-Fi')
                endpoint=addresses[0]
                self.mobile=serve_at(self,str(endpoint.ip),endpoint.network)
                self.hosts.add(str(endpoint.ip))
                threading.Thread(target=self.mobile.serve_forever,daemon=True).start()
            self.code=secrets.token_urlsafe(15)
            self.deadline=time.monotonic()+PAIR_TTL
            base='http://%s:%d'%self.mobile.server_address
            return {'address':base,'qr':qr(base+'/#'+self.code).decode(),'ttl':PAIR_TTL}

    def revoke(self):
        with self.lock:
            server=self.mobile
            self.sessions.clear()
            self.code=None
            if server:
                self.hosts.discard(server.server_address[0])
                self.mobile=None
                server.shutdown()
                server.server_close()

    def auth(self,code):
        with self.lock:
            if not self.code or time.monotonic()>self.deadline or not isinstance(code,str) or not code.isascii() or not secrets.compare_digest(code,self.code):
                raise PermissionError()
            self.code=None
            token=secrets.token_urlsafe(32)
            self.sessions[token]=time.monotonic()+SESSION_TTL
            return token

    def generate(self, payload, store):
        kind=payload.get('kind')
        dish=payload.get('dish')
        brief=payload.get('brief')
        shot=payload.get('shot',0)
        verify_text(dish,32)
        verify_text(brief,1500,kind!='image')
        if type(shot)!=int or not 0<=shot<6 or kind not in (*KINDS,'image'):
            raise ValueError('请检查创作类型')
        if CAUTION.search(brief+dish):
            raise ValueError('请去掉极限词、功效表述或名人信息')
        model=IMAGE if kind=='image' else TEXT
        if not self.model.acquire(blocking=False):
            raise Conflict('已有一项生成正在处理，请等它结束后再试')
        try:
            if self.cloud:
                if kind=='image':
                    self.cloud.consume('image',store.path.parent.name,2,8)
                else:
                    self.cloud.consume('copy',store.path.parent.name,12,60)
            store.log('请求模型',model)
            if kind=='image':
                prompt=image_prompt(dish,shot,brief)
                result=store.add_photo(create_photo(prompt),'AI 生成',prompt)
            else:
                result=create_copy(brief,dish,kind)
            store.log('生成完成',model)
            return result
        except (GenerationError,ValueError) as exc:
            store.log('生成失败',str(exc))
            raise
        finally:
            self.model.release()

class Handler(BaseHTTPRequestHandler):
    server_version='StoreStudio'
    def log_message(self,*args):
        # 日志只记录业务动作，避免将请求地址、私人图片和密钥写入终端。
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(30)

    def send(self,data,kind='application/json; charset=utf-8',status=200,session=None,cache=False):
        if not isinstance(data,bytes):
            data=json.dumps(data,ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type',kind)
        self.send_header('Content-Length',str(len(data)))
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Cache-Control','private, max-age=3600' if cache else 'no-store')
        self.send_header('Content-Security-Policy',"default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'")
        self.send_header('Referrer-Policy','no-referrer')
        if session and self.server.studio.cloud:
            self.send_header('Set-Cookie',session)
        elif session:
            self.send_header('Set-Cookie',f'studio20={session}; Path=/; HttpOnly; SameSite=Strict; Max-Age={SESSION_TTL}')
        self.end_headers()
        self.wfile.write(data)

    def request_data(self,limit=128*1024):
        length=int(self.headers.get('Content-Length','0'))
        if not 0<length<=limit:
            raise ValueError('文件或文字过大，请缩小后重试')
        raw=self.rfile.read(length)
        if len(raw)!=length:
            raise ValueError('接收不完整')
        if limit==MAX_PHOTO:
            return raw
        if self.headers.get_content_type()!='application/json':
            raise ValueError('请求格式有误')
        data=json.loads(raw.decode())
        if not isinstance(data,dict):
            raise ValueError('请检查表单内容')
        return data

    def handle_call(self):
        try:
            self.dispatch()
        except PermissionError:
            msg='请刷新页面并允许本站使用 Cookie' if self.server.studio.cloud else '请在电脑点击手机图标，扫描新的配对码'
            self.send({'error':msg},status=403)
        except KeyError:
            self.send({'error':'找不到这项内容'},status=404)
        except Conflict as err:
            self.send({'error':str(err)},status=409)
        except GenerationError as err:
            self.send({'error':str(err)},status=502)
        except (TypeError,UnicodeError,json.JSONDecodeError):
            self.send({'error':'格式不正确，请重新填写'},status=400)
        except ValueError as err:
            self.send({'error':str(err)[:100]},status=400)
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection=True
        except (OSError,sqlite3.Error) as exc:
            print('操作失败',type(exc).__name__,flush=True)
            self.send({'error':'本机读写失败，请检查磁盘或局域网地址'},status=500)

    do_GET=do_POST=handle_call

    def dispatch(self):
        studio=self.server.studio
        store=studio.store
        host=self.headers.get('Host','')
        local=self.server.network is None
        if not local and ipaddress.ip_address(self.client_address[0]) not in self.server.network:
            raise PermissionError()
        path=urlsplit(self.path).path
        post=self.command=='POST'
        if studio.cloud:
            studio.cloud.check(self.headers,post)
            if path in ('/api/activate','/api/revoke','/api/pair'):
                raise PermissionError()
        else:
            if host not in {f'{h}:{studio.port}' for h in studio.hosts}:
                raise PermissionError()
            if not local and host!=f'{self.server.server_address[0]}:{studio.port}':
                raise PermissionError()
            if post and self.headers.get('Origin','http://'+host)!='http://'+host:
                raise PermissionError()
        if post and self.headers.get('X-Studio')!='20':
            raise PermissionError()
        if not post and (path=='/' or path[1:] in PUBLIC):
            file=PUBLIC[path[1:] or 'index.html']
            return self.send(file.read_bytes(),mimetypes.guess_type(file.name)[0] or 'text/plain')
        session=None
        if studio.cloud:
            if not path.startswith(('/api/','/sample/','/photo/','/thumb/')):
                raise KeyError()
            store,session=studio.cloud.workspace(self.headers,not post and path=='/api/studio',post)
        elif not local:
            if post and path=='/api/pair':
                token=studio.auth(self.request_data().get('code'))
                return self.send({'ok':True},session=token)
            cookie=SimpleCookie(self.headers.get('Cookie','')).get('studio20')
            if not cookie or studio.sessions.get(cookie.value,0)<time.monotonic():
                raise PermissionError()
        if not post:
            if path=='/api/studio':
                return self.send(dict(**catalog(),local=local and not studio.cloud,cloud=bool(studio.cloud),
                                      photos=store.photos()),session=session)
            if path=='/api/works':
                return self.send(store.list_works())
            if path=='/api/admin':
                return self.send(dict(**store.stats(),version=VERSION,lan=bool(studio.mobile),busy=studio.model.locked()))
            match=re.fullmatch(r'/api/work/([a-f0-9]{32})/(\d{1,8})',path)
            if match:
                return self.send(store.load(match[1],int(match[2])))
            match=re.fullmatch(r'/(thumb|photo)/([a-z0-9]{1,24})',path)
            if match:
                return self.send(*store.get_photo(match[2],match[1]=='thumb'),cache=True)
            match=re.fullmatch(r'/sample/([0-8])/(svg|art|pdf)',path)
            if match:
                index=int(match[1])
                file={'svg':SOURCES[index],'art':SAMPLES[index],'pdf':SAMPLES[index].with_suffix('.pdf')}[match[2]]
                if not file.exists(): raise KeyError()
                return self.send(file.read_bytes(),mimetypes.guess_type(file.name)[0],cache=True)
            raise KeyError()
        if path=='/api/photo':
            if self.headers.get('X-Rights')!='owned':
                raise ValueError('请先确认照片有使用授权')
            if studio.cloud:
                studio.cloud.consume('upload',store.path.parent.name,10,60)
            return self.send(store.add_photo(self.request_data(MAX_PHOTO),'自有照片'))
        request=self.request_data()
        if path=='/api/works':
            return self.send(store.save(request))
        if path=='/api/generate':
            return self.send(studio.generate(request,store))
        if path=='/api/log':
            event=request.get('action')
            if event not in ('导出 PNG','导出 SVG','导出印刷 PDF','导出六图包','应用文案','采用配图','提取菜单'):
                raise ValueError('不支持的操作')
            store.log(event,'完成')
            return self.send({'ok':True})
        if path in ('/api/activate','/api/revoke'):
            if not local: raise PermissionError()
            if path=='/api/activate':
                return self.send(studio.activate())
            studio.revoke()
            return self.send({'ok':True})
        raise KeyError()

def serve_at(studio,host,network=None):
    server=ThreadingHTTPServer((host,studio.port),Handler)
    server.studio=studio
    server.network=network
    return server

if __name__=='__main__':
    parser=argparse.ArgumentParser(description='门店海报和图文系统')
    parser.add_argument('--port',type=int,default=8720)
    parser.add_argument('--open',action='store_true')
    parser.add_argument('--data',type=Path,default=ROOT/'data')
    parser.add_argument('--public-url',help='仅用于回环地址后的 HTTPS 反向代理，如 https://example.com/20/')
    args=parser.parse_args()
    os.umask(0o077)
    ready=prepare_config()
    app=Studio(args.data,args.port,args.public_url)
    try:
        http=serve_at(app,'127.0.0.1')
    except OSError:
        raise SystemExit('端口已被占用，请核对是否已启动，或指定其他 --port')
    address=args.public_url or f'http://127.0.0.1:{app.port}/'
    app.events('服务启动','SQLite 已连接 · '+VERSION)
    print('20 号 ·',VERSION,'· 前端 frontend · 后端 backend · SQLite 已连接',flush=True)
    source = '服务环境' if os.environ.get('SAIG_API_KEY') else '项目 .env'
    print(f'已读取{source} · 赛事文案和配图已配置' if ready else
          '尚未配置赛事密钥 · 可直接编辑、保存和导出', flush=True)
    print('门店海报和图文系统',address,'按 Ctrl+C 停止',flush=True)
    if args.open:
        webbrowser.open(address)
    try:
        http.serve_forever()
    except KeyboardInterrupt:
        print('服务已停止')
    finally:
        app.revoke()
        http.server_close()
