import { useState } from 'react'
import { IconoLuna } from './Iconos'

/** Misma clave y colores que `public/tema.js`, que aplica el tema antes de que cargue la app. */
const CLAVE = 'don-antonio:tema'
const COLOR_BARRA = { claro: '#23483A', oscuro: '#10201A' }

function aplicarTema(oscuro: boolean) {
  const tema = oscuro ? 'oscuro' : 'claro'
  document.documentElement.dataset.tema = tema
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COLOR_BARRA[tema])
  try {
    localStorage.setItem(CLAVE, tema)
  } catch {
    // Sin almacenamiento disponible: el cambio vale solo para esta visita.
  }
}

/** Interruptor de modo noche. Arranca en claro salvo que se haya elegido oscuro antes. */
export default function ThemeToggle() {
  const [oscuro, setOscuro] = useState(() => document.documentElement.dataset.tema === 'oscuro')

  function alternar() {
    aplicarTema(!oscuro)
    setOscuro(!oscuro)
  }

  return (
    <button
      type="button" role="switch" aria-checked={oscuro} aria-label="Modo noche" title="Modo noche"
      className="btn secundario tema-toggle" onClick={alternar}
    >
      <IconoLuna />
    </button>
  )
}
