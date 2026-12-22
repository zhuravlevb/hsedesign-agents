#!/usr/bin/env node
// Local installation only. No packages, network requests or browser profile changes.
import {constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync} from 'node:fs'
import {parseArgs} from 'node:util'
import {execFileSync} from 'node:child_process'
import {homedir} from 'node:os'
import {join, resolve, dirname} from 'node:path'
import {fileURLToPath} from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const home = homedir()
const help = [
  'node install.mjs --agent codex',
  'node install.mjs --agent claude',
  'node install.mjs --agent agents',
  'node install.mjs --skills-dir <папка навыков>',
  'Дополнительно можно указать --extension-dir <папка расширения> и --dry-run.'
].join('\n')
const skillFiles = ['SKILL.md','project.schema.json','agents/openai.yaml','scripts/hse.mjs','scripts/model.mjs']
const browserFiles = ['manifest.json','app.css','app.mjs','index.html','start.js','sample.mjs',
  'editor.mjs','model.mjs','flow.mjs','icon16.png','icon48.png','icon128.png']

function skillRoot(agent, custom) {
  if (custom && !agent) return resolve(custom)
  if (custom) throw Error(help)
  const shared = join(home,'.agents','skills')
  if (agent === 'claude') return resolve(process.env.CLAUDE_CONFIG_DIR || join(home,'.claude'),'skills')
  if (agent === 'codex') {
    // Reuse a previous Codex installation to avoid duplicate entries in the skill picker.
    const legacy = resolve(process.env.CODEX_HOME || join(home,'.codex'),'skills')
    if (!existsSync(join(shared,'hsedesign')) && existsSync(join(legacy,'hsedesign','SKILL.md'))) return legacy
    return shared
  }
  if (agent === 'agents') return shared
  throw Error(help)
}

function inspectDir(path) {
  const stat = lstatSync(path,{throwIfNoEntry:false})
  if (stat && !stat.isDirectory()) throw Error('Ожидалась обычная папка без символьной ссылки — '+path)
}

// Check both destinations before writing anything. Copy only files that ship in this package.
function plan(folder, target, files) {
  const entries = []
  inspectDir(target)
  for (const file of files) {
    const source=join(root,folder,file), dest=join(target,file)
    if (!lstatSync(source).isFile()) throw Error('Неверный исходный файл — '+source)
    if (dirname(dest)!==target) inspectDir(dirname(dest))
    const found=lstatSync(dest,{throwIfNoEntry:false})
    if (found && (!found.isFile() || !readFileSync(source).equals(readFileSync(dest)))) {
      throw Error('Найдена другая версия. Сохраните локальные изменения перед обновлением — '+dest)
    }
    entries.push({source,dest,missing:!found})
  }
  return entries
}

function run() {
  const {values:args}=parseArgs({options:{
    agent:{type:'string'}, 'skills-dir':{type:'string'}, 'extension-dir':{type:'string'},
    'dry-run':{type:'boolean'}, help:{type:'boolean',short:'h'}
  }})
  if (args.help) return console.log(help)
  const skill=join(skillRoot(args.agent,args['skills-dir']),'hsedesign')
  const extension=resolve(args['extension-dir'] || join(home,'Documents','hsedesign-agents','extension'))
  const files=[
    ...plan('hsedesign',skill,skillFiles),
    ...plan('extension',extension,browserFiles)
  ]
  const pending=files.filter(f=>f.missing)
  if (args['dry-run']) {
    console.log('Проверка без записи. Новых файлов — '+pending.length)
    console.log('Скилл — '+skill+'\nРасширение — '+extension)
    return
  }
  for(const {source,dest} of pending) {
    mkdirSync(dirname(dest),{recursive:true})
    copyFileSync(source,dest,constants.COPYFILE_EXCL)
  }
  for(const {source,dest} of files) {
    if(!readFileSync(source).equals(readFileSync(dest))) throw Error('Копия не совпала — '+dest)
  }
  const check=JSON.parse(execFileSync(process.execPath,[join(skill,'scripts','hse.mjs'),'check',
    join(root,'examples','project.hse.json')],{encoding:'utf8'}))
  const manifest=JSON.parse(readFileSync(join(extension,'manifest.json'),'utf8'))
  if(check.count!==6 || check.files!==4 || manifest.manifest_version!==3) throw Error('Проверка примера или манифеста не пройдена.')
  console.log(pending.length?'Файлы установлены и проверены.':'Эта версия уже установлена. Файлы проверены.')
  console.log('Скилл — '+skill)
  console.log('Пример прошёл проверку. Блоков — '+check.count+', файлов — '+check.files+'.')
  const invoke = args.agent==='codex'?'$hsedesign':args.agent==='claude'?'/hsedesign':'hsedesign'
  console.log('В новом чате вызовите '+invoke+'.')
  console.log('Папка расширения '+manifest.version+' готова. Подключите её вручную в браузере.')
  console.log('Откройте chrome://extensions/ в Chrome, edge://extensions/ в Edge или dia://extensions/ в Dia.')
  console.log('Включите Developer mode, нажмите Load unpacked и выберите папку с manifest.json.')
  console.log(extension)
  console.log('Запускайте расширение из вкладки с пустым черновиком на hsedesign.ru.')
}
try { run() } catch(error) {
  console.error(error.message)
  process.exitCode=1
}
