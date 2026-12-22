import { useEffect, useRef, useState } from 'react'
import { request } from '@/api/client'

const MAX_SIDE = 900

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality))

/** Diminui a foto no próprio aparelho: envio rápido mesmo com internet fraca. */
async function shrink(file: Blob): Promise<Blob> {
  let image: ImageBitmap
  try { image = await createImageBitmap(file) } catch { throw new Error('Não deu para abrir esta foto. Escolha uma imagem JPG ou PNG.') }
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  const pen = canvas.getContext('2d')
  if (!pen) throw new Error('Não deu para preparar esta foto. Tente de novo.')
  pen.imageSmoothingQuality = 'high'
  pen.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  const webp = await toBlob(canvas, 'image/webp', 0.82)
  if (webp?.type === 'image/webp') return webp
  // jpeg não tem transparência: sem isto o fundo sairia preto.
  pen.globalCompositeOperation = 'destination-over'
  pen.fillStyle = 'white'
  pen.fillRect(0, 0, canvas.width, canvas.height)
  const jpeg = await toBlob(canvas, 'image/jpeg', 0.85)
  if (!jpeg) throw new Error('Não deu para preparar esta foto. Tente de novo.')
  return jpeg
}

const upload = (blob: Blob) => request<{ id: string; url: string }>('POST', '/photos', blob).then((r) => r.id)

interface Job { blob: Blob | null; id: Promise<string> }
export interface Photo { id: string | null; url: string | null }

/** A foto sobe assim que é escolhida, enquanto a pessoa ainda escreve o nome. */
export function usePhoto(initial: Photo) {
  const [photo, setPhoto] = useState(initial)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const job = useRef<Job | null>(null)
  const preview = useRef<string | null>(null)

  const setPreview = (blob: Blob | null) => {
    if (preview.current) URL.revokeObjectURL(preview.current)
    preview.current = blob && URL.createObjectURL(blob)
  }
  useEffect(() => () => { if (preview.current) URL.revokeObjectURL(preview.current) }, [])

  const run = (next: Job) => {
    job.current = next
    setSending(true)
    setError(null)
    next.id.then(
      (id) => { if (job.current === next) { setSending(false); setPhoto((p) => ({ ...p, id })) } },
      (e: unknown) => {
        if (job.current !== next) return
        if (!next.blob) job.current = null
        setSending(false)
        setError(e instanceof Error ? e.message : 'A foto não foi enviada. Tente de novo.')
      },
    )
    return next.id
  }
  const choose = (file: File) => {
    const next: Job = { blob: null, id: shrink(file).then((blob) => {
      next.blob = blob
      if (job.current === next) { setPreview(blob); setPhoto({ id: null, url: preview.current }) }
      return upload(blob)
    }) }
    void run(next)
  }
  const retry = (blob: Blob) => run({ blob, id: upload(blob) })

  return {
    url: photo.url, sending, error, choose,
    changed: sending || photo.url !== initial.url,
    retry: () => { if (job.current?.blob) void retry(job.current.blob) },
    canRetry: error !== null && job.current?.blob != null,
    remove: () => { job.current = null; setPreview(null); setSending(false); setError(null); setPhoto({ id: null, url: null }) },
    /** Espera o envio terminar; se ele tinha falhado, tenta mais uma vez. */
    ready: async (): Promise<string | null> => {
      const now = job.current
      if (!now) return photo.id
      try { return await now.id } catch (e) {
        if (!now.blob) throw e
        return retry(now.blob)
      }
    },
  }
}
