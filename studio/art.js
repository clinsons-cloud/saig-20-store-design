export const layoutNames = ['门口招牌','取餐提示','过早菜单','图文封面','鱼籽特写','翻拌','挑面','最后一口','明早一起']
export const tones = {
  red:['陶朱红','#b5180e','#fff0ce','#ffcb37','#1b3261'],
  gold:['琥珀黄','#a54609','#ffdf80','#ffdc6b','#62300c'],
  jade:['竹叶青','#155448','#fff6dd','#ffe476','#185244'],
  blue:['瓷碗蓝','#19376a','#f9f2de','#ffc858','#1b3261'],
  plum:['梅子紫','#692c50','#fceada','#ffda84','#59253e']
}
export const escape = str => String(str).replace(/[&<>"']/g, c => (
  {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;'}[c]))
export const kind = i => ['poster','vertical','menu'][i] || 'story'
export const size = i => i === 2 ? [216,303] : i < 2 ? [426,600] : [1080,1440]
export const aspect = i => i < 3 ? 210/297 : 3/4
const ruler = document.createElement('canvas').getContext('2d')

function text(x,y,str,pt,fill,maxWidth,stroke=0,font='PingFang SC',anchor='start',space=0) {
  if (!str) return ''
  const family = font + ', Microsoft YaHei, sans-serif'
  ruler.font = `900 ${pt}px ${family}`
  const width = ruler.measureText(str).width + space * str.length
  const scaled = Math.min(pt, pt * maxWidth / Math.max(1,width))
  return `<text x="${x}" y="${y}" font-family="${family}" font-size="${scaled}" font-weight="900" text-anchor="${anchor}" letter-spacing="${space}" fill="${fill}" stroke="${fill}" stroke-width="${stroke*scaled/pt}" stroke-linejoin="round">${escape(str)}</text>`
}
function block(x,y,w,h,c,r=0) {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"/>`
}
function brand(label,x,y,c) {
  return `<g transform="translate(${x} ${y})" fill="${c}"><path d="M0 32H94Q86 67 47 67Q8 67 0 32M27 71H67V78H27Z"/><circle cx="22" cy="19" r="10"/><circle cx="46" cy="11" r="13"/><circle cx="73" cy="17" r="11"/></g>`
    + text(x+108,y+64,label,61,c,395,2,'Songti SC')
}
function menu(book,p,photo,accent,cream,gold,ink) {
  const first = book.items[0]
  const ref = book.confirmed ? '' : '参考价  '
  let out = brand(book.brand,64,56,accent)
    + text(1010,119,p.title,58,accent,440,2,'Songti SC','end')
    + block(64,160,952,6,accent)
    + photo(64,198,258,344) + block(322,198,694,344,accent)
    + text(365,282,p.sub,37,gold,600,1)
    + text(360,399,first.name,106,cream,615,4)
    + text(365,487,ref+first.price+' 元 / '+first.unit,46,gold,595,1)
    + block(64,581,952,72,ink)
    + text(85,631,'过早 · 点单',37,cream,460,1)
    + text(994,631,ref+'元 / 单位',32,cream,330,0,'PingFang SC','end')
  const others = book.items.slice(1)
  if (others.length <= 6) {
    others.forEach((item,i) => {
      const y=746+i*98
      out+=text(78,y,item.name,46,'#32190d',610,1)
        + text(998,y,item.price+' / '+item.unit,42,accent,278,1,'PingFang SC','end')
        + block(76,y+28,925,2,'#dfcaaa')
    })
  } else {
    others.forEach((item,i) => {
      const x=73+i%2*493, y=736+Math.floor(i/2)*96
      out+=text(x,y,item.name,37,'#32190d',296,1)
        + text(x+445,y,item.price+'/'+item.unit,33,accent,139,1,'PingFang SC','end')
        + block(x,y+28,443,2,'#dfcaaa')
    })
  }
  out+=block(64,1282,952,5,accent)
    + text(69,1355,book.confirmed?'品项与价格以门店当日公示为准':'参考价格 · 现价待门店核实',40,accent,920,1)
    + text(69,1410,book.confirmed?'欢迎光临':'样例源自旧价牌，调整后请逐项核价',30,'#32190d',700)
  return out
}

// A single composition drives the preview, PNG, print and editable source.
export function render(book,i,photoUrl,origin,bleed=false,uid='') {
  const p=book.pages[i]
  const [w,h]=size(i)
  const [tone,accent,cream,gold,ink]=tones[p.tone]
  const height=1080*h/w
  const pad=bleed || i>2 ? 0 : 1080*3/w
  const frame=`${pad} ${pad} ${1080-2*pad} ${height-2*pad}`
  const dimensions=i<3 && bleed ? `width="${w}mm" height="${h}mm"` : `width="1080" height="${Math.round(1080/aspect(i))}"`
  const photo=(x,y,width,pixels)=>`<image x="${x}" y="${y}" width="${width}" height="${pixels}" preserveAspectRatio="xMidYMid slice" xlink:href="${escape(photoUrl)}"/>`
  let s=block(0,0,1080,height,cream)
  if (i===0) {
    s+=photo(0,height-1440,1080,1440)+block(0,0,1080,367,cream)
      +brand(book.brand,56,45,accent)
      +text(1016,104,p.tag,44,accent,420,1,'PingFang SC','end',8)
      +text(538,315,p.title,196,accent,982,9,'PingFang SC','middle')
      +`<rect x="0" y="367" width="1080" height="256" fill="url(#fade)"/>`
      +text(62,444,p.sub,58,gold,730,2)
      +text(65,502,p.note,38,'#fff6df',730,1,'PingFang SC','start',4)
  } else if (i===1) {
    s+=photo(-60,0,1140,height)
      +`<rect width="100%" height="100%" fill="url(#side)"/>`
      +brand(book.brand,60,55,cream)+text(1009,114,'武汉过早',47,gold,390,2,'PingFang SC','end')
    Array.from(p.title).forEach((t,n)=>s+=text(52,393+235*n,t,222,cream,237,10,'Songti SC'))
    s+=block(329,221,101,545,gold,51)
    Array.from(p.sub).forEach((t,n)=>s+=text(340,364+143*n,t,79,accent,80,4))
    s+=text(74,1040,p.note,68,gold,540,3)+text(77,1104,p.tag,37,cream,518,1)
  } else if (i===2) {
    s+=menu(book,p,photo,accent,cream,gold,ink)
  } else {
    const light=[5,7,8].includes(i)
    const color=light?accent:cream
    s+=photo(0,0,1080,1440)
    if (light || i===6 || p.tone!=='red') s+=block(0,0,1080,301,light?cream:accent)
    else s+='<rect width="1080" height="480" fill="url(#fade)"/>'
    s+=brand(book.brand,48,30,color)
      +text(1022,89,'0'+(i-2)+' / 06',41,color,230,1,'Arial','end')
      +text(47,215,p.title,i===3?115:106,color,978,5)
      +text(54,274,p.sub,46,light?ink:gold,974,1)
  }
  // Original photos already contain a disclosure. New AI photos get independent vector labels.
  if ((origin!=='自有照片' && (!/^p[0-5]$/.test(p.photo) || i===2))) {
    s+=block(836,height-105,193,61,'#31180f',28)+text(932,height-62,'AI 生成',36,'#fff7e0',156,1,'PingFang SC','middle')
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${dimensions} viewBox="${frame}" aria-label="${escape(p.title)}">
    <defs>
      <linearGradient id="fade${uid}" x2="0" y2="1"><stop stop-color="#450500" stop-opacity=".54"/><stop offset="1" stop-color="#450500" stop-opacity="0"/></linearGradient>
      <linearGradient id="side${uid}"><stop stop-color="${p.tone==='red'?'#430500':accent}" stop-opacity=".78"/><stop offset=".64" stop-color="#410000" stop-opacity="0"/></linearGradient>
    </defs>${s.replaceAll('fill="url(#fade)"','fill="url(#fade'+uid+')"').replaceAll('fill="url(#side)"','fill="url(#side'+uid+')"')}</svg>`
}
