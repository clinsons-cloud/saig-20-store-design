"""复用同一作者 23 号项目中的本机网卡识别和短地址二维码算法。"""
import ipaddress
import re
import socket
import subprocess
import sys

def local_networks():
    found=[]
    if sys.platform=='darwin':
        raw=subprocess.check_output(['/sbin/ifconfig','-a'],text=True)
        for group in re.split(r'(?m)^(?=\S)',raw):
            if not re.match(r'(?:en\d+|bridge\d+):',group) or 'status: inactive' in group:continue
            for addr,mask in re.findall(r'\binet ([\d.]+) netmask (0x[\da-fA-F]+)',group):
                found.append(ipaddress.IPv4Interface(addr+'/'+str(bin(int(mask,16)).count('1'))))
    else:
        for item in socket.getaddrinfo(socket.gethostname(),None,socket.AF_INET):
            found.append(ipaddress.IPv4Interface(item[4][0]+'/24'))
    return list(dict.fromkeys(i for i in found if any(i.ip in ipaddress.ip_network(net) for net in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16'))))

# A small standalone QR encoder for the short ASCII LAN URL, versions 2-L and 3-L, mask 0.
def qr(url):
    if len(url) > 53:
        raise ValueError("URL too long")
    size, capacity, parity = (25, 34, 10) if len(url) <= 32 else (29, 55, 15)
    def mul(a,b):
        r=0
        while b:
            if b&1:r^=a
            b>>=1
            a=(a<<1)^(0x11d if a>=128 else 0)
        return r
    poly=[1];root=1
    for _ in range(parity):
        p=poly+[0]
        for j,v in enumerate(poly):p[j+1]^=mul(v,root)
        poly=p;root=mul(root,2)
    bits='0100'+format(len(url),'08b')+''.join(format(x,'08b') for x in url.encode('ascii'))+'0000'
    data=[int(bits[j:j+8],2) for j in range(0,len(bits),8)]
    data+=( [236,17]*28 )[:capacity-len(data)]
    ecc=[0]*parity
    for x in data:
        f=x^ecc[0]
        ecc=[a^mul(f,b) for a,b in zip(ecc[1:]+[0],poly[1:])]
    stream=iter(''.join(format(x,'08b') for x in data+ecc)+'0000000')
    m=[[None]*size for _ in range(size)]
    for i in range(size):m[6][i]=m[i][6]=i%2==0
    for x,y,n in [(3,3,4),(size-4,3,4),(3,size-4,4),(size-7,size-7,2)]:
        for yy in range(max(0,y-n),min(size,y+n+1)):
            for xx in range(max(0,x-n),min(size,x+n+1)):
                k=max(abs(x-xx),abs(y-yy))
                m[yy][xx]=k not in (2,4) if n==4 else k!=1
    for i in range(15):
        bit=(0x77c4>>i)&1
        if i<6:m[i][8]=bit
        elif i<8:m[i+1][8]=bit
        elif i==8:m[8][7]=bit
        else:m[8][14-i]=bit
        if i<8:m[8][size-1-i]=bit
        else:m[size-15+i][8]=bit
    m[size-8][8]=True
    for j,x in enumerate(list(range(size-1,7,-2))+[5,3,1]):
        for y in (range(size) if j%2 else range(size-1,-1,-1)):
            for xx in (x,x-1):
                if m[y][xx] is None:m[y][xx]=int(next(stream))^int((xx+y)%2==0)
    assert next(stream,None) is None
    path=''.join('M%d %dh1v1h-1z'%(x+4,y+4) for y,row in enumerate(m) for x,t in enumerate(row) if t)
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size+8} {size+8}" '
           'shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/>'
           f'<path fill="#123b35" d="{path}"/></svg>')
    return svg.encode()
