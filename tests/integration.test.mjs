// Offline integration tests. No browser profile, credentials or live API.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile, mkdtemp, rm} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import {inEditor} from '../extension/editor.mjs'
import {transfer} from '../extension/flow.mjs'
import {parse, normalize, summary, measure} from '../extension/model.mjs'
import {example, samples} from '../extension/sample.mjs'

const root=new URL('../',import.meta.url)
const file=name=>readFile(new URL(name,root),'utf8')
const doc=parse(await file('examples/project.hse.json'))
const first=parse(await file('examples/first.hse.json'))
const asset=async name=>({name,mime:'image/png',base64:samples[name].split(',')[1]})
const id='a'.repeat(32), lgid='b'.repeat(32)
const addr='https://hsedesign.ru'
const endpoints={geograffee:'https://api.mediiia.ru/geograffee',longread:'https://api.mediiia.ru/longreads',uploader:'https://uploader.mediiia.ru'}

function fixture(opts={}){
  const project={projectId:id, longreadId:lgid, status:0, projectType:'container',
    authorId:'author-demo',creatorId:'author-demo', coAuthorIds:[],
    title:[{lang:'Ru',name:'Тест'}], ...opts.project}
  const rows=[],uploads=[],log=[],keys=[]
  const location={origin:addr,pathname:'/edit/'+id}
  function response(json,status=200){return {ok:status===200,status,json:async()=>structuredClone(json)}}
  const ProjectAPI={Get({idProject}){assert.equal(idProject,id);log.push('project');return response(project,opts.projectStatus)}}
  const API={request(){
    const query={},headers={}
    return {
      endpoint(e){assert.equal(e,endpoints.longread);return this},
      url(s){assert.equal(s,'api/post/GetMany');return this},
      addQuery(k,v){query[k]=v;return this},
      headers(o){Object.assign(headers,o);return this},
      get(){return this},
      send(){
        assert.deepEqual(query,{idUser:'2',idLongread:lgid})
        assert.equal(headers.Sign,project.longreadSign)
        log.push('read')
        return response(rows,opts.readStatus)
      }
    }
  }}
  function add(row,ids,done,fail){
    log.push('add')
    if(opts.failure) return fail(new Error('private-detail'))
    assert.equal(row.position,rows.length)
    assert.equal(row.longreadId,lgid)
    assert.equal(row.userId,'author-demo')
    delete row.userId
    const saved={...row,postId:'p'+rows.length,attachments:ids.map(i=>({postAttachmentId:'a'+i,fileContainerId:i}))}
    opts.mutate?.(saved)
    rows.push(saved)
    done({postId:saved.postId})
  }
  const api={
    addLongReadPost(b,done,fail){
      assert.equal(b.additionalInfo[0].value,id)
      add({longreadId:b.lgid,userId:b.id,position:b.num,style:b.style,color:b.color,text:b.text,
        caption:b.style==='image'?b.imgCaption:b.caption,anchorText:b.anchorText},
        b.imageid?[b.imageid]:[],done,fail)
    },
    addManyLongReadPost(files,userId,longreadId,firstLetter,title,text,color,position,c,p,style,caption,titlePosition,anchorText,rating,done,fail,ribbon,extra){
      assert.equal(extra[0].value,id)
      assert.equal(ribbon,false)
      add({longreadId,userId,position,style,color,text,caption,anchorText},files.map(f=>f.id),done,fail)
    }
  }
  const BRGUploader={create(host,done){
    assert.equal(host().tag,'div')
    const events={}
    return {uppy:{on(k,cb){events[k]=cb},close(){log.push('close')}},
      upload(f){assert.ok(f instanceof File);assert.equal(f.type,'image/png')
        uploads.push(f.name)
        if(opts.uploadError) return events['upload-error']()
        done('file'+uploads.length)
      }}
  }}
  // Rspack exposes factories in load.m. Inspect source without running them.
  const [apiId,blocksId,uploadId]=opts.ids || [99655,89438,97862]
  const modules={
    [apiId]:{API,ProjectAPI,Endpoints:{...endpoints,...opts.hosts}},
    [blocksId]:{A:()=>({...api,...opts.methods})},
    [uploadId]:{BRGUploader}
  }
  const loaded=[]
  function load(n){loaded.push(Number(n));return modules[n]}
  load.m={
    [apiId](e){e.ProjectAPI='/api/project/Get';e.Endpoints=['/longreads','/geograffee']},
    [blocksId](){return {addLongReadPost:'api/post/Add',addManyLongReadPost:'api/post/AddMany',get:'api/post/GetMany'}},
    [uploadId](e){e.BRGUploader={uploadURL:'/upload/'}},
    7(){return ['addLongReadPost','addManyLongReadPost','api/post/Add']},
    8(){return ['/longreads','/geograffee','/api/project/Get']},
    9(){return ['BRGUploader','/upload/']}
  }
  if(opts.unknown)delete load.m[blocksId]
  if(opts.duplicate)load.m[123]=load.m[blocksId]
  if(opts.noExport)modules[blocksId]={}
  const chunks=[]
  chunks.push=entry=>{entry[2](load);return Array.prototype.push.call(chunks,entry)}
  // Mirror the isolated function serialization used by scripting.executeScript.
  const call=vm.runInNewContext('('+inEditor.toString()+')',{
    location, crypto, atob, TextEncoder, File, setTimeout, clearTimeout,
    localStorage:{getItem(k){keys.push(k);assert.equal(k,'userId');return 'author-demo'}},
    document:{querySelector:q=>q==='#root .project-edit-longread'&&!opts.noEditor,createElement:tag=>({tag})},
    webpackChunkburgundy_geography_desktop:chunks
  })
  const send=async job=>structuredClone(await call({...job,project:id}))
  const inspect=()=>send({op:'inspect'})
  const run=async (plan=doc,params={})=>transfer({plan,send,readAsset:asset,initial:await inspect(),
    progress:()=>{},stop:()=>false,...params})
  return {run,inspect,send,log,rows,keys,uploads,project,location,chunks,loaded}
}
test('Демо и валидатор совпадают с файлами выдачи',async()=>{
  assert.deepEqual(doc,normalize(example))
  assert.deepEqual(summary(doc),{count:6, files:4, images:6, anchors:2})
  assert.equal(await file('extension/model.mjs'),await file('hsedesign/scripts/model.mjs'))
  for (const [name,data] of Object.entries(samples)){
    const bytes=await readFile(new URL('examples/'+name,root))
    assert.equal(data,'data:image/png;base64,'+bytes.toString('base64'))
    assert.equal(measure(name,bytes).mime,'image/png')
  }
})
test('Принимает только собственные поля и плоские имена',()=>{
  for (const n of ['../test.jpg','https://files/a.png','a\\b.jpg','.hidden.JPG','x.svg','C:foo.png','file.png?x=1'])
    assert.throws(()=>normalize({...first,blocks:[{type:'image',files:[n]}]}))
  for (const b of [{type:'constructor'}, {type:'text',text:'<img>'}, {type:'text',text:' '},
    {type:'text',text:'x',callback:'evil'}, {type:'pair',files:['a.png']}, {type:'heading',text:'1',color:null},
    {type:'heading',text:'x'.repeat(801)}, {type:'slider',files:Array(16).fill('x.png')}])
    assert.throws(()=>normalize({...first,blocks:[b]}))
  assert.throws(()=>parse('{"__proto__":{}}'))
  assert.throws(()=>normalize({...first, publish:true}))
  assert.throws(()=>normalize({...first,blocks:['Test','test '].map(anchor=>({type:'text',text:'a',anchor}))}))
  assert.throws(()=>measure('x.png',new Uint8Array(100)))
})
test('Расширение запрашивает только activeTab и scripting',async()=>{
  const m=JSON.parse(await file('extension/manifest.json'))
  assert.deepEqual(m.permissions,['activeTab','scripting'])
  assert.equal(m.manifest_version,3)
  for(const k of ['host_permissions','content_scripts','externally_connectable','optional_permissions'])assert.equal(m[k],undefined)
  let click,tab
  vm.runInNewContext(await file('extension/start.js'),{URL,chrome:{
    action:{onClicked:{addListener:f=>{click=f}}},runtime:{getURL:n=>'extension://local/'+n},tabs:{create:t=>{tab=t}}
  }})
  for(const url of [addr,addr+'/edit','https://hsedesign.ru.example/edit/'+id,'http://hsedesign.ru/edit/'+id]){
    click({id:42,url});assert.equal(tab.url,'extension://local/index.html')
  }
  click({id:42,url:addr+'/edit/'+id+'?tab=2'})
  assert.equal(tab.url,'extension://local/index.html#42/'+id)
})
test('Проверка читает только проект и список блоков, подпись не выходит из страницы',async()=>{
  const f=fixture({project:{longreadSign:'native-demo-sign'}})
  const r=await f.inspect()
  assert.equal(r.ok,true)
  assert.deepEqual(Object.keys(r).sort(),['count','ok','stamp','title'])
  assert.ok(!JSON.stringify(r).includes('native-demo-sign'))
  assert.deepEqual(f.log,['project','read'])
  assert.deepEqual(f.keys,[])
  assert.equal(f.chunks.length,0)
})
test('Сборки с разными номерами модулей проходят проверку без вызова посторонних модулей',async()=>{
  for(const ids of [[99655,35559,97862],[99655,89438,97862],[321,654,987]]){
    const f=fixture({ids})
    assert.equal((await f.inspect()).ok,true)
    assert.deepEqual(f.loaded,ids)
    assert.deepEqual(f.log,['project','read'])
    assert.equal(await f.run(),6)
  }
})
test('При пропаже, дублировании или несовместимости модулей запросы не уходят',async()=>{
  for(const [opts,code] of [
    [{unknown:true},'BLOCKS'],
    [{duplicate:true},'BLOCKS-AMBIGUOUS'],
    [{noExport:true},'BLOCKS-EXPORT'],
    [{methods:{addLongReadPost(){}}},'BLOCKS-SIGNATURE'],
    [{methods:{addManyLongReadPost:{length:19}}},'BLOCKS-SIGNATURE'],
    [{hosts:{longread:'https://example.com/longreads'}},'ENDPOINTS']
  ]){
    const f=fixture(opts)
    const result=await f.inspect()
    assert.equal(result.ok,false)
    assert.ok(result.error.includes('[HSE-'+code+']'),result.error)
    if(opts.unknown || opts.duplicate)assert.deepEqual(f.loaded,[])
    assert.deepEqual(f.log,[])
    assert.deepEqual(f.keys,[])
    assert.deepEqual(f.uploads,[])
    assert.equal(f.chunks.length,0)
  }
})
test('Сохраняет шесть блоков и порядок кадров, затем запрещает повтор',async()=>{
  const f=fixture()
  assert.equal(await f.run(),6)
  assert.deepEqual(f.rows.map(r=>r.style),['image','normal','colored','slider','normal','two_pictures'])
  assert.deepEqual(f.uploads,['field.png','books.png','talks.png','print.png','books.png','print.png'])
  assert.deepEqual(f.rows[3].attachments.map(a=>a.fileContainerId),['file2','file3','file4'])
  assert.equal(f.rows[2].color,'#fff05b')
  assert.equal(f.rows[2].anchorText,'Указатели')
  assert.equal(f.rows[5].caption,doc.blocks[5].caption)
  assert.equal(f.log.filter(v=>v==='close').length,6)
  assert.equal(f.log.filter(v=>v==='add').length,6)
  assert.match((await f.inspect()).error,/уже есть блоки/)
  assert.equal(f.rows.length,6)
})
test('Закрывает импорт для других типов проектов и при несовместимой сборке',async()=>{
  for(const project of [{status:1},{status:10},{isPaidContent:true},{isProtected:true},{isBilingual:true},
    {isBook:true},{contexts:['lmsproject']},{teams:[{moderationType:3}]},{projectType:'horizontal'},
    {coAuthorIds:['other']},{longreadId:''},{projectId:lgid}]){
    const f=fixture({project});assert.equal((await f.inspect()).ok,false);assert.equal(f.log.includes('add'),false)
  }
  for(const opts of [{unknown:true},{noEditor:true},{projectStatus:403},{readStatus:401}]){
    const f=fixture(opts);assert.equal((await f.inspect()).ok,false)
  }
})
test('Смена страницы и произвольная команда блокируются до сетевого обращения',async()=>{
  const f=fixture()
  assert.equal((await f.send({op:'publish'})).ok,false)
  f.location.origin='https://example.com'
  assert.equal((await f.inspect()).ok,false)
  f.location.origin=addr;f.location.pathname='/edit/'+lgid
  assert.equal((await f.inspect()).ok,false)
  assert.deepEqual(f.log,[])
})
test('Изменение данных между проверкой и записью останавливает импорт',async()=>{
  const f=fixture()
  const initial=await f.inspect()
  f.project.title[0].name='Другая версия'
  await assert.rejects(f.run(first,{initial}),/изменился/)
  assert.equal(f.rows.length,0)
  const g=fixture()
  await assert.rejects(g.run(doc,{progress(n){if(n===1)g.rows[0].caption='изменено'}}),/изменился/)
  assert.equal(g.rows.length,1)
})
test('Отказ сервера и сбой файла не вызывают слепой повтор',async()=>{
  const f=fixture({failure:true})
  await assert.rejects(f.run(first),/не подтвердил добавление/)
  assert.equal(f.log.filter(v=>v==='add').length,1)
  const g=fixture({uploadError:true})
  await assert.rejects(g.run(),/отклонил файл/)
  assert.equal(g.rows.length,0);assert.equal(g.log.at(-1),'close')
})
test('Другая версия сохранённого текста не считается успехом',async()=>{
  const f=fixture({mutate:r=>{r.text='изменено'}})
  await assert.rejects(f.run(first),/отличается от плана/)
  assert.equal(f.rows.length,1)
})
test('Остановка между блоками сохраняет уже подтверждённый блок',async()=>{
  const f=fixture()
  await assert.rejects(f.run(doc,{stop:()=>f.rows.length>0}),/Остановлено/)
  assert.equal(f.rows.length,1);assert.equal(f.uploads.length,1)
})
test('CLI проверяет изображения, строит локальный HTML и отказывается перезаписывать его',async()=>{
  const run=(...args)=>execFileSync(process.execPath,['hsedesign/scripts/hse.mjs',...args],{cwd:fileURLToPath(root),encoding:'utf8',stdio:'pipe'})
  const dir=await mkdtemp(path.join(tmpdir(),'hse-draft-'))
  try{
    const preview=path.join(dir,'preview.html')
    const source='examples/project.hse.json'
    assert.equal(JSON.parse(run('check',source)).files,4)
    assert.equal(JSON.parse(run('preview',source,preview)).images,6)
    const html=await readFile(preview,'utf8')
    assert.ok(html.includes('data:image/png;base64,')&&!html.includes('<script'))
    assert.throws(()=>run('preview',source,preview))
    assert.throws(()=>run('inspect','https://example.com/project/'+id))
    assert.throws(()=>run('inspect',addr+'/edit/'+id))
  } finally {await rm(dir,{recursive:true,force:true})}
})
test('HTML приходит в normal, крупный заголовок остаётся colored',async()=>{
  const text='<h3>Раздел</h3><b>Ключ</b><br><br><em>Пример</em>'
  const plan={...first,blocks:[{type:'heading',color:'#FFC801',anchor:'Введение',text:'Заголовок'},{type:'text',format:'html',text}]}
  const f=fixture()
  assert.equal(await f.run(plan),2)
  assert.deepEqual(f.rows.map(r=>r.style),['colored','normal'])
  assert.equal(f.rows[1].text,text)
  assert.equal(f.rows[0].color,'#FFC801')
  const g=fixture({mutate:r=>{r.text=r.text.replaceAll('<br>','<br />').replaceAll('<b>','<strong>').replaceAll('</b>','</strong>')}})
  assert.equal(await g.run(plan),2)
  const h=fixture({mutate:r=>{r.text=r.text.replaceAll(/<[^>]*>/g,'')}})
  await assert.rejects(h.run(plan),/отличается от плана/)
})
test('Разметка включается только явно. Теги с атрибутами и неверная вложенность отклоняются',async()=>{
  const rich=text=>({type:'text',format:'html',text})
  for(const s of ['<a href="x">текст</a>','<h3 style="color:red">А</h3>','<img src=x>','<script>1</script>','<b>1</em>','<i>abc','<br>','<b></b>','&lt;img&gt;','<em><h3>А</h3></em>','<h3><b>текст</h3></b>','a'.repeat(2401)]){
    assert.throws(()=>normalize({...first,blocks:[rich(s)]}))
  }
  for(const b of [{type:'text',text:'<b>Заголовок</b>'},{...rich('a'),type:'heading'},{type:'image',files:['x.png'],caption:'<b>текст</b>'}]){
    assert.throws(()=>normalize({...first,blocks:[b]}))
  }
  const f=fixture()
  const {stamp,count}=await f.inspect()
  const r=await f.send({op:'append',stamp,count,block:{style:'normal',format:'html',color:'white',text:'<b onclick="bad()">текст</b>',anchor:'',caption:'',ids:[]}})
  assert.equal(r.ok,false)
  assert.equal(f.rows.length,0)
})
