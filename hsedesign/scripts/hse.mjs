#!/usr/bin/env node
import {readFile, writeFile, lstat} from 'node:fs/promises'
import path from 'node:path'
import {parse, measure, uniqueNames, summary, maxBytes, maxJson, check, layouts, foreground, richParts} from './model.mjs'

const [command, arg, out] = process.argv.slice(2)
const help = 'node hse.mjs check project.json\nnode hse.mjs preview project.json preview.html\nnode hse.mjs inspect https://hsedesign.ru/project/…'
const escape = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
async function local(file, cap) {
  const s = await lstat(file)
  check(s.isFile() && s.size <= cap, path.basename(file) + ' — ожидался обычный файл допустимого размера')
  return readFile(file)
}
async function inspect(url) {
  const u = new URL(url)
  const id = /^\/project\/(?:[^/]+-)?([0-9a-f]{32})\/?$/i.exec(u.pathname)?.[1]
  check(id && u.protocol === 'https:' && ['hsedesign.ru','start.hsedesign.ru','pro.hsedesign.ru'].includes(u.host) && !u.username && !u.password,
    'Для анализа нужна публичная ссылка на проект HSE Design с 32-значным идентификатором')
  async function get(route) {
    const response = await fetch('https://api.mediiia.ru/' + route, {
      method:'GET', credentials:'omit', redirect:'error', signal: AbortSignal.timeout(20000),
      headers:{Accept:'application/json','User-Agent':'Mozilla/5.0 (compatible; HSE-Design-Draft/0.2)'}
    })
    check(response.ok && response.headers.get('content-type')?.includes('json'), 'Публичный запрос отклонён, HTTP ' + response.status)
    return response.json()
  }
  const p = await get('geograffee/api/project/Get?idProject='+id)
  check(p.projectId?.toLowerCase()===id.toLowerCase() && p.status === 1 && !p.isPaidContent && !p.isProtected && !p.longreadSign && /^[a-f0-9]{32}$/i.test(p.longreadId), 'Нужен открытый бесплатный проект без ограничений')
  const rows = await get('longreads/api/post/GetMany?idUser=2&idLongread='+p.longreadId)
  check(Array.isArray(rows) && rows.every(r=>r.longreadId===p.longreadId),'Ответ редактора изменился')
  const counts = new Map()
  const blocks = rows.map(r => {
    const type = String(r.style)
    counts.set(type,(counts.get(type)||0)+1)
    return {position:r.position, style:type, chars:r.text?.length||0, images:r.attachments?.length||0, caption:!!r.caption, anchor:!!r.anchorText}
  })
  console.log(JSON.stringify({projectType:p.projectType,count:blocks.length,counts:Object.fromEntries(counts),blocks},null,2))
}
function html(doc, images) {
  const parts = doc.blocks.map((b,i)=>{
    const info = '<small>'+(i+1)+' / '+doc.blocks.length+'　'+layouts[b.type].label+(b.anchor?'　·　'+escape(b.anchor):'')+'</small>'
    if (b.type==='heading') return '<section>'+info+'<h2 style="background:'+b.color+';color:'+foreground(b.color)+'">'+escape(b.text)+'</h2></section>'
    if (b.format==='html') {
      const marked=richParts(b.text).parts.map((p,j)=>j%2?p:escape(p)).join('')
      return '<section>'+info+'<div class="rich">'+marked+'</div></section>'
    }
    if (b.type==='text') return '<section>'+info+'<p>'+escape(b.text)+'</p></section>'
    return '<section>'+info+'<div class="'+b.type+'">'+b.files.map(n=>'<img alt="'+escape(n)+'" src="'+images.get(n)+'">').join('')+'</div>'+(b.caption?'<figcaption>'+escape(b.caption)+'</figcaption>':'')+'</section>'
  })
  return '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'"><title>'+escape(doc.title)+'</title><style>body{margin:0 auto;width:min(92%,960px);padding:48px 0 96px;font:18px/1.53 Arial,sans-serif;color:#181818;overflow-wrap:anywhere}small,figcaption{display:block;color:#575d67;font-size:14px;margin:10px 0}section{margin:36px 0}h1{font-size:clamp(34px,5vw,62px);letter-spacing:-.04em;margin:8px 0;line-height:1.04}h2{font-size:clamp(26px,4vw,46px);padding:5%;margin:0;line-height:1.12;letter-spacing:-.03em}p,h2,figcaption,.rich{white-space:pre-wrap}p,.rich{max-width:68ch;margin:0}.rich h3{margin:0 0 .45em;font-size:1.38em;line-height:1.15;letter-spacing:-.02em}img{display:block;width:100%;height:auto}.pair,.slider{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}section{break-inside:avoid}@media(max-width:600px){.slider{display:block}.slider img{margin-bottom:6px}}</style><body><small>HSE Design　/　Локальное превью　·　Галереи показаны по кадрам</small><h1>'+escape(doc.title)+'</h1>'+parts.join('')+'</body></html>'
}
async function run(){
  if(!command || ['-h','--help'].includes(command)) return console.log(help)
  if (command === 'inspect' && arg) return inspect(arg)
  check(arg && ['check','preview'].includes(command), help)
  const doc = parse((await local(arg,maxJson)).toString('utf8')), images = new Map()
  const items = []
  let htmlBytes = 0
  for (const name of uniqueNames(doc)) {
    const bytes = await local(path.resolve(path.dirname(arg),name),maxBytes)
    const info = measure(name,bytes)
    items.push({name,...info})
    if(command==='preview') {
      htmlBytes += 4 * Math.ceil(bytes.length/3) + 32
      check(htmlBytes < 225*1024*1024,'Слишком большой HTML. Используйте предпросмотр в расширении.')
      images.set(name,'data:'+info.mime+';base64,'+bytes.toString('base64'))
    }
  }
  if(command==='preview'){
    check(out && /\.html$/i.test(out), help)
    check(doc.blocks.flatMap(b=>b.files||[]).reduce((s,n)=>s+images.get(n).length,0) < 225*1024*1024,'Слишком большой HTML. Используйте предпросмотр в расширении.')
    await writeFile(out, html(doc,images), {flag:'wx'})
  }
  console.log(JSON.stringify({title:doc.title,...summary(doc),assets:items,preview:command==='preview'?out:undefined},null,2))
}
run().catch(e=>{ console.error(e.message + (e.cause?.message ? ' ('+e.cause.message+')' : '')); process.exitCode = 1 })
