/** Formatos de presentación (es-AR, pesos argentinos, hora de Buenos Aires). */

const TIME_ZONE = 'America/Argentina/Buenos_Aires'

const moneyFormat = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2 })
const dateTimeFormat = new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short', timeZone: TIME_ZONE })

/** 1234.5 → "$ 1.234,50" */
export const formatMoney = (amount: number) => moneyFormat.format(amount)

/** Fecha ISO → "13/12/26, 14:30" (hora de Buenos Aires). */
export const formatDateTime = (iso: string) => dateTimeFormat.format(new Date(iso))

/** Minúsculas y sin tildes: para comparar textos como lo hace el backend. */
export const normalizeText = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/** Importe escrito con coma o punto → pesos; null si no es un importe. */
export const parseMoneyText = (text: string) => (/^\d+([.,]\d{1,2})?$/.test(text.trim()) ? Number(text.trim().replace(',', '.')) : null)
