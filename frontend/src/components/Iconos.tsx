import type { ReactNode } from 'react'

/** Íconos de línea para botones sin texto (heredan el color del botón; el nombre accesible va en el botón). */
const Icono = ({ children }: { children: ReactNode }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)

export const IconoLapiz = () => <Icono><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16zM13.5 6.5l4 4" /></Icono>

export const IconoTacho = () => <Icono><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" /></Icono>

export const IconoImpresora = () => <Icono><path d="M7 9V3h10v6M7 17H4v-7a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v7h-3M7 14h10v7H7z" /></Icono>

export const IconoLuna = () => <Icono><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" /></Icono>

export const IconoCandado = ({ abierto }: { abierto: boolean }) => (
  <Icono>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d={abierto ? 'M8 11V7a4 4 0 0 1 8 0' : 'M8 11V7a4 4 0 0 1 8 0v4'} />
  </Icono>
)
