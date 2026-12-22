import { Button } from '@/ui'
import { AuthHead, Code } from './parts'

export const DesktopWaiting = ({ code, reopen, cancel }: { code: string; reopen: () => void; cancel: () => void }) => (
  <>
    <AuthHead title="Continue no navegador" focus>Abrimos uma página no seu navegador. Entre por lá e confira se ela mostra este mesmo código.</AuthHead>
    <Code value={code} />
    <p className="auth-status" role="status"><span className="spinner" aria-hidden />Esperando você confirmar no navegador</p>
    <div className="auth-actions">
      <Button variant="secondary" size="lg" block onClick={reopen}>Abrir o navegador de novo</Button>
      <Button variant="quiet" block onClick={cancel}>Voltar</Button>
    </div>
  </>
)

export const DesktopExpired = ({ busy, start, cancel }: { busy: boolean; start: () => void; cancel: () => void }) => (
  <>
    <AuthHead title="O tempo acabou" focus>O código só vale por alguns minutos. É só começar de novo que sai outro.</AuthHead>
    <div className="auth-actions">
      <Button size="lg" block busy={busy} onClick={start}>Tentar de novo</Button>
      <Button variant="quiet" block onClick={cancel}>Voltar</Button>
    </div>
  </>
)
