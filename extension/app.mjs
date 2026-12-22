import {parse, normalize, measure, uniqueNames, summary, layouts, maxBytes, maxJson, foreground, check, richParts} from './model.mjs'
import {inEditor} from './editor.mjs'
import {transfer} from './flow.mjs'
import {example, samples, promptText} from './sample.mjs'

const $ = id=>document.getElementById(id)
const node = (tag, text, cls)=>{
  const el=document.createElement(tag)
  if(text!==undefined) el.textContent=text
  if(cls) el.className=cls
  return el
}
const btn = (label, action, cls)=>{
  const b=node('button',label,cls)
  b.onclick=action
  return b
}
const binding = globalThis.chrome?.scripting?.executeScript && globalThis.chrome?.runtime?.id && location.href.startsWith(chrome.runtime.getURL(''))
  ? /^#(\d+)\/([0-9a-f]{32})$/i.exec(location.hash) : null
const project = binding?.[2]
const tabId = Number(binding?.[1])
const docName = ()=>'…'+project?.slice(-8)
let plan, inspected, documentId, running=false, stopping=false, done=false, checking=false, loading=false
const assets=new Map()
const notice=(s,bad=false)=>{$('status').textContent=s; $('status').classList.toggle('problem',bad)}
const errors=s=>{$('issues').textContent=s}
const missing=()=>plan?uniqueNames(plan).filter(n=>!assets.has(n)):[]
function controls(){
  const busy=running||checking||loading
  for (const id of ['pick','paste','demo','edit','probe','files']) $(id).disabled=busy
  $('save').disabled=!plan || busy
  $('send').disabled=!plan || !!missing().length || !inspected || busy || done
  $('stop').hidden=!running
  $('stop').disabled=stopping
  $('back').hidden=!binding||running
  $('edit').hidden=!plan
  $('probe').hidden=!binding||done
  $('probe').textContent=checking?'Проверяю…':inspected?'Проверить ещё раз':'Проверить черновик'
  $('send').hidden=!binding
}
function release(){
  for (const v of assets.values()) if(v.url.startsWith('blob:')) URL.revokeObjectURL(v.url)
  assets.clear()
}
function pic(name) {
  const item=assets.get(name)
  if(!item) return node('div', 'Нужен файл «'+name+'»', 'missing')
  const im=node('img'); im.src=item.url; im.alt=name; im.title=name
  return im
}
function copyButton(value, label) {
  const b=btn(label,async()=>{
    try {
      await navigator.clipboard.writeText(value)
      b.textContent='Скопировано'
      setTimeout(()=>{b.textContent=label},1800)
    } catch {
      modal({title:label,text:'Нажмите Ctrl+C или ⌘C, чтобы скопировать выделенное.',raw:value,
        readOnly:true,action:'Готово',accept:()=>true})
    }
  },'copy')
  return b
}
function richNode(text){
  const out=node('div',undefined,'rich')
  let current=out
  for(const [i,p] of richParts(text).parts.entries()){
    if(!(i%2))current.append(document.createTextNode(p))
    else if(p.startsWith('</'))current=current.parentNode
    else{
      const child=node(p.slice(1,-1))
      current.append(child)
      if(p!=='<br>')current=child
    }
  }
  return out
}
function showDemo(){
  if(loading||running||checking) return
  release()
  plan=normalize(example)
  for(const [name,url] of Object.entries(samples)) assets.set(name,{url,mime:'image/png'})
  render()
}
function render(){
  const paper=$('paper'), nav=document.querySelector('nav')
  nav.replaceChildren();paper.replaceChildren()
  $('outline').hidden=!plan
  paper.classList.toggle('empty',!plan)
  errors('')
  controls()
  if(!plan){
    const sample=btn('',showDemo,'sample')
    const im=node('img');im.src=samples['field.png'];im.alt='Три стрелки на синем фоне'
    sample.append(im,node('span','Посмотреть пример · Ярмарка «Поле» →'))
    paper.append(node('h1','Соберите лонгрид из материалов проекта'),
      node('p','Передайте агенту промпт и материалы. Откройте его ответ здесь, чтобы проверить тексты, подписи и порядок изображений.'),sample)
    if(assets.size) errors('Файлов выбрано — '+assets.size+'. Добавьте JSON.')
    return
  }
  const absent=missing()
  if(absent.length) errors('Добавьте файлы\n'+absent.join('\n'))
  const s=summary(plan)
  const meta=node('div',undefined,'meta')
  meta.append(node('span','Блоков — '+s.count),node('span','Файлов — '+(s.files-absent.length)+' из '+s.files),node('span','Пунктов меню — '+s.anchors))
  paper.append(node('small','Локальное превью · Название в HSE укажите вручную'),node('h1',plan.title),meta)
  plan.blocks.forEach((b,i)=>{
    const part=node('section',undefined,'block')
    const n=String(i+1).padStart(2,'0')
    const label=b.format==='html'?'Текст · HTML':layouts[b.type].label
    const l=btn('',()=>{
      part.scrollIntoView({block:'start'})
      nav.querySelector('.selected')?.classList.remove('selected')
      l.classList.add('selected')
    })
    l.append(node('span',n),document.createTextNode(b.anchor||label))
    l.title=b.anchor||label;nav.append(l)
    const heading=node('div',undefined,'block-info')
    heading.append(node('small',n+'　'+label+(b.anchor?'　·　'+b.anchor:'')))
    if(b.text) heading.append(copyButton(b.format==='html'?richParts(b.text).plain:b.text,'Копировать текст'))
    else if(b.caption) heading.append(copyButton(b.caption,'Копировать подпись'))
    part.append(heading)
    if(b.type==='heading'){
      const h=node('h3',b.text);h.style.backgroundColor=b.color;h.style.color=foreground(b.color);part.append(h)
    }else if(b.type==='text') part.append(b.format==='html'?richNode(b.text):node('p',b.text))
    else if(b.type==='slider'){
      const view=node('div'), ctl=node('div',undefined,'frame'), pos=node('span')
      let j=0
      function slide(step){
        j=(j+step+b.files.length)%b.files.length
        view.replaceChildren(pic(b.files[j]));pos.textContent=(j+1)+' / '+b.files.length+'　'+b.files[j]
      }
      const prev=btn('←',()=>slide(-1)), next=btn('→',()=>slide(1))
      prev.setAttribute('aria-label','Предыдущий кадр');next.setAttribute('aria-label','Следующий кадр')
      pos.setAttribute('aria-live','polite');ctl.append(prev,pos,next);slide(0);part.append(view,ctl)
    }else {
      const row=node('div',undefined,b.type)
      b.files.forEach(n=>row.append(pic(n)));part.append(row)
    }
    if(b.caption)part.append(node('figcaption',b.caption))
    paper.append(part)
  })
  document.querySelector('.canvas').scrollTop=0
}
async function loadFiles(fileList) {
  const list=Array.from(fileList)
  if(!list.length||loading||running||checking) return
  loading=true;controls()
  const fresh=new Map()
  try {
    const json=list.filter(f=>/\.json$/i.test(f.name))
    check(json.length<=1,'Выберите один JSON проекта.')
    let data=plan
    if(json.length){
      check(json[0].size<=maxJson,'Слишком большой JSON.')
      data=parse(await json[0].text())
    }
    for (const file of list) {
      if(file===json[0])continue
      const name=file.name.normalize('NFC')
      check(!fresh.has(name),'Повторяется имя файла «'+name+'».')
      check(file.size<=maxBytes,name+' превышает 16 МиБ.')
      const info=measure(name,new Uint8Array(await file.arrayBuffer()))
      const img=await createImageBitmap(file)
      img.close()
      fresh.set(name,{file,url:URL.createObjectURL(file),mime:info.mime})
    }
    if(json.length && plan) release()
    for(const [name,asset] of fresh){
      const old=assets.get(name)
      if(old?.file)URL.revokeObjectURL(old.url)
      assets.set(name,asset)
    }
    plan=data
    render()
  } catch(e){
    for(const v of fresh.values()) URL.revokeObjectURL(v.url)
    errors(e.message)
    inspected=null
    if(binding&&!done)$('target').textContent='Вкладка HSE Design '+docName()+'. Проверьте проект ещё раз.'
  } finally {loading=false;controls()}
}
function modal({title,text,raw,action,accept,readOnly=false}){
  $('modalTitle').textContent=title
  $('modalText').textContent=text
  $('modalError').textContent=''
  $('raw').hidden=raw===undefined
  $('raw').readOnly=readOnly
  $('raw').value=raw??''
  $('ok').textContent=action
  $('ok').onclick=async()=>{
    try {
      $('ok').disabled=true
      if(await accept($('raw').value)!==false) $('dialog').close()
    } catch(e){$('modalError').textContent=e.message}
    finally{$('ok').disabled=false}
  }
  $('dialog').showModal()
  if(raw!==undefined){$('raw').focus();if(readOnly)$('raw').select()}
}
function edit(newDoc) {
  modal({title:newDoc?'Вставить JSON':'Изменить план',text:'После проверки вы увидите обновлённое превью.',raw:newDoc?'':JSON.stringify(plan,null,2),action:'Проверить',
    accept:s=>{const parsed=parse(s);if(newDoc&&plan)release();plan=parsed;render()}})
}
async function send(job){
  check(binding,'Нет связи с вкладкой HSE Design.')
  const target=documentId?{tabId,documentIds:[documentId]}:{tabId}
  let frame
  try {
    [frame]=await chrome.scripting.executeScript({target,world:'MAIN',func:inEditor,args:[{...job,project}]})
  } catch {throw Error('Связь с вкладкой потеряна. Откройте расширение заново из редактора.')}
  check(frame?.documentId && (!documentId || documentId===frame.documentId),'Открыта другая страница.')
  documentId=frame.documentId
  check(frame.result?.ok,frame.result?.error||'Редактор не ответил.')
  return frame.result
}
async function probe(){
  inspected=null;checking=true;controls();notice('')
  $('target').textContent='Проверяю проект '+docName()
  try {
    inspected=await send({op:'inspect'})
    $('target').textContent='Пустой черновик '+docName()+'\n'+(inspected.title||'Без названия')
  }catch(e){$('target').textContent='Проект '+docName();notice(e.message,true)}
  finally{checking=false;controls()}
}
async function readAsset(name) {
  const item=assets.get(name)
  const base64=item.file ? await new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onerror=()=>reject(Error('Не удалось прочитать '+name))
    reader.onload=()=>resolve(reader.result.split(',')[1])
    reader.readAsDataURL(item.file)
  }) : item.url.split(',')[1]
  return {name,mime:item.mime,base64}
}
async function start(){
  if(!inspected||running||done||checking||loading||!plan||missing().length)return
  running=true;stopping=false;controls()
  let count=0
  try {
    await navigator.locks.request('hse-design-'+project,{ifAvailable:true},async lock=>{
      check(lock,'Другой импорт уже работает в этом проекте.')
      const total=await transfer({plan,send,readAsset,initial:inspected,stop:()=>stopping,
        progress:(n,msg)=>{count=n;notice(msg+'\nНе закрывайте вкладки.')}})
      done=true
      notice('Сервер подтвердил блоков — '+total+'. Обновите вкладку редактора. Проверьте заголовок, обложку, теги, пункты меню и отметку об ИИ. Проект не опубликован.')
    })
  }catch(e){
    inspected=null
    notice(e.message+'\nПодтверждено блоков — '+count+'. Обновите редактор и проверьте результат. Уже загруженные файлы и блоки могут остаться.',true)
  }finally{running=false;controls()}
}
$('pick').onclick=()=>$('files').click()
$('files').onchange=()=>{loadFiles($('files').files);$('files').value=''}
$('paste').onclick=()=>edit(true)
$('edit').onclick=()=>edit(false)
$('demo').onclick=showDemo
$('close').onclick=()=>$('dialog').close()
$('prompt').onclick=()=>modal({title:'Промпт для агента',text:'Добавьте к этому тексту свой бриф и список имён файлов.',raw:promptText,readOnly:true,action:'Скопировать',
  accept:async s=>{try{await navigator.clipboard.writeText(s)}catch{$('raw').select();throw Error('Нажмите Ctrl+C или ⌘C, чтобы скопировать выделенное.')}}})
$('save').onclick=()=>{
  const a=node('a');a.download='project.hse.json'
  a.href=URL.createObjectURL(new Blob([JSON.stringify(plan,null,2)],{type:'application/json'}))
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
$('probe').onclick=probe
$('back').onclick=()=>chrome.tabs.update(tabId,{active:true}).catch(()=>notice('Вкладка закрыта.',true))
$('stop').onclick=()=>{stopping=true;controls()}
$('send').onclick=()=>{
  if(!inspected||!plan||running)return
  const s=summary(plan)
  modal({title:'Добавить блоки в черновик?',text:'Проект '+docName()+' · '+(inspected.title||'Без названия')+'\nПлан «'+plan.title+'»\n\nБлоков — '+s.count+', загрузок изображений — '+s.images+'. Файлы и тексты получит HSE Design. Импорт сохранит блоки по одному. Автоматической отмены нет. Публикация, параметры проекта и обложка останутся под вашим контролем.',action:'Добавить блоки',accept:()=>{void start()}})
}
window.addEventListener('dragover',e=>{e.preventDefault();$('drop').classList.add('over')})
window.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('drop').classList.remove('over')})
window.addEventListener('drop',e=>{e.preventDefault();$('drop').classList.remove('over');if(!$('dialog').open)loadFiles(e.dataTransfer.files)})
window.addEventListener('beforeunload',e=>{if(running){e.preventDefault();e.returnValue=''}})
$('target').textContent=binding?'Вкладка HSE Design '+docName()+'. Проверка читает состояние проекта.':'Локальный просмотр. Для импорта откройте расширение из вкладки с пустым черновиком на hsedesign.ru.'
render()
