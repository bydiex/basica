/** Tira acento e maiúscula para "água" e "AGUA" serem a mesma busca. */
export const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
