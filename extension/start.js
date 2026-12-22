// One temporary activeTab grant. No content script, external messaging, or URL history.
chrome.action.onClicked.addListener(tab => {
  let hash = ''
  if (Number.isInteger(tab.id) && tab.url) {
    const url = new URL(tab.url)
    const match = /^\/edit\/([a-f0-9]{32})\/?$/i.exec(url.pathname)
    if (url.origin === 'https://hsedesign.ru' && match) hash = '#' + tab.id + '/' + match[1]
  }
  chrome.tabs.create({url: chrome.runtime.getURL('index.html') + hash})
})
