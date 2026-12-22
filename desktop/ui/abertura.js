const INTERVALO = 5000
const AVISOS = {
  'sem-internet': 'Sem internet no momento. Tentando de novo...',
  'fora-do-ar': 'A Básica não respondeu agora. Tentando de novo...',
}

const estado = document.querySelector('#estado')
const botao = document.querySelector('#tentar')
let tentando = false
let espera

function dizer(texto) {
  if (estado.textContent !== texto) estado.textContent = texto
}

async function tentar() {
  if (tentando) return
  tentando = true
  clearTimeout(espera)
  try {
    location.replace(await window.__TAURI_INTERNALS__.invoke('conectar'))
  } catch (motivo) {
    dizer(AVISOS[motivo] ?? AVISOS['fora-do-ar'])
    botao.hidden = false
    tentando = false
    espera = setTimeout(tentar, INTERVALO)
  }
}

botao.addEventListener('click', () => {
  dizer('Tentando agora...')
  clearTimeout(espera)
  espera = setTimeout(tentar, 600)
})
addEventListener('online', tentar)
tentar()
