addEventListener('click', event => {
  const link = event.target.closest?.('a[href]')
  if (!link || link.origin !== location.origin || link.pathname !== '/api/file') return
  event.preventDefault()
  const href = link.href, name = link.download || (new URLSearchParams(link.search).get('ref') ?? '').split('/').at(-1)
  void fetch(href).then(answer => {
    void answer.body?.cancel()
    if (answer.ok) Object.assign(document.createElement('a'), { href, download: name }).click()
  })
}, true)
