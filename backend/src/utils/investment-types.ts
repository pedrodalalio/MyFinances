// Fonte única dos tipos de investimento no backend. Tem que bater com o enum
// InvestmentType do schema.prisma e com frontend/src/lib/investment-types.ts.

export const INVESTMENT_TYPE_CODES = [
  // Renda fixa
  'CDB',
  'LCI_LCA',
  'LC',
  'CRI_CRA',
  'DEBENTURES',
  'TREASURY',
  'SAVINGS',
  // Renda variável (precificada por cota)
  'STOCKS',
  'BDR',
  'ETF',
  'FII',
  'FIAGRO',
  // Outros
  'FUNDS',
  'PENSION',
  'CRYPTO',
  'COE',
  'INTERNATIONAL',
  // Tipo personalizado: o nome que o usuário deu fica em `category`
  'OTHER',
] as const

export type InvestmentTypeCode = (typeof INVESTMENT_TYPE_CODES)[number]

// Cadastrados com valor unitário: `amount` é o preço da cota/ação e o
// desembolso real é amount × quantity.
const UNIT_PRICED_TYPES = new Set<string>(['STOCKS', 'BDR', 'ETF', 'FII', 'FIAGRO'])

// Renda fixa: rendimento acumula no saldo com base na taxa contratada.
export const FIXED_INCOME_TYPES = new Set<string>([
  'CDB',
  'LCI_LCA',
  'LC',
  'CRI_CRA',
  'DEBENTURES',
  'TREASURY',
  'SAVINGS',
])

export function isUnitPricedType(type: string): boolean {
  return UNIT_PRICED_TYPES.has(type)
}
