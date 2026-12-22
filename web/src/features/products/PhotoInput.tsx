import { Camera, Images } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/ui'
import type { usePhoto } from './photo'

export function PhotoInput({ photo }: { photo: ReturnType<typeof usePhoto> }) {
  const [over, setOver] = useState(false)
  const take = (file: File | undefined) => { if (file) photo.choose(file) }
  return (
    <div className="prod-photo" data-over={over || undefined}
      onDragOver={(e) => { e.preventDefault(); setOver(true) }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }}
      onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]) }}>
      <div className="prod-photo-frame">
        {photo.url ? <img src={photo.url} alt="Foto do produto" /> : <Camera size={44} strokeWidth={1.5} aria-hidden />}
        {photo.sending && <span className="prod-photo-status"><span className="spinner" aria-hidden />Enviando</span>}
      </div>
      <div className="prod-photo-actions">
        <FileButton className="prod-touch" capture onFile={take}><Camera aria-hidden />Tirar foto</FileButton>
        <FileButton onFile={take}><Images aria-hidden /><span className="prod-touch">Escolher da galeria</span><span className="prod-mouse">{photo.url ? 'Trocar foto' : 'Escolher foto'}</span></FileButton>
        {photo.url && <Button variant="quiet" onClick={photo.remove}>Remover foto</Button>}
        {!photo.url && <p className="field-hint prod-mouse">Ou arraste a foto para cá.</p>}
      </div>
      {photo.error && <p className="field-error" role="alert">{photo.error} {photo.canRetry && <button type="button" className="prod-link" onClick={photo.retry}>Enviar de novo</button>}</p>}
    </div>
  )
}

function FileButton({ children, className = '', capture, onFile }: { children: ReactNode; className?: string; capture?: boolean; onFile: (file: File | undefined) => void }) {
  return (
    <label className={`btn btn-secondary prod-file ${className}`}>
      {children}
      <input type="file" accept="image/*" className="sr" capture={capture ? 'environment' : undefined} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = '' }} />
    </label>
  )
}
