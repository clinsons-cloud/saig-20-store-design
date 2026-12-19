import {escape as esc, layoutNames, tones, kind, render, aspect} from './art.js'
import {icon} from './icons.js'
import {makeFile,download} from './export.js'
import {creator} from './creator.js'

const $ = sel => document.querySelector(sel)
const $$ = sel => [...document.querySelectorAll(sel)]
const clone = value => structuredClone(value)
const fields = [
  [['title','主标题',10],['sub','副标题',14],['note','招呼语',18],['tag','右上角文字',9]],
  [['title','竖排主标题',3],['sub','竖排副标题',3],['note','菜品名称',10],['tag','吃法提示',14]],
  [['title','菜单标题',8],['sub','招牌栏文字',12]],
  [['title','主标题',10],['sub','副标题',24]]
]
const mobile = matchMedia('(max-width:880px)')
const modal=$('#modal'), drawer=$('#drawer')
let config, book, current=0, active='studio', zoom=1, filter='all'
let work={}, dirty=false, previous=[], future=[], timer, generationBusy=false
const page = () => book.pages[current]
const origin = i => config.photos.find(x=>x.id===book.pages[i].photo)?.origin || 'AI 生成'
const currentKind = () => kind(current)
const mount = (node,name) => { node.innerHTML=icon(name) }
const statusText = t => { $('#saveState').textContent=t }
function message(value) {
  clearTimeout(timer)
  $('#toast').textContent=value
  $('#toast').hidden=false
  timer=setTimeout(()=>$('#toast').hidden=true,3500)
}
async function api(path,data,photo=false) {
  const options = data===undefined ? {} : {
    method:'POST',
    headers:photo?{'X-Studio':'20','X-Rights':'owned'}:{'Content-Type':'application/json','X-Studio':'20'},
    body:photo?data:JSON.stringify(data)
  }
  let res
  try { res=await fetch('./api/'+path,options) }
  catch { throw new Error('连接中断，请检查服务和 Wi-Fi') }
  if(res.status===429) throw new Error('操作较频繁，请稍后再试')
  if(res.status===413) throw new Error('请选择 12 MB 以内的图片')
  const result=await res.json()
  if(!res.ok) throw new Error(result.error||'请求失败')
  return result
}
function log(action) {
  api('log',{action}).catch(()=>message('操作已完成，后台日志写入失败'))
}
function dialog(title,html,style='') {
  $('#dialogTitle').textContent=title
  $('#dialogBody').innerHTML=html+'<p class="error" id="dialogError" role="alert"></p>'
  modal.className=style
  if(!modal.open) modal.showModal()
  modal.scrollTop=0
}
function warn(error) {
  const text=error.message || String(error)
  if (modal.open) $('#dialogError').textContent=text
  else message(text)
}
const choice=(action,title,description,glyph='file')=>`<button class="picker" data-choice="${action}">${icon(glyph)}<span>${title}<small>${description}</small></span>${icon('right')}</button>`
const row=(label,control)=>`<div class="row subhead"><h3>${label}</h3>${control}</div>`
async function copyText(value) {
  if(navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(value)
  } else {
    const input=document.createElement('textarea')
    input.value=value
    $('#dialogBody').append(input)
    input.select()
    const copied=document.execCommand('copy')
    input.remove()
    if(!copied) throw new Error('请长按选中并复制')
  }
  $('#copyResult').textContent='已复制'
}
function resize() {
  if (!book || active!=='studio') return
  const area=$('#canvasArea'), css=getComputedStyle(area)
  const maxH=area.clientHeight-parseFloat(css.paddingTop)-parseFloat(css.paddingBottom)
  const maxW=area.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)
  const w=Math.max(80,Math.min(maxW,maxH*aspect(current)))*zoom
  $('#paper').style.width=w+'px'
  $('#paper').style.height=w/aspect(current)+'px'
  $('#fit').textContent=Math.round(zoom*100)+'%'
  $('#less').disabled=zoom<=.5
  $('#more').disabled=zoom>=2.5
}
const readyPhotos=new Set()
function redraw() {
  const id=page().photo
  const previewURL='./thumb/'+id
  const highResURL='./photo/'+id
  const showing=readyPhotos.has(id)
  $('#paper').innerHTML=render(book,current,showing?highResURL:previewURL,origin(current))
  const node=$('#paper image')
  if(!showing) {
    const image=new Image()
    image.src=highResURL
    image.decode().then(()=>{
      readyPhotos.add(id)
      if(node.isConnected) node.setAttributeNS('http://www.w3.org/1999/xlink','href',highResURL)
    }).catch(()=>{if(node.isConnected) message('原图加载失败，请检查服务连接')})
  }
  $('#undo').disabled=!previous.length
  $('#redo').disabled=!future.length
  statusText(dirty?'待保存':work.id?'已保存 · v'+work.version:'')
  $('#feedback').textContent=violation([current])||''
  $('#feedback').className='error'
}
function preview() {
  dialog(layoutNames[current],`<div class="preview">${render(book,current,'./photo/'+page().photo,origin(current),false,'zoom')}</div>`,'previewbox')
}
function snapshot() { return {state:clone(book),index:current} }
function remember() {
  previous.push(snapshot())
  if(previous.length>60) previous.shift()
  future=[]
}
function apply(fn) {
  remember()
  fn()
  dirty=true
  refresh()
}
function undo(from,to) {
  if(!from.length) return
  to.push(snapshot())
  const item=from.pop()
  book=item.state
  current=item.index
  dirty=true
  refresh()
}
function changePage(i) {
  current=i
  zoom=1
  if(drawer.open) drawer.close()
  $('#inspector').scrollTop=0
  refresh()
}
function templates() {
  $('#templates').innerHTML=layoutNames.map((label,i)=>{
    const group=i<2?'poster':kind(i)
    if(filter!=='all' && group!==filter) return ''
    return `<button class="tile ${i===current?'active':''}" data-index="${i}" data-type="${group}" aria-pressed="${i===current}">
      <span class="thumb"><img alt="" src="./thumb/t${i}"></span><strong>${label}</strong></button>`
  }).join('')
  $$('#filters button').forEach(b=>b.classList.toggle('active',b.dataset.filter===filter))
}
function input(key,title,limit,value) {
  return `<label class="field"><span>${title}<small>${value.length} / ${limit}</small></span>
    <input data-field="${key}" aria-label="${title}" maxlength="${limit}" value="${esc(value)}"></label>`
}
function palette() {
  return `<hr>${row('主题配色',`<span class="small">${tones[page().tone][0]}</span>`)}
    <div class="swatches">${Object.entries(tones).map(([key,[name,value]])=>
      `<button title="${name}" aria-label="${name}" aria-pressed="${key===page().tone}" data-tone="${key}" class="tone ${key===page().tone?'active':''}" style="--color:${value}">${key===page().tone?icon('check'):''}</button>`).join('')}</div>`
}
function photoPanel() {
  const choices=config.photoNames.map((name,i)=>({id:'p'+i,name}))
    .concat(config.photos.map((p,i)=>({id:p.id,name:p.origin+' '+(config.photos.length-i)})))
  return `<hr>${row('菜品配图',`<button id="generatePhoto">${icon('spark')}生成配图</button>`)}
    <div class="photos">${choices.map(({name,id})=>
     `<button data-photo="${id}" aria-label="${name}" class="photo ${page().photo===id?'active':''}">
       <img src="./thumb/${id}" loading="lazy" alt="${name}"></button>`).join('')}
     <button class="photo add" id="upload">${icon('plus')}上传</button></div>`
}
function prices() {
  return `<hr>${row('菜品与价格','<button id="extract">粘贴菜单</button>')}
    <p class="note">首项显示在招牌栏。原样例来自旧价牌。</p>
    ${book.items.map((item,index)=>`<div class="price-row">
      <input aria-label="品名 ${index+1}" data-item="${index}" data-key="name" maxlength="12" value="${esc(item.name)}">
      <input aria-label="单价 ${index+1}" inputmode="decimal" data-item="${index}" data-key="price" maxlength="6" value="${esc(item.price)}">
    </div>`).join('')}
    <button id="rows" class="wide border">增减菜品与修改单位</button>
    <label class="checkline"><input id="confirmed" type="checkbox" ${book.confirmed?'checked':''}>我已逐项向门店核实当前价格</label>`
}
function controls() {
  let html=input('brand','门店名称',8,book.brand)
  html+=fields[Math.min(3,current)].map(([key,label,n])=>input(key,label,n,page()[key])).join('')
  if(current===2) html+=prices()
  if(current>=3) html+='<button class="border wide" id="copyDesk">'+icon('edit')+'编辑小红书和点评文案</button>'
  html+=palette()+photoPanel()
  html+=`<button class="border wide" id="original">${icon('image')}查看原版样例</button>`
  $('#controls').innerHTML=html
  $('#generatePhoto').onclick=()=>openCreator('image')
  $('#upload').onclick=importPhoto
  $('#original').onclick=sample
  if(current===2) {
    $('#extract').onclick=()=>openCreator('menu')
    $('#rows').onclick=editRows
    $('#confirmed').onchange=e=>apply(()=>book.confirmed=e.target.checked)
  }
  if(current>=3) $('#copyDesk').onclick=editCopy
}
function refresh() {
  $('#paperTitle').innerHTML=`${layoutNames[current]} <span>${current<2?'A2 · 420 × 594 mm':current===2?'A4 · 210 × 297 mm':'1080 × 1440 px'}</span>`
  $('#pager').hidden=current<3
  $('#counter').textContent=(current-2)+' / 6'
  $('#prev').disabled=current===3
  $('#next').disabled=current===8
  templates()
  controls()
  redraw()
  resize()
}
function sample() {
  const png=current<3?'png':'jpg'
  dialog('原版样例',`<img class="original" src="./sample/${current}/art" alt="${layoutNames[current]}">
    <div class="sheet-actions"><a download="${layoutNames[current]}.${png}" href="./sample/${current}/art">下载原图</a>
    <a download="${layoutNames[current]}.svg" href="./sample/${current}/svg">原始 SVG</a>
    ${current<3?`<a download="${layoutNames[current]}.pdf" href="./sample/${current}/pdf">原版印刷 PDF</a>`:''}</div>`)
}
function editRows() {
  let list=clone(book.items)
  function show() {
    dialog('编辑菜单',`<div class="editrows">${list.map((item,i)=>`<div class="row">
      <input aria-label="菜名 ${i+1}" data-attr="name" data-i="${i}" maxlength="12" value="${esc(item.name)}" placeholder="菜名">
      <input aria-label="价格 ${i+1}" data-attr="price" data-i="${i}" maxlength="6" value="${esc(item.price)}" placeholder="元">
      <input aria-label="单位 ${i+1}" data-attr="unit" data-i="${i}" maxlength="4" value="${esc(item.unit)}" placeholder="单位">
      <button class="icon" data-remove="${i}" aria-label="移除第 ${i+1} 项" ${list.length===1?'disabled':''}>${icon('minus')}</button></div>`).join('')}</div>
      <div class="sheet-actions"><button class="border" id="addRow" ${list.length>=12?'disabled':''}>添加菜品</button><button class="primary" id="useRows">应用菜单</button></div>`,'large')
    $$('.editrows input').forEach(el=>el.oninput=()=>list[el.dataset.i][el.dataset.attr]=el.value)
    $$('[data-remove]').forEach(b=>b.onclick=()=>{list.splice(+b.dataset.remove,1); show()})
    $('#addRow').onclick=()=>{list.push({name:'',unit:'碗',price:''}); show();modal.scrollTop=modal.scrollHeight}
    $('#useRows').onclick=()=>{
      if(invalidMenu(list)) return warn('请核对品名、单价和单位')
      apply(()=>{book.items=list;book.confirmed=false})
      modal.close()
    }
  }
  show()
}
function editCopy() {
  dialog('配套文案',`<label class="field"><span>小红书 · 标题与正文</span><textarea rows="9" id="post" maxlength="1000">${esc(book.post)}</textarea></label>
    <label class="field"><span>大众点评 · 店家动态</span><textarea rows="5" id="review" maxlength="500">${esc(book.review)}</textarea></label>
    <span class="small" id="copyResult"></span><div class="sheet-actions"><button class="border" id="copyPost">复制小红书</button><button class="border" id="copyReview">复制点评</button>
      <button class="primary" id="applyCopy">应用文案</button></div>`,'large')
  $('#copyPost').onclick=()=>copyText($('#post').value).catch(warn)
  $('#copyReview').onclick=()=>copyText($('#review').value).catch(warn)
  $('#applyCopy').onclick=()=>{
    apply(()=>{book.post=$('#post').value;book.review=$('#review').value})
    modal.close()
  }
}
function importPhoto() {
  dialog('使用门店照片',`<p class="note">${config.cloud?'照片保存在云端本浏览器的作品库。请勿上传客户或个人资料。':'照片只存到本店电脑。'}用竖版照片，避免重要内容被裁切。支持 JPG、PNG、WebP，最多 12 MB。</p>
    <label class="checkline"><input type="checkbox" id="rights">我有权使用这张实拍图，已获门店同意，画面不含人物</label>
    <input id="photoInput" type="file" accept="image/jpeg,image/png,image/webp">
    <button class="primary wide" id="applyPhoto">添加并使用</button>`)
  $('#applyPhoto').onclick=async e=>{
    const file=$('#photoInput').files[0]
    if(!file || !$('#rights').checked) return warn('请先确认照片授权并选择文件')
    if(file.size>12*1024*1024) return warn('请使用 12 MB 以内的图片')
    e.target.disabled=true
    try {
      const item=await api('photo',file,true)
      addPhoto(item)
      modal.close()
    } catch(err) {warn(err);e.target.disabled=false}
  }
}
function addPhoto(item) {
  config.photos=[item,...config.photos.filter(p=>p.id!==item.id)]
  apply(()=>page().photo=item.id)
  log('采用配图')
}
function openCreator(mode=currentKind()) {
  creator({$,api,dialog,modal,config,mode,current,book,apply,page,addPhoto,log,warn,
           busy:value=>{generationBusy=value; $('#ai').disabled=value}})
}
function invalidMenu(list) {
  return list.some(row=>!row.name.trim()||!row.unit.trim()||!/^\d{1,3}(\.\d{1,2})?$/.test(row.price))
}
function violation(indices) {
  if (!book.brand.trim()) return '请填写门店名称'
  const values=[book.brand]
  for (const idx of indices) {
    const p=book.pages[idx]
    for (const [key,label] of fields[Math.min(idx,3)]) {
      if(!p[key].trim()) return '请填写'+layoutNames[idx]+'的'+label
      values.push(p[key])
    }
    if(idx===2) {
      if(invalidMenu(book.items)) return '请检查菜单的品名、单位和价格'
      values.push(...book.items.map(r=>r.name+r.unit))
    }
    if(idx>=3) values.push(book.post,book.review)
  }
  const bad=values.join(' ').match(/最正宗|最美味|最好吃|第一|顶级|极品|国家级|绝对|全网最|独家秘方|包治|治愈|降[血压糖脂]|减肥|养胃|抗癌|疗效|治疗|增强免疫|包瘦|根治|明星同款|唯一|百分百|100%/)
  return bad?'请改写「'+bad[0]+'」，避免极限词或功效宣称':''
}
function exportMenu() {
  const isStory=current>=3
  let options=choice('png','下载 PNG',isStory?'当前一张 · 1080 × 1440 像素':'裁切后成品图','download')
    +choice('svg','可编辑 SVG','内嵌配图，可继续调整文字和版式','edit')
  if(isStory) options=choice('zip','打包六张图文','6 张 PNG、小红书和点评文案','layers')+options
  else options+=choice('pdf','印刷 PDF',(current===2?'A4':'A2')+' · 四边各 3 mm 出血 · RGB，请先打样')
  dialog('导出作品',options+'<p class="note">请核对图片授权、菜品和文案，保留 AI 生成标识。'+(current===2&&!book.confirmed?'本版价格尚待门店核实。':'')+'</p><div id="progress" role="status"></div>')
  $$('#dialogBody .picker').forEach(button=>button.onclick=async()=>{
    const format=button.dataset.choice
    const issue=violation(format==='zip'?[3,4,5,6,7,8]:[current])
    if(issue) return warn(issue)
    if(format==='zip' && (!book.post.trim()||!book.review.trim())) return warn('请先填完小红书和点评文案')
    const progress=$('#progress')
    progress.textContent='正在准备文件…'
    $$('#dialogBody .picker').forEach(b=>b.disabled=true)
    $('#closeModal').disabled=true
    try {
      const file=await makeFile(book,current,origin,format,t=>progress.textContent=t)
      const name=format==='zip'?'六张图文':layoutNames[current]
      download(file,book.brand+'_'+name+'.'+format)
      log({png:'导出 PNG',svg:'导出 SVG',zip:'导出六图包',pdf:'导出印刷 PDF'}[format])
      modal.close()
      message('已生成 '+name+'.'+format)
    } catch(e) {
      warn(e)
      progress.textContent=''
      $$('#dialogBody .picker').forEach(b=>b.disabled=false)
    } finally { $('#closeModal').disabled=false }
  })
}
function save() {
  const issue=violation(book.pages.map((_,i)=>i))
  if(issue) return message(issue)
  const defaultTitle=work.label || (book.brand+' · '+page().title)
  dialog('保存作品',input('label','作品名称',45,defaultTitle)+
    `<p class="note">保存当前整套海报、菜单、六张图文和文案。${work.id?'旧版本可在作品库找回。':''}</p>
    <div class="sheet-actions">${work.id?'<button class="border" id="asNew">另存为新作品</button>':''}
    <button id="confirmSave" class="primary">${work.id?'保存新版本':'确认保存'}</button></div>`)
  const write=async fresh=>{
    const label=$('#dialogBody input').value.trim()
    if(!label) return warn('请输入作品名称')
    $$('.sheet-actions button').forEach(b=>b.disabled=true)
    try {
      work=await api('works',{id:fresh?null:work.id, version:fresh?0:work.version, book, page:current,label})
      dirty=false
      redraw()
      modal.close()
      message('已保存至作品库 · v'+work.version)
    } catch(e) {
      warn(e)
      $$('.sheet-actions button').forEach(b=>b.disabled=false)
    }
  }
  $('#confirmSave').onclick=()=>write(!work.id)
  if(work.id) $('#asNew').onclick=()=>write(true)
}
function leaveDraft(title,action) {
  if(!dirty) return action()
  dialog(title,'<p>有修改尚未保存。继续会丢弃当前改动。</p><div class="sheet-actions"><button class="border" id="stay">返回编辑</button><button class="primary" id="discard">丢弃改动并继续</button></div>')
  $('#stay').onclick=()=>modal.close()
  $('#discard').onclick=()=>{modal.close();action()}
}
function reset() {
  leaveDraft('还原整套样例',()=>{
    book=clone(config.sample)
    work={}
    dirty=false
    previous=[]
    future=[]
    changePage(current)
  })
}
async function library() {
  const works=await api('works')
  $('#library').innerHTML=`<div class="row"><h1>作品库</h1><button class="primary" id="new">${icon('plus')}从样例新建</button></div>`+
    (works.length?`<div class="collection">${works.map(w=>`<article class="work">
      <button class="mini" data-open="${w.id}" aria-label="打开${esc(w.label)}">${render(w.preview,w.page,'./thumb/'+w.photo,w.origin,false,w.id)}</button>
      <div><h3>${esc(w.label)}</h3><small>${w.created}</small>
      <div class="row"><button class="link" data-versions="${w.id}">版本 ${w.version}</button>
      <button class="tint" data-open="${w.id}">编辑</button></div></div></article>`).join('')}</div>`:
      '<p class="box">在创作台保存作品后，就可以在这里继续编辑和查看历史版本。</p>')
  $('#new').onclick=()=>leaveDraft('新建作品',()=>{
    dirty=false
    reset()
    navigate('studio')
    changePage(0)
  })
  async function load(w,version) {
    leaveDraft('打开作品',async()=>{
      try {
        const result=await api('work/'+w.id+'/'+version)
        config.photos=(await api('studio')).photos
        work={id:w.id,label:result.label,version:result.version}
        book=result.book
        dirty=result.version!==result.loaded
        previous=[]
        future=[]
        filter='all'
        await navigate('studio')
        changePage(result.page)
        if(dirty) message('正在查看 v'+version+'，保存后会生成新版本')
      } catch(e) {warn(e)}
    })
  }
  $$('[data-open]').forEach(b=>b.onclick=()=>{
    const w=works.find(item=>item.id===b.dataset.open)
    load(w,w.version)
  })
  $$('[data-versions]').forEach(b=>b.onclick=()=>{
    const w=works.find(item=>item.id===b.dataset.versions)
    dialog('历史版本',Array.from({length:w.version},(_,i)=>choice(w.version-i,'版本 '+(w.version-i),i?'打开旧版本，可另存或生成新版本':'最新保存','layers')).join(''))
    $$('#dialogBody .picker').forEach(btn=>btn.onclick=()=>{modal.close();load(w,+btn.dataset.choice)})
  })
}
async function admin() {
  const stats=await api('admin')
  $('#admin').innerHTML=`<div class="row"><h1>管理后台</h1><button class="border" id="reload">${icon('refresh')}刷新</button></div>
    <div class="metrics">${['作品','保存版本','新增配图'].map((title,i)=>`<div class="box"><small>${title}</small><b>${stats.counts[i]}</b></div>`).join('')}</div>
    <div class="box"><h3>服务状态</h3><p class="note"><b class="good">SQLite 已连接</b>　·　版本 ${esc(stats.version)}　·　${config.cloud?'云端演示 · 仅显示此浏览器的记录':stats.lan?'已开启同网配对服务':'仅本机使用'}　·　${config.modelReady?(stats.busy?'正在生成':'赛事模型已配置'):'未配置赛事密钥'}</p>
    <p>文案　${esc(config.textModel)}　　配图　${esc(config.imageModel)}</p></div>
    <div class="box"><h3>近期操作</h3>${stats.events.map(e=>`<div class="record"><span>${esc(e.created)}</span><b>${esc(e.action)}</b><span>${esc(e.result)}</span></div>`).join('')}</div>`
  $('#reload').onclick=()=>admin().catch(warn)
}
async function navigate(target) {
  active=target
  $$('main').forEach(el=>el.hidden=el.id!==active)
  $$('nav button').forEach(b=>b.classList.toggle('active',b.dataset.page===active))
  $('.actions').hidden=target!=='studio'
  if(active==='studio') resize()
  else if(active==='library') await library()
  else await admin()
}
function connect() {
  dialog('手机使用',`<p>在可信的同一 Wi-Fi 下，手机扫码后可以查看、生成和保存本店作品。</p>
    <p class="note">开启后本机通过局域网 HTTP 提供服务。配对码 3 分钟内可用一次，手机会话最长 8 小时。</p>
    <div id="code"></div><div class="sheet-actions"><button id="disconnect" class="border">关闭手机访问</button><button class="primary" id="activate">显示配对码</button></div>`)
  $('#activate').onclick=async()=>{
    try {
      const info=await api('activate',{})
      $('#code').innerHTML=`<img alt="手机配对码" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(info.qr)}"><p>用系统相机扫码，在浏览器打开</p>`
      $('#activate').textContent='更换配对码'
    } catch(e){warn(e)}
  }
  $('#disconnect').onclick=async()=>{
    try {await api('revoke',{}); modal.close(); message('已关闭局域网访问，所有手机已退出')}
    catch(e) {warn(e)}
  }
}
function showPanel(id) {
  $('#slot').append($(id))
  drawer.showModal()
  drawer.scrollTop=0
}
function bind() {
  $('#templates').onclick=e=>{
    const tile=e.target.closest('[data-index]')
    if(tile) changePage(+tile.dataset.index)
  }
  $('#filters').onclick=e=>{
    if(!e.target.dataset.filter) return
    filter=e.target.dataset.filter
    templates()
  }
  $('#controls').onclick=e=>{
    const btn=e.target.closest('button')
    if(!btn) return
    if(btn.dataset.tone) apply(()=>page().tone=btn.dataset.tone)
    if(btn.dataset.photo) apply(()=>page().photo=btn.dataset.photo)
  }
  $('#controls').oninput=e=>{
    const el=e.target
    const key=el.dataset.field
    if(!key && !el.dataset.key) return
    remember()
    dirty=true
    if(key) {
      if(key==='brand') book.brand=el.value
      else page()[key]=el.value
      el.previousElementSibling.querySelector('small').textContent=el.value.length+' / '+el.maxLength
    } else {
      book.items[el.dataset.item][el.dataset.key]=el.value
      book.confirmed=false
      $('#confirmed').checked=false
    }
    redraw()
  }
  $('#undo').onclick=()=>undo(previous,future)
  $('#redo').onclick=()=>undo(future,previous)
  $('#prev').onclick=()=>changePage(current-1)
  $('#next').onclick=()=>changePage(current+1)
  $('#enlarge').onclick=preview
  $('#paper').onclick=preview
  $('#more').onclick=()=>{zoom=Math.min(2.5,zoom+.25);resize()}
  $('#less').onclick=()=>{zoom=Math.max(.5,zoom-.25);resize()}
  $('#actual').onclick=$('#fit').onclick=()=>{zoom=1;resize()}
  $('#reset').onclick=reset
  $('#ai').onclick=()=>openCreator()
  $('#connect').hidden=!config.local
  $('#connect').onclick=connect
  $('#closeModal').onclick=()=>modal.close()
  modal.oncancel=e=>{if(generationBusy || $('#closeModal').disabled) e.preventDefault()}
  $('#closeDrawer').onclick=()=>drawer.close()
  drawer.onclose=()=>{
    const panel=$('#slot .panel')
    if(!panel) return
    if(panel.id==='shelf') $('#studio').prepend(panel)
    else $('#stage').after(panel)
    resize()
  }
  $('#showTemplates').onclick=()=>showPanel('#shelf')
  $('#showEdit').onclick=()=>showPanel('#inspector')
  $('#mobileNav').onclick=()=>{
    dialog('更多菜单',choice('studio','创作台','编辑海报、菜单和图文','layout')+
      choice('library','作品库','找回作品和历史版本','folder')+choice('admin','管理后台','查看服务状态与操作记录','chart')+
      (config.local?choice('pair','手机使用','同网扫码配对','phone'):''))
    $$('#dialogBody .picker').forEach(b=>b.onclick=()=>{
      const target=b.dataset.choice
      modal.close()
      if(target==='pair') connect()
      else navigate(target).catch(warn)
    })
  }
  mobile.onchange=()=>{if(drawer.open) drawer.close()}
  $$('[data-action]').forEach(b=>b.onclick=b.dataset.action==='save'?save:exportMenu)
  $$('nav button').forEach(b=>b.onclick=()=>navigate(b.dataset.page).catch(warn))
  new ResizeObserver(resize).observe($('#canvasArea'))
  window.addEventListener('beforeunload',e=>{if(dirty) {e.preventDefault();e.returnValue=''}})
}
function theme(dark) {
  document.documentElement.classList.toggle('dark',dark)
  mount($('#theme'),dark?'sun':'moon')
  localStorage.setItem('studio-theme',dark?'dark':'light')
}
async function start() {
  $$('[data-icon]').forEach(n=>n.insertAdjacentHTML('afterbegin',icon(n.dataset.icon)))
  theme(localStorage.getItem('studio-theme')==='dark')
  $('#theme').onclick=()=>theme(!document.documentElement.classList.contains('dark'))
  if(location.pathname==='/' && location.hash.length>1) {
    const code=location.hash.slice(1)
    history.replaceState(null,'','/')
    await api('pair',{code})
  }
  config=await api('studio')
  book=clone(config.sample)
  bind()
  refresh()
}
start().catch(error=>{
  $('#studio').innerHTML=`<div class="box"><h2>连接提示</h2><p>${esc(error.message)}</p><button class="border" id="retry">重试</button></div>`
  $('#retry').onclick=()=>location.reload()
})
