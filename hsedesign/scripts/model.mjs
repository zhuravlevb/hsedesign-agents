// HSE Design interchange v1. The same file ships in the skill and the extension.
export const layouts = {
  heading: { style: 'colored', label: 'Заголовок', limit: 800 },
  text:    { style: 'normal', label: 'Текст', limit: 2400 },
  image:   { style: 'image', label: 'Изображение', min: 1, max: 1 },
  pair:    { style: 'two_pictures', label: 'Два изображения', min: 2, max: 2 },
  slider:  { style: 'slider', label: 'Галерея', min: 2, max: 15 }
}
export const maxBytes = 16 * 1024 * 1024 // Conservative transport limit per file in this extension.
export const maxJson = 1024 * 1024
export const uniqueNames = doc => [...new Set(doc.blocks.flatMap(b => b.files || []))]
export function check(ok, msg) { if (!ok) throw new Error(msg) }
function keys(obj, allowed, where) {
  check(obj && typeof obj === 'object' && !Array.isArray(obj), where + ' — нужен объект JSON')
  for (const k of Object.keys(obj)) check(allowed.includes(k), where + ' — неизвестное поле «' + k + '»')
}
function plain(value, limit, where) {
  check(typeof value === 'string' && value.trim(), where + ' — нужен непустой текст')
  check(value.length <= limit, where + ' — ' + value.length + ' зн. при лимите ' + limit)
  check(!/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value), where + ' — разрешён только обычный текст без < и >')
  return value.trim()
}
// Only exact, attribute-free tags from the longread editor. Plain text, labels
// and file names keep their original, stricter grammar.
export function richParts(text, where='Текст') {
  const reason=where+' — разрешены только парные h3, b, strong, i, em и перенос br без атрибутов'
  check(typeof text==='string' && text.length>0 && text.length<=2400,where+' — нужно 1–2400 знаков с учётом разметки')
  const parts=text.split(/(<\/?(?:h3|b|strong|em|i)>|<br>)/g)
  let visible='', stack=[]
  for (const [i,p] of parts.entries()) {
    if (!(i%2)) {
      check(!/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f]|&(?:#|[A-Za-z][A-Za-z0-9]*;)/.test(p),reason)
      visible+=p
    } else if(p==='<br>') {
      visible+='\n'
    } else if(p.startsWith('</')) {
      const last=stack.pop()
      check(last && last.tag===p.slice(2,-1) && visible.slice(last.start).trim(),reason)
      if(last.tag==='h3')visible+='\n'
    } else {
      const tag=p.slice(1,-1)
      check((tag!=='h3'||!stack.length) && !stack.some(a=>a.tag===tag),reason)
      stack.push({tag,start:visible.length})
    }
  }
  check(!stack.length && visible.trim(),reason)
  return {parts,plain:visible.trim()}
}
export function normalize(doc) {
  keys(doc, ['version','title','blocks'], 'Проект')
  check(doc.version === 1, 'Нужна версия формата 1')
  const title = plain(doc.title, 150, 'Название')
  check(Array.isArray(doc.blocks) && doc.blocks.length > 0 && doc.blocks.length <= 100, 'Допустимо от 1 до 100 блоков за импорт')
  const anchors = new Set()
  const blocks = doc.blocks.map((b, i) => {
    const where = 'Блок ' + (i + 1)
    const type = b?.type
    check(typeof type === 'string' && Object.hasOwn(layouts, type), where + ' — выберите text, heading, image, slider или pair')
    const rule = layouts[type]
    keys(b, ['type','anchor', ...(rule.limit ? ['text'] : ['files','caption']), ...(type === 'heading' ? ['color'] : []), ...(type === 'text' ? ['format'] : [])], where)
    const out = { type }
    if ('anchor' in b) {
      out.anchor = plain(b.anchor, 60, where + ', пункт меню')
      const a = out.anchor.toLowerCase().replace(/\s+/gu,' ')
      check(!anchors.has(a), where + ' — пункт меню повторяется')
      anchors.add(a)
    }
    if (rule.limit) {
      if (Object.hasOwn(b,'format')) {
        check(b.format==='html',where+' — неизвестный формат текста')
        richParts(b.text,where)
        out.format='html'
        out.text=b.text.trim()
      } else out.text = plain(b.text, rule.limit, where)
      if (type === 'heading') {
        out.color = 'color' in b ? b.color : '#151515'
        check(typeof out.color === 'string' && /^#[\da-f]{6}$/i.test(out.color), where + ' — цвет задаётся в формате #RRGGBB')
      }
    } else {
      check(Array.isArray(b.files) && b.files.length >= rule.min && b.files.length <= rule.max,
        where + ' — нужно файлов ' + (rule.min === rule.max ? rule.min : rule.min + '–' + rule.max))
      out.files = b.files.map(raw => {
        const name = plain(raw, 175, where + ', имя файла').normalize('NFC')
        check(!/[/\\:*?"|\r\n\t]/.test(name) && !name.startsWith('.') && /\.(?:png|gif|jpe?g)$/i.test(name),
          where + ' — укажите имя JPG, PNG или GIF без пути и URL')
        return name
      })
      if ('caption' in b) out.caption = plain(b.caption, 200, where + ', подпись')
    }
    return out
  })
  return {version: 1, title, blocks}
}
export function parse(text) {
  check(new TextEncoder().encode(text).length <= maxJson, 'JSON должен быть меньше 1 МиБ')
  let obj
  try { obj = JSON.parse(text.replace(/^\uFEFF/,'')) }
  catch { throw Error('Ошибка JSON. Проверьте кавычки, запятые и скобки. Вставляйте без разметки Markdown.') }
  return normalize(obj)
}
export function measure(name, data) {
  const size = data.byteLength
  check(size > 15 && size <= maxBytes, name + ' — повреждённый файл или размер более 16 МиБ')
  const buf = new DataView(data.buffer, data.byteOffset, size)
  let width, height, mime
  if (/\.png$/i.test(name) && size >= 33 && buf.getUint32(0) === 0x89504e47 && buf.getUint32(4) === 0x0d0a1a0a && buf.getUint32(12) === 0x49484452) {
    mime = 'image/png'; width = buf.getUint32(16); height = buf.getUint32(20)
  } else if (/\.gif$/i.test(name) && /^GIF8[79]a$/.test(String.fromCharCode(...data.slice(0,6)))) {
    mime = 'image/gif'; width = buf.getUint16(6,true); height = buf.getUint16(8,true)
  } else if (/\.jpe?g$/i.test(name) && buf.getUint16(0) === 0xffd8) {
    mime = 'image/jpeg'
    let pos = 2
    while (pos + 8 < size && data[pos] === 255) {
      while (data[pos] === 255) pos++
      const marker = data[pos++]
      if (pos + 7 >= size || marker === 218 || marker === 217) break
      const len = buf.getUint16(pos)
      if (len < 2 || pos + len > size) break
      if ([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)) {
        height = buf.getUint16(pos+3); width = buf.getUint16(pos+5); break
      }
      pos += len
    }
  }
  check(mime && width && height, name + ' — формат файла не совпадает с расширением или заголовок повреждён')
  check(Math.max(width,height) <= 5262 && Math.min(width,height) <= 3720, name + ' — слишком большое разрешение')
  check(width / height >= 0.6, name + ' — отношение ширины к высоте меньше 0,6')
  return {width, height, size, mime}
}
export function summary(doc) {
  const count = doc.blocks.length, files = uniqueNames(doc).length
  const images = doc.blocks.reduce((n,b) => n + (b.files?.length || 0), 0)
  return {count, files, images, anchors: doc.blocks.filter(b=>b.anchor).length}
}
export function foreground(hex) {
  const [r,g,b] = hex.slice(1).match(/../g).map(s => parseInt(s,16)/255).map(v => v<=.04045 ? v/12.92 : ((v+.055)/1.055)**2.4)
  return r*.2126 + g*.7152 + b*.0722 > .179 ? '#121212' : '#fff'
}
