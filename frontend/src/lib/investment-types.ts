// Fonte única dos tipos de investimento no frontend. Tem que bater com o enum
// InvestmentType do backend (schema.prisma) e com
// backend/src/utils/investment-types.ts.

export const INVESTMENT_TYPE_CODES = [
  "CDB",
  "LCI_LCA",
  "LC",
  "CRI_CRA",
  "DEBENTURES",
  "TREASURY",
  "SAVINGS",
  "STOCKS",
  "BDR",
  "ETF",
  "FII",
  "FIAGRO",
  "FUNDS",
  "PENSION",
  "CRYPTO",
  "COE",
  "INTERNATIONAL",
  "OTHER",
] as const;

export type InvestmentTypeCode = (typeof INVESTMENT_TYPE_CODES)[number];

/**
 * Família define quais campos o formulário mostra e como o valor é lido:
 * - fixed: renda fixa (valor aplicado, indexador + taxa, vencimento)
 * - treasury: Tesouro Direto (título, taxa, quantidade de títulos)
 * - unit: cotado (preço por cota/ação × quantidade, ticker)
 * - generic: valor aplicado + valor atual (fundos, previdência, cripto...)
 */
export type InvestmentFamily = "fixed" | "treasury" | "unit" | "generic";

export type InvestmentGroup = "Renda fixa" | "Renda variável" | "Outros";

export interface InvestmentTypeDef {
  code: InvestmentTypeCode;
  label: string;
  family: InvestmentFamily;
  group: InvestmentGroup;
  /** Rendimento isento de IR para pessoa física (usado como padrão no simulador) */
  taxExempt?: boolean;
  /** Placeholders do formulário */
  namePlaceholder: string;
  tickerPlaceholder?: string;
}

export const INVESTMENT_TYPES: InvestmentTypeDef[] = [
  // Renda fixa
  { code: "CDB", label: "CDB", family: "fixed", group: "Renda fixa", namePlaceholder: "Ex: CDB Inter 110% CDI" },
  { code: "LCI_LCA", label: "LCI/LCA", family: "fixed", group: "Renda fixa", taxExempt: true, namePlaceholder: "Ex: LCI Itaú 92% CDI" },
  { code: "LC", label: "LC (Letra de Câmbio)", family: "fixed", group: "Renda fixa", namePlaceholder: "Ex: LC Agibank 120% CDI" },
  { code: "CRI_CRA", label: "CRI/CRA", family: "fixed", group: "Renda fixa", taxExempt: true, namePlaceholder: "Ex: CRA Raízen IPCA+ 6%" },
  { code: "DEBENTURES", label: "Debêntures", family: "fixed", group: "Renda fixa", namePlaceholder: "Ex: Debênture PETR IPCA+ 7%" },
  { code: "TREASURY", label: "Tesouro Direto", family: "treasury", group: "Renda fixa", namePlaceholder: "Ex: Tesouro IPCA+ 2035" },
  { code: "SAVINGS", label: "Poupança", family: "generic", group: "Renda fixa", taxExempt: true, namePlaceholder: "Ex: Poupança Caixa" },
  // Renda variável (cotados)
  { code: "STOCKS", label: "Ações", family: "unit", group: "Renda variável", namePlaceholder: "Ex: Itaúsa", tickerPlaceholder: "Ex: ITSA4, BBAS3..." },
  { code: "BDR", label: "BDR", family: "unit", group: "Renda variável", namePlaceholder: "Ex: Apple BDR", tickerPlaceholder: "Ex: AAPL34, NVDC34..." },
  { code: "ETF", label: "ETF", family: "unit", group: "Renda variável", namePlaceholder: "Ex: IVVB11", tickerPlaceholder: "Ex: IVVB11, BOVA11..." },
  { code: "FII", label: "FII", family: "unit", group: "Renda variável", namePlaceholder: "Ex: MXRF11", tickerPlaceholder: "Ex: MXRF11, HGLG11..." },
  { code: "FIAGRO", label: "Fiagro", family: "unit", group: "Renda variável", namePlaceholder: "Ex: KNCA11", tickerPlaceholder: "Ex: KNCA11, SNAG11..." },
  // Outros
  { code: "FUNDS", label: "Fundos de investimento", family: "generic", group: "Outros", namePlaceholder: "Ex: Fundo Multimercado Verde" },
  { code: "PENSION", label: "Previdência (PGBL/VGBL)", family: "generic", group: "Outros", namePlaceholder: "Ex: VGBL Brasilprev" },
  { code: "CRYPTO", label: "Criptomoedas", family: "generic", group: "Outros", namePlaceholder: "Ex: Bitcoin", tickerPlaceholder: "Ex: BTC, ETH..." },
  { code: "COE", label: "COE", family: "generic", group: "Outros", namePlaceholder: "Ex: COE S&P 500 capital protegido" },
  { code: "INTERNATIONAL", label: "Exterior", family: "generic", group: "Outros", namePlaceholder: "Ex: VOO na Avenue", tickerPlaceholder: "Ex: VOO, AAPL..." },
  { code: "OTHER", label: "Personalizado", family: "generic", group: "Outros", namePlaceholder: "Ex: Consórcio, ouro, CPR..." },
];

const TYPE_BY_CODE = new Map<string, InvestmentTypeDef>(
  INVESTMENT_TYPES.map((def) => [def.code, def]),
);

export const INVESTMENT_GROUPS: InvestmentGroup[] = ["Renda fixa", "Renda variável", "Outros"];

export function getInvestmentTypeDef(type: string): InvestmentTypeDef | undefined {
  return TYPE_BY_CODE.get(type);
}

export function getInvestmentFamily(type: string): InvestmentFamily {
  return TYPE_BY_CODE.get(type)?.family ?? "generic";
}

/** Cotado: `amount` é o preço por cota/ação e o valor real é amount × quantity */
export function isUnitPricedType(type: string): boolean {
  return getInvestmentFamily(type) === "unit";
}

export const FIXED_INCOME_TYPES = new Set<string>(
  INVESTMENT_TYPES.filter((def) => def.group === "Renda fixa").map((def) => def.code),
);

/**
 * Rótulo do tipo. Para o tipo personalizado (OTHER), o nome escolhido pelo
 * usuário fica em `category` e vira o rótulo.
 */
export function getInvestmentTypeLabel(type: string, category?: string | null): string {
  if (type === "OTHER") {
    const custom = category?.trim();
    return custom ? custom : "Outros";
  }
  return TYPE_BY_CODE.get(type)?.label ?? type;
}

/**
 * Chave usada para filtrar/agrupar por tipo. Tipos personalizados com nomes
 * diferentes viram grupos diferentes ("OTHER:Consórcio", "OTHER:Ouro").
 */
export function getInvestmentTypeKey(inv: { investment_type: string; category?: string | null }): string {
  if (inv.investment_type === "OTHER" && inv.category?.trim()) {
    return `OTHER:${inv.category.trim()}`;
  }
  return inv.investment_type;
}

export function getInvestmentTypeKeyLabel(key: string): string {
  if (key.startsWith("OTHER:")) return key.slice("OTHER:".length);
  return getInvestmentTypeLabel(key);
}

// Indexador da renda fixa — guardado em `category` (CDB, LCI/LCA, LC, CRI/CRA,
// Debêntures). Sem indexador cadastrado, a taxa segue a heurística antiga
// (≥ 50 = % do CDI).
export const FIXED_INCOME_INDEXERS = [
  { value: "CDI", label: "% do CDI", ratePlaceholder: "Ex: 110" },
  { value: "PREFIXADO", label: "Prefixado (% a.a.)", ratePlaceholder: "Ex: 13,5" },
  { value: "IPCA", label: "IPCA + (% a.a.)", ratePlaceholder: "Ex: 6,5" },
] as const;

export type FixedIncomeIndexer = (typeof FIXED_INCOME_INDEXERS)[number]["value"];

export function formatRate(rate: number, type: string, category?: string | null): string {
  const family = getInvestmentFamily(type);
  if (family === "fixed") {
    if (category === "CDI") return `${rate}% do CDI`;
    if (category === "IPCA") return `IPCA + ${rate}%`;
    if (category === "PREFIXADO") return `${rate}% a.a.`;
  }
  return `${rate}% a.a.`;
}
