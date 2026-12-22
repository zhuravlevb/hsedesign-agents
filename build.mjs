import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {normalize,uniqueNames} from './hsedesign/scripts/model.mjs'
const root=fileURLToPath(new URL('./',import.meta.url))
const get=f=>fs.readFileSync(root+f,'utf8')
const doc=JSON.parse(get('examples/project.hse.json'))
const assets=Object.fromEntries(uniqueNames(normalize(doc)).map(n=>[n,'data:image/png;base64,'+fs.readFileSync(root+'examples/'+n).toString('base64')]))
const sample='export const example='+JSON.stringify(doc)+'\nexport const samples='+JSON.stringify(assets)+'\nexport const promptText='+JSON.stringify(get('PROMPT.txt'))+'\n'
fs.writeFileSync(root+'extension/sample.mjs',sample)
fs.copyFileSync(root+'hsedesign/scripts/model.mjs',root+'extension/model.mjs')
const clean=s=>s.replace(/^import .+$/gm,'').replace(/^export /gm,'')
const app=get('extension/app.mjs').replace(/const binding = globalThis[\s\S]*?const project =/,'const binding = null\nconst project =')
 .replace(/async function send\(job\)[\s\S]*?\$\('pick'\)\.onclick=/,"$('pick').onclick=")
 .replace(/\$\('probe'\)\.onclick=[\s\S]*?window.addEventListener\('dragover'/,"window.addEventListener('dragover'")
const js=clean([get('extension/model.mjs'),sample,app].join('\n'))
const html=get('extension/index.html')
  .replace('<link rel="stylesheet" href="app.css">',()=>'<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src blob: data:; base-uri \'none\'"><style>'+get('extension/app.css')+'</style>')
  .replace('<script type="module" src="app.mjs"></script>',()=>'<script type="module">'+js+'</script>')
if (/chrome\.scripting|executeScript|async function send\(|<\/script/i.test(js)) throw Error('Unexpected online code in the offline preview')
fs.writeFileSync(root+'HSE-Design-Preview.html',html)
