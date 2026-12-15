import rows from './translations.json'

// Each row in translations.json has one entry per language, in this order.
export const additionalLanguages = ['ja', 'ko', 'es', 'pt-BR', 'fr', 'de', 'tr', 'ru', 'ar'] as const
export const translations: Readonly<Record<string, readonly string[]>> = rows
