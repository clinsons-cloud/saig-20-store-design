import {escape as esc} from './art.js'
import {icon} from './icons.js'

function parseMenu(raw) {
  const rows=raw.trim().split(/\n/).filter(s=>s.trim()).map((line,i)=>{
    // 先识别完整的金额，再校验范围，避免将超长数字或负号吞进菜名。
    const found=line.trim().match(/^(.*?)([\d.]+)\s*元?\s*(?:[\/／每]\s*)?(\d{0,2}[个碗杯盘份笼串块瓶袋只斤])$/)
    const name=found?.[1].replace(/\s*[，,:：]?\s*[¥￥]?\s*$/,'').trim() || ''
    if(!name || name.length>12 || /[+\-−－.¥￥]$/.test(name) || !/^\d{1,3}(?:\.\d{1,2})?$/.test(found[2]))
      throw new Error('请核对第 '+(i+1)+' 行的品名、价格和单位')
    return {name,price:found[2],unit:found[3]}
  })
  if(!rows.length || rows.length>12) throw new Error('请提供 1 至 12 行菜品')
  return {items:rows}
}

export function creator(ctx) {
  const {$,api,dialog,modal,config,mode,current,book,apply,page,addPhoto,log,warn,busy}=ctx
  const image=mode==='image', menu=mode==='menu', story=mode==='story'
  const title=image?'生成菜品图':menu?'提取菜单':story?'生成六张图文文案':'生成海报文案'
  const subject=mode==='poster'?page().title:current===1?page().note:book.items[0].name
  const initial=menu?book.items.map(item=>item.name+' '+item.price+'元/'+item.unit).join('\n'):
    image?'':book.brand+'，武汉街头过早。突出招牌菜的口感，邀请街坊来吃。'
  const shot=Math.max(0,config.photoNames.findIndex((_,i)=>page().photo==='p'+i))
  const state=config.modelReady?'':'服务端尚未配置赛事模型，可继续手工编辑和使用原图。'
  dialog(title,`
    ${menu?'':`<label class="field"><span>主推菜品</span><input id="dish" value="${esc(subject)}" maxlength="32"></label>`}
    ${image?`<label class="field"><span>镜头</span><select id="shot">${config.photoNames.map((label,i)=>`<option value="${i}" ${shot===i?'selected':''}>${label}</option>`).join('')}</select></label>
      <div class="shotref"><img id="reference" alt="原版镜头示例"><p id="direction"></p></div>
      <details><summary>查看原图提示词</summary><p class="note" id="originalPrompt"></p></details>`:''}
    <label class="field"><span>${menu?'每行一项，例　鱼籽炸酱面 17元/碗':image?'画面补充要求（选填）':'粘贴现有文案或描述菜品特色'}</span>
    <textarea id="brief" maxlength="1500" rows="${menu?8:3}" placeholder="${image?'例如，阳光穿过窗棂，红色桌面，突出鱼籽质感':'写下门店素材'}">${esc(initial)}</textarea></label>
    <p class="note">${esc(state) || (image?'使用赛事配图额度 1 张。只发送文字，生成后可预览并换图。':menu?'直接提取在本机运行。AI 提取会把上方文字发送给赛事模型。':'只把上方文字发送给赛事模型。应用前请核对菜品信息。')}</p>
    <div class="sheet-actions">${menu?'<button id="local" class="border">直接提取</button>':''}
      <button id="generate" class="primary" ${config.modelReady?'':'disabled'}>${icon('spark')}${image?'生成一张':menu?'AI 提取':story?'生成六张文案':'生成文案'}</button>
    </div><div id="result" aria-live="polite"></div>`)
  if(image) {
    const choose=()=>{
      const idx=+$('#shot').value
      $('#direction').textContent=config.shots[idx]
      $('#reference').src='./thumb/p'+idx
      $('#originalPrompt').textContent=config.originals[idx]
    }
    $('#shot').onchange=choose
    choose()
  }
  async function generate(local) {
    const result=$('#result')
    const brief=$('#brief').value.trim()
    const dish=menu?book.items[0].name:$('#dish').value.trim()
    if(!dish || (!image && !brief)) return warn('请先填写菜品和素材')
    $('#dialogError').textContent=''
    busy(true)
    $('#generate').disabled=true
    $('#closeModal').disabled=true
    if(menu) $('#local').disabled=true
    result.innerHTML='<p class="note wait">正在处理，请稍候…</p>'
    modal.scrollTop=modal.scrollHeight
    try {
      const value=local ? parseMenu(brief) : await api('generate',{kind:mode,brief,dish,shot:image?+$('#shot').value:0})
      let show
      if(image) show=`<img class="original" alt="生成结果" src="./photo/${value.id}"><p class="note">AI 生成 · 图片已入库，请核对实物外观</p>`
      else {
        let text
        if(menu) text=value.items.map(r=>r.name+'　'+r.price+'元/'+r.unit).join('\n')
        else if(story) text=value.cards.map(c=>c.title+'　'+c.sub).join('\n')+'\n\n'+value.post+'\n\n'+value.review
        else text=[value.title,value.sub,value.note,value.tag].filter(Boolean).join('\n')
        show=`<p class="proposal">${esc(text)}</p>`
      }
      result.innerHTML=show+`<button id="adopt" class="primary wide">${image?'使用这张图':menu?'使用这份菜单':story?'应用到六张图文':'应用到海报'}</button>`
      $('#adopt').onclick=()=>{
        if(image) addPhoto(value)
        else {
          apply(()=>{
            if(menu) {book.items=value.items;book.confirmed=false}
            else if(story) {
              value.cards.forEach((c,i)=>Object.assign(book.pages[i+3],c))
              book.post=value.post
              book.review=value.review
            } else Object.assign(page(),value)
          })
          log(menu?'提取菜单':'应用文案')
        }
        modal.close()
      }
    } catch(e) {
      result.textContent=''
      warn(e)
    } finally {
      busy(false)
      $('#generate').disabled=!config.modelReady
      $('#closeModal').disabled=false
      if(menu) $('#local').disabled=false
      modal.scrollTop=modal.scrollHeight
    }
  }
  if(menu) $('#local').onclick=()=>generate(true)
  $('#generate').onclick=()=>generate(false)
}
