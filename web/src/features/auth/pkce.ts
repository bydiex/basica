const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')

export const newVerifier = () => base64url(crypto.getRandomValues(new Uint8Array(32)))
/** O servidor só guarda isto. Quem busca a sessão precisa mostrar o verifier que deu origem. */
export const challengeOf = async (verifier: string) =>
  base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
