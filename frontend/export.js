import {render,size,aspect} from './art.js'

const encoded = new TextEncoder()
const bytes = text => encoded.encode(text)
const buffer = async file => new Uint8Array(await file.arrayBuffer())
function dataURI(blob) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(reader.result)
    reader.onerror=()=>reject(new Error('无法读取配图'))
    reader.readAsDataURL(blob)
  })
}
async function source(book,i,origin,bleed) {
  const res=await fetch('./photo/'+book.pages[i].photo)
  if (!res.ok) throw new Error('照片读取失败，请检查设备连接')
  const encodedImage=await dataURI(await res.blob())
  return render(book,i,encodedImage,origin,bleed)
}
async function raster(svg,width,height,type='image/png') {
  const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'}))
  try {
    const image=new Image()
    image.src=url
    await image.decode()
    const canvas=document.createElement('canvas')
    canvas.width=width
    canvas.height=height
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='#fff'
    ctx.fillRect(0,0,width,height)
    ctx.drawImage(image,0,0,width,height)
    const file=await new Promise(resolve=>canvas.toBlob(resolve,type,.97))
    canvas.width=canvas.height=1
    if (!file) throw new Error('图片导出失败，请在桌面浏览器重试')
    return file
  } finally {
    URL.revokeObjectURL(url)
  }
}

// 单页 RGB PDF。画布包含每侧 3 mm 出血，裁切以 TrimBox 为准。
async function printFile(svg,i) {
  const [mmW,mmH]=size(i)
  const width=i===2?2160:3060, height=Math.round(width*mmH/mmW)
  const picture=await raster(svg,width,height,'image/jpeg')
  const pt=n=>(n*72/25.4).toFixed(5)
  const w=pt(mmW), h=pt(mmH), b=pt(3)
  const draw=`q ${w} 0 0 ${h} 0 0 cm /Art Do Q\n`
  const objects=[
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Count 1 /Kids [3 0 R] >>'],
    [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /BleedBox [0 0 ${w} ${h}] /TrimBox [${b} ${b} ${pt(mmW-3)} ${pt(mmH-3)}] /Resources << /XObject << /Art 4 0 R >> >> /Contents 5 0 R >>`],
    [`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${picture.size} >>\nstream\n`,picture,'\nendstream'],
    [`<< /Length ${bytes(draw).length} >>\nstream\n${draw}endstream`]
  ]
  const chunks=[new Blob(['%PDF-1.5\n%âãÏÓ\n'])]
  let cursor=chunks[0].size
  let xref='xref\n0 6\n0000000000 65535 f \n'
  objects.forEach((parts,k)=>{
    xref+=String(cursor).padStart(10,'0')+' 00000 n \n'
    const obj=new Blob([`${k+1} 0 obj\n`,...parts,'\nendobj\n'])
    cursor+=obj.size
    chunks.push(obj)
  })
  chunks.push(xref,`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${cursor}\n%%EOF\n`)
  return new Blob(chunks,{type:'application/pdf'})
}

// PNG 已压缩，ZIP 只封装文件。UTF-8 文件名可在手机文件管理器解压。
const table=Uint32Array.from({length:256},(_,n)=>{
  for(let i=0;i<8;i++) n=(n>>>1)^((n&1)?0xedb88320:0)
  return n
})
function crc32(data) {
  let n=0xffffffff
  for (const byte of data) n=table[(n^byte)&255]^(n>>>8)
  return (n^0xffffffff)>>>0
}
function u16(n) { return Uint8Array.of(n,n>>>8) }
function u32(n) { return Uint8Array.of(n,n>>>8,n>>>16,n>>>24) }
async function pack(files) {
  const parts=[], index=[]
  let pos=0
  const now=new Date()
  const time=(now.getHours()<<11)+(now.getMinutes()<<5)+(now.getSeconds()>>1)
  const date=((now.getFullYear()-1980)<<9)+((now.getMonth()+1)<<5)+now.getDate()
  for(const [name,file] of files) {
    const data=await buffer(file), title=bytes(name)
    const common=[u16(20),u16(2048),u16(0),u16(time),u16(date),u32(crc32(data)),u32(file.size),u32(file.size),u16(title.length),u16(0)]
    const part=new Blob([u32(0x04034b50),...common,title,data])
    index.push(u32(0x02014b50),u16(20),...common,u16(0),u16(0),u16(0),u32(0),u32(pos),title)
    parts.push(part)
    pos+=part.size
  }
  const directory=new Blob(index)
  return new Blob([...parts,directory,u32(0x06054b50),u32(0),u16(files.length),u16(files.length),u32(directory.size),u32(pos),u16(0)],{type:'application/zip'})
}
export async function makeFile(book,i,origin,format,onProgress) {
  if(format==='zip') {
    const files=[]
    for(let j=3;j<9;j++) {
      onProgress('正在导出第 '+(j-2)+' 张，共 6 张')
      const svg=await source(book,j,origin(j),false)
      files.push(['0'+(j-2)+'.png',await raster(svg,1080,1440)])
    }
    for(const [key,name] of [['post','小红书'],['review','大众点评']]) {
      const text=book[key].trim()
      const disclosure=book.pages.slice(3).some((_,k)=>origin(k+3)!=='自有照片')&&!/AI\s*生成/.test(text)
        ? '\n配图含 AI 生成示意，请以门店实际出品为准。' : ''
      files.push([name+'.txt',new Blob([text,disclosure])])
    }
    return pack(files)
  }
  const svg=await source(book,i,origin(i),format!=='png')
  if(format==='svg') return new Blob([svg],{type:'image/svg+xml;charset=utf-8'})
  if(format==='pdf') return printFile(svg,i)
  const width=i===2?1680:i<2?2160:1080
  return raster(svg,width,Math.round(width/aspect(i)))
}
export function download(file,name) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(file)
  a.download=name.replace(/[\\/:*?"<>|]/g,'_')
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
