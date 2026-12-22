/** Para onde ir depois de entrar. Só vale caminho de dentro do aplicativo. */
export function returnPath(raw: string | null, origin = location.origin) {
  try {
    const url = new URL(raw || '/', origin)
    const inside = url.origin === origin && !url.pathname.startsWith('//') && !/^\/(api|entrar)(\/|$)/.test(url.pathname)
    return inside ? url.pathname + url.search + url.hash : '/'
  } catch { return '/' }
}
