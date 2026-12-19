"""从本单的设计源稿提取可编辑样例和原始提示词。"""
from xml.etree import ElementTree
from .storage import ROOT, MEDIA, SOURCES, SAMPLE_IDS, PHOTO_NAMES
from .models import SHOTS, IMAGE, TEXT, model_config

def original(index):
    root=ElementTree.parse(SOURCES[index]).getroot()
    return [node.text for node in root.findall('.//{*}text')]

def example():
    intro=original(0)
    vertical=original(1)
    menu=original(2)
    pages=[
        dict(title=intro[2],sub=intro[3],note=intro[4],tag='武汉过早',photo='p0'),
        dict(title=''.join(vertical[2:5]),sub=''.join(vertical[5:8]),note=vertical[8],tag=vertical[9],photo='p3'),
        dict(title=menu[1],sub='招牌 · 面 / 粉',photo='p1')
    ]
    for i,key in enumerate(SAMPLE_IDS):
        title,sub=original(i+3)[-2:]
        pages.append(dict(title=title,sub=sub,photo=key))
    for page in pages:
        page['tone']='red'
    rows=[dict(name=menu[3],price=menu[4].split()[1],unit='碗')]
    for i in list(range(7,19,2))+[21,23,25,29,31]:
        raw=menu[i].split(' / ')
        rows.append(dict(name=raw[0],price=menu[i+1],unit=raw[1] if len(raw)>1 else ('4个' if 21<=i<=25 else '碗')))
    post=(ROOT/'02_图文/小红书.txt').read_text().strip()
    review=(ROOT/'02_图文/大众点评店家动态.txt').read_text().strip()
    return dict(brand=intro[0],pages=pages,items=rows,confirmed=False,post=post,review=review)

def catalog():
    prompts=(MEDIA/'内置生图提示词.txt').read_text().strip().split('\n\n')[1:]
    return dict(sample=example(), shots=SHOTS, photoNames=PHOTO_NAMES,
                originals=[p.split('\n',1)[1] for p in prompts],
                modelReady=bool(model_config()),textModel=TEXT,imageModel=IMAGE)
