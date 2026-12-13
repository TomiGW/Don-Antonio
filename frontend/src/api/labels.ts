import { api } from './client'
import type { Tipo } from './products'

export interface LabelInput { codigo?: string; nombre?: string; peso_g?: number }

export interface LabelPreview {
  codigo: string
  nombre: string
  tipo: Tipo
  peso_g: number | null
  precio: number
  precio_kg: number | null
}

export interface LabelResult {
  codigo: string
  nombre: string
  peso_g: number | null
  precio: number
  precio_kg: number | null
  impreso: true
}

/** Calcula el valor de la etiqueta (el backend es la única fuente del cálculo) sin imprimir. */
export const previewLabel = (input: LabelInput) => api<LabelPreview>('POST', '/labels/preview', input)

export const printLabel = (input: LabelInput) => api<LabelResult>('POST', '/labels', input)

export const PESO_MIN_G = 100
export const PESO_MAX_G = 50000
