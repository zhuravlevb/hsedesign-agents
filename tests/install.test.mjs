import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {existsSync,mkdtempSync,mkdirSync,readFileSync,readdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'

const root=fileURLToPath(new URL('../',import.meta.url))
const script=join(root,'install.mjs')
function fixture(t) {
  const home=mkdtempSync(join(tmpdir(),'hse установка '))
  t.after(()=>rmSync(home,{force:true,recursive:true}))
  const local=(...parts)=>join(home,...parts)
  const env={...process.env,HOME:home,USERPROFILE:home,CODEX_HOME:local('.codex'),CLAUDE_CONFIG_DIR:local('.claude')}
  const run=(...options)=>execFileSync(process.execPath,[script,...options],{cwd:home,env,encoding:'utf8',stdio:'pipe'})
  return {run,local,extension:local('Documents','hsedesign-agents','extension')}
}
function sameTree(from,to) {
  assert.deepEqual(readdirSync(to).sort(),readdirSync(from).sort())
  for(const entry of readdirSync(from,{withFileTypes:true})){
    const src=join(from,entry.name),dest=join(to,entry.name)
    if(entry.isDirectory()) sameTree(src,dest)
    else assert.deepEqual(readFileSync(src),readFileSync(dest))
  }
}
for(const [agent,folder] of [['codex','.agents'],['claude','.claude'],['agents','.agents']]){
  test('Чистая установка и повторный запуск — '+agent,t=>{
    const {run,local,extension}=fixture(t)
    const skill=local(folder,'skills','hsedesign')
    const result=run('--agent',agent)
    assert.ok(result.includes(skill)&&result.includes(extension)&&result.includes('Load unpacked'))
    assert.match(result,/Блоков — 6, файлов — 4/)
    sameTree(join(root,'hsedesign'),skill)
    sameTree(join(root,'extension'),extension)
    assert.match(run('--agent',agent),/уже установлена/)
  })
}
test('Проверка путей и установка в выбранные каталоги',t=>{
  const {run,local,extension}=fixture(t)
  const args=['--skills-dir',local('skills'),'--extension-dir',local('browser')]
  run(...args,'--dry-run')
  assert.deepEqual(readdirSync(local()),[])
  run(...args)
  sameTree(join(root,'hsedesign'),local('skills','hsedesign'))
  sameTree(join(root,'extension'),local('browser'))
  assert.ok(!existsSync(extension))
})
test('Установщик сохраняет локальные изменения и не создаёт дубликат Codex',t=>{
  const {run,local,extension}=fixture(t)
  const doc=local('.codex','skills','hsedesign','SKILL.md')
  mkdirSync(dirname(doc),{recursive:true})
  writeFileSync(doc,'Пользовательская копия')
  assert.throws(()=>run('--agent','codex'),/Найдена другая версия/)
  assert.equal(readFileSync(doc,'utf8'),'Пользовательская копия')
  assert.ok(!existsSync(local('.agents'))&&!existsSync(extension))
})
test('Конфликт в расширении останавливает установку до записи скилла',t=>{
  const {run,local,extension}=fixture(t)
  mkdirSync(extension,{recursive:true})
  writeFileSync(join(extension,'editor.mjs'),'custom')
  assert.throws(()=>run('--agent','codex'),/Найдена другая версия/)
  assert.deepEqual(readdirSync(extension),['editor.mjs'])
  assert.ok(!existsSync(local('.agents')))
})
test('Без выбора клиента или при ошибке аргументов установка не начинается',t=>{
  const {run,local}=fixture(t)
  assert.throws(()=>run())
  assert.throws(()=>run('--agent','other'))
  assert.throws(()=>run('--agent','claude','--skills-dir',local('custom')))
  assert.deepEqual(readdirSync(local()),[])
})
