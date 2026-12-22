import { LogOut } from 'lucide-react'
import { useState } from 'react'
import { signOut } from '@/api/session'
import { Button, toastError } from '@/ui'

export function SignOutButton() {
  const [busy, setBusy] = useState(false)
  const leave = () => { setBusy(true); signOut().catch((e) => { toastError(e); setBusy(false) }) }
  return <Button variant="secondary" busy={busy} onClick={leave}>{!busy && <LogOut aria-hidden />}Sair</Button>
}
