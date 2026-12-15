import { isUnitPricedType } from "@/utils/investment-types"
import { matchInvestmentHoldings } from "./match-investment-holdings"
import type { ParsedInvestmentHolding } from "./parse-investment-statement"
import { normalizeHeader } from "./parse-investment-spreadsheet"
import {
  fixedIncomeType,
  parseXpRate,
  stockType,
  treasuryCategory,
  type XpAsset,
  type XpPosition,
} from "./parse-xp-position"

// Transforma a posição da XP em um plano: o que atualiza investimentos já
// cadastrados e o que falta cadastrar. Não grava nada; o front mostra para o
// usuário conferir.

export interface PlanInvestment {
  id: string
  name: string
  investment_type: string
  status: string
  ticker: string | null
  amount: unknown
  quantity: unknown
  purchase_date: Date | null
  maturity_date: Date | null
  gross_yield: unknown
  net_value: unknown
}

export interface XpMatched {
  investmentId: string
  name: string
  paper: string
  previousGross: number | null
  newGross: number
  newNet: number
}

export interface XpPriceUpdate {
  ticker: string
  price: number
  quantityInXp: number | null
  quantityInApp: number | null
}

/** Corpo pronto para POST /monthly-investments */
export interface XpToCreate {
  key: string
  group: string // rótulo para a tela ("Ações", "Fundos", "Renda fixa", "FIIs")
  body: {
    name: string
    investment_type: string
    amount: number
    gross_yield?: number
    net_value?: number
    quantity?: number
    ticker?: string
    category?: string
    interest_rate?: number
    purchase_date?: string
    maturity_date?: string
    broker: string
  }
}

export interface XpImportPlan {
  positionDate: string | null
  matched: XpMatched[]
  priceUpdates: XpPriceUpdate[]
  toCreate: XpToCreate[]
}

const BROKER = "XP"
const isoDay = (d: Date) => d.toISOString().slice(0, 10)
const round2 = (n: number) => Math.round(n * 100) / 100
const numberOrNull = (v: unknown) => {
  const n = Number(v ?? NaN)
  return Number.isFinite(n) ? n : null
}
const sameName = (a: string, b: string) => normalizeHeader(a) === normalizeHeader(b)

function toHolding(a: XpAsset): ParsedInvestmentHolding {
  const purchaseDate = a.purchaseDate as Date
  return {
    paper: a.name,
    issuer: "",
    rate: a.rateText,
    purchaseDate,
    // Sem vencimento o casador espera a própria data de aplicação
    maturityDate: a.maturityDate ?? purchaseDate,
    applied: a.applied,
    gross: a.gross,
    ir: 0,
    iof: 0,
    net: a.net ?? a.gross,
  }
}

function unitBody(a: XpAsset, investmentType: string): XpToCreate["body"] {
  const quantity = a.quantity ?? 0
  // A posição histórica vem com preço médio zerado: sem custo de compra,
  // o valor investido fica igual ao de mercado na data da posição.
  const unitCost =
    a.averagePrice && a.averagePrice > 0
      ? a.averagePrice
      : a.price && a.price > 0
        ? a.price
        : quantity > 0
          ? a.gross / quantity
          : a.gross
  return {
    name: a.name,
    investment_type: investmentType,
    ticker: a.name,
    quantity,
    amount: round2(unitCost),
    gross_yield: round2(a.gross),
    broker: BROKER,
  }
}

function fixedBody(a: XpAsset): XpToCreate["body"] {
  const type = a.kind === "treasury" ? "TREASURY" : fixedIncomeType(a.name)
  const { indexer, rate } = parseXpRate(a.rateText, a.subsection)
  const category =
    type === "TREASURY"
      ? treasuryCategory(a.name)
      : type === "OTHER"
        ? "Renda fixa"
        : (indexer ?? undefined)
  return {
    name: a.name,
    investment_type: type,
    amount: round2(a.applied && a.applied > 0 ? a.applied : a.gross),
    gross_yield: round2(a.gross),
    net_value: a.net != null ? round2(a.net) : undefined,
    category,
    interest_rate: rate ?? undefined,
    purchase_date: a.purchaseDate ? isoDay(a.purchaseDate) : undefined,
    maturity_date: a.maturityDate ? isoDay(a.maturityDate) : undefined,
    broker: BROKER,
  }
}

function genericBody(a: XpAsset, investmentType: string): XpToCreate["body"] {
  return {
    name: a.name,
    investment_type: investmentType,
    amount: round2(a.applied && a.applied > 0 ? a.applied : a.gross),
    gross_yield: round2(a.gross),
    net_value: a.net != null ? round2(a.net) : undefined,
    broker: BROKER,
  }
}

export function buildXpImportPlan(
  position: XpPosition,
  investments: PlanInvestment[],
): XpImportPlan {
  const active = investments.filter((inv) => inv.status === "ACTIVE")
  const matched: XpMatched[] = []
  const priceUpdates: XpPriceUpdate[] = []
  const toCreate: XpToCreate[] = []
  const usedIds = new Set<string>()

  const pushMatched = (inv: PlanInvestment, a: XpAsset) => {
    usedIds.add(inv.id)
    matched.push({
      investmentId: inv.id,
      name: inv.name,
      paper: a.name,
      previousGross: numberOrNull(inv.gross_yield),
      newGross: round2(a.gross),
      newNet: round2(a.net ?? a.gross),
    })
  }

  // Ações, BDRs e FIIs: pelo ticker
  for (const a of position.assets.filter((x) => x.kind === "stock" || x.kind === "fii")) {
    const inv = active.find(
      (i) => isUnitPricedType(i.investment_type) && i.ticker?.toUpperCase() === a.name,
    )
    if (inv) {
      const price = a.price && a.price > 0 ? a.price : a.quantity ? a.gross / a.quantity : null
      if (price != null) {
        priceUpdates.push({
          ticker: a.name,
          price: round2(price),
          quantityInXp: a.quantity,
          quantityInApp: numberOrNull(inv.quantity),
        })
      }
      continue
    }
    const type = a.kind === "fii" ? "FII" : stockType(a.name)
    toCreate.push({ key: `${type}:${a.name}`, group: a.kind === "fii" ? "FIIs" : "Ações", body: unitBody(a, type) })
  }

  // Renda fixa e Tesouro: data de aplicação + valor aplicado (mesmo casador
  // do extrato em PDF); sem data, tenta pelo nome
  const fixedAssets = position.assets.filter((x) => x.kind === "fixed" || x.kind === "treasury")
  const dated = fixedAssets.filter((a) => a.purchaseDate)
  const candidates = active.filter(
    (i) => i.purchase_date != null && !isUnitPricedType(i.investment_type),
  )
  const result = matchInvestmentHoldings(dated.map(toHolding), candidates)
  const matchedPapers = new Set<ParsedInvestmentHolding>()
  for (const { investment, holding } of result.matched) {
    const asset = dated.find((a) => a.name === holding.paper && a.gross === holding.gross)!
    matchedPapers.add(holding)
    pushMatched(investment, asset)
  }
  for (const a of fixedAssets) {
    const wasMatched = [...matchedPapers].some((h) => h.paper === a.name && h.gross === a.gross)
    if (wasMatched) continue
    const byName = active.find((i) => !usedIds.has(i.id) && sameName(i.name, a.name))
    if (byName) {
      pushMatched(byName, a)
      continue
    }
    toCreate.push({ key: `RF:${a.name}:${a.purchaseDate ? isoDay(a.purchaseDate) : ""}`, group: "Renda fixa", body: fixedBody(a) })
  }

  // Fundos, previdência e o resto: pelo nome
  for (const a of position.assets.filter((x) => ["fund", "pension", "other"].includes(x.kind))) {
    const inv = active.find(
      (i) => !usedIds.has(i.id) && !isUnitPricedType(i.investment_type) && sameName(i.name, a.name),
    )
    if (inv) {
      pushMatched(inv, a)
      continue
    }
    const type = a.kind === "pension" ? "PENSION" : a.kind === "fund" ? "FUNDS" : "OTHER"
    const body = genericBody(a, type)
    if (type === "OTHER") body.category = a.section || "Outros"
    toCreate.push({ key: `${type}:${a.name}`, group: a.kind === "fund" ? "Fundos" : a.section || "Outros", body })
  }

  return {
    positionDate: position.positionDate ? isoDay(position.positionDate) : null,
    matched,
    priceUpdates,
    toCreate,
  }
}
