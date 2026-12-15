import {
  normalizeHeader,
  parseAmount,
  parseCellDate,
  type Cell,
} from "./parse-investment-spreadsheet"

// Leitor da "Posição Detalhada (Histórica)" da XP em .xlsx (aba "Sua carteira").
//
// A planilha é um relatório, não uma tabela: blocos por classe de ativo, cada
// um com um título ("Ações", "Fundos de Investimentos", "Renda Fixa",
// "Posição de Fundos Imobiliários"...), seguido de um ou mais sub-blocos com
// cabeçalho próprio ("3,8% | Renda Variável Brasil", "Saldo", "Qtd. total"...)
// e as linhas de ativos até uma linha em branco. As colunas mudam de bloco
// para bloco, por isso o mapeamento é feito a cada cabeçalho.

export type XpAssetKind = "stock" | "fii" | "fund" | "fixed" | "treasury" | "pension" | "other"

export interface XpAsset {
  kind: XpAssetKind
  section: string // "Renda Fixa"
  subsection: string // "Pós-Fixado", "Inflação", "Fundos Listados"...
  name: string // ticker para ações/FIIs, nome do produto nos demais
  gross: number // saldo (a mercado)
  net: number | null // saldo líquido, quando o bloco traz
  applied: number | null // valor aplicado, quando o bloco traz
  quantity: number | null
  price: number | null // último preço / cotação
  averagePrice: number | null // preço médio (a XP manda 0 na posição histórica)
  purchaseDate: Date | null
  maturityDate: Date | null
  rateText: string // "112,25% CDI", "IPC-A + 9,50%", "+ 13,30%"
}

export interface XpPosition {
  positionDate: Date | null
  assets: XpAsset[]
}

type Col =
  | "gross"
  | "net"
  | "applied"
  | "quantity"
  | "price"
  | "averagePrice"
  | "purchaseDate"
  | "maturityDate"
  | "rate"

const text = (cell: Cell): string => (cell == null ? "" : String(cell).trim())
const isBlankRow = (row: Cell[]) => row.every((c) => text(c) === "")

/** A planilha é a posição da XP? */
export function isXpPosition(rows: Cell[][]): boolean {
  return rows.slice(0, 10).some((row) =>
    row.some((c) => /posi[cç][aã]o hist[oó]rica|este [eé] o seu patrim[oô]nio/i.test(text(c))),
  )
}

function classifyColumn(raw: Cell): Col | null {
  const h = normalizeHeader(raw)
  if (!h) return null
  if (/^saldo liquido/.test(h)) return "net"
  if (/^saldo/.test(h)) return "gross" // "Saldo", "Saldo a mercado"
  if (/^valor aplicado$/.test(h)) return "applied" // ignora "Valor aplicado original"
  if (/^data (de )?aplicacao/.test(h)) return "purchaseDate"
  if (/^data (de )?vencimento/.test(h)) return "maturityDate"
  if (/^preco medio/.test(h)) return "averagePrice"
  if (/^ultimo preco|^ultima cotacao|^preco unitario/.test(h)) return "price"
  if (/^qtd|^quantidade/.test(h)) return "quantity"
  if (/^rentabilidade a mercado|^taxa/.test(h)) return "rate"
  return null
}

function sectionKind(section: string): XpAssetKind {
  const s = normalizeHeader(section)
  if (/imobiliario/.test(s)) return "fii"
  if (/acoes|renda variavel/.test(s)) return "stock"
  if (/tesouro/.test(s)) return "treasury"
  if (/previdencia/.test(s)) return "pension"
  if (/renda fixa/.test(s)) return "fixed"
  if (/fundo/.test(s)) return "fund"
  return "other"
}

// Título de bloco: texto na 1ª coluna e só o total (R$) no fim, sem
// cabeçalhos. A célula do título é mesclada e o leitor repete o texto nas
// colunas da mescla, por isso as repetições são descartadas.
function asSectionTitle(row: Cell[]): string | null {
  const first = text(row[0])
  if (!first || /\|/.test(first)) return null
  const others = row
    .slice(1)
    .map(text)
    .filter((v) => v && v !== first)
  if (others.length !== 1 || !/^R\$/.test(others[0])) return null
  return first
}

export function parseXpPosition(rows: Cell[][]): XpPosition {
  let positionDate: Date | null = null
  for (const row of rows.slice(0, 5)) {
    for (const c of row) {
      const m = text(c).match(/Posi[cç][aã]o Hist[oó]rica:\s*(\d{2}\/\d{2}\/\d{4})/i)
      if (m) positionDate = parseCellDate(m[1])
    }
  }

  const assets: XpAsset[] = []
  let section = ""
  let subsection = ""
  let cols: Partial<Record<Col, number>> | null = null

  for (const row of rows) {
    if (isBlankRow(row)) {
      cols = null // fim do sub-bloco
      continue
    }

    const title = asSectionTitle(row)
    if (title) {
      section = title
      cols = null
      continue
    }

    // Cabeçalho de sub-bloco: "x% | Nome" na 1ª coluna e colunas reconhecíveis
    const first = text(row[0])
    if (/\|/.test(first)) {
      const map: Partial<Record<Col, number>> = {}
      row.forEach((cell, idx) => {
        const col = classifyColumn(cell)
        if (col && map[col] === undefined) map[col] = idx
      })
      if (map.gross !== undefined) {
        subsection = first.split("|").slice(1).join("|").trim()
        cols = map
      }
      continue
    }

    if (!cols || !first) continue

    const at = (c: Col): Cell => (cols![c] === undefined ? null : (row[cols![c]!] ?? null))
    const num = (c: Col) => parseAmount(at(c))

    const gross = num("gross")
    if (gross == null) continue

    const quantity = num("quantity")
    // Posição zerada (ativo vendido que a XP ainda lista)
    if (gross <= 0 && (quantity == null || quantity <= 0)) continue

    const kind = sectionKind(section)
    assets.push({
      kind,
      section,
      subsection,
      name: kind === "stock" || kind === "fii" ? first.toUpperCase() : first,
      gross,
      net: num("net"),
      applied: num("applied"),
      quantity,
      price: num("price"),
      averagePrice: num("averagePrice"),
      purchaseDate: parseCellDate(at("purchaseDate")),
      maturityDate: parseCellDate(at("maturityDate")),
      rateText: text(at("rate")),
    })
  }

  return { positionDate, assets }
}

// ---------------------------------------------------------------------------
// Conversão para o cadastro do app

export interface ParsedRate {
  indexer: "CDI" | "IPCA" | "PREFIXADO" | null
  rate: number | null
}

/** "112,25% CDI" · "IPC-A + 9,50%" · "+ 13,30%" · "13,30% a.a." */
export function parseXpRate(rateText: string, subsection = ""): ParsedRate {
  const t = rateText.replace(/\s+/g, " ").trim()
  const number = (s: string) => {
    const n = parseAmount(s)
    return n == null ? null : n
  }
  let m = t.match(/^([\d.,]+)\s*%\s*(do\s*)?CDI/i)
  if (m) return { indexer: "CDI", rate: number(m[1]) }
  m = t.match(/IPC-?A\s*\+\s*([\d.,]+)\s*%/i)
  if (m) return { indexer: "IPCA", rate: number(m[1]) }
  m = t.match(/^\+?\s*([\d.,]+)\s*%/)
  if (m) {
    const sub = normalizeHeader(subsection)
    const indexer = /infla/.test(sub) ? "IPCA" : /pos/.test(sub) ? "CDI" : "PREFIXADO"
    return { indexer, rate: number(m[1]) }
  }
  return { indexer: null, rate: null }
}

/** Tipo do app para um título de renda fixa, pelo nome ("CDB PICPAY - FEV/2028") */
export function fixedIncomeType(name: string): string {
  const n = name.trim().toUpperCase()
  if (/^CDB\b/.test(n)) return "CDB"
  if (/^(LCI|LCA|LCD)\b/.test(n)) return "LCI_LCA"
  if (/^LC\b/.test(n)) return "LC"
  if (/^(CRI|CRA)\b/.test(n)) return "CRI_CRA"
  if (/^DEB/.test(n)) return "DEBENTURES"
  if (/TESOURO|^NTN|^LTN|^LFT/.test(n)) return "TREASURY"
  return "OTHER"
}

/** Título do Tesouro no formato do app (category do TREASURY) */
export function treasuryCategory(name: string): string {
  const n = normalizeHeader(name)
  const semestral = /semestra/.test(n)
  if (/selic/.test(n)) return "SELIC"
  if (/renda/.test(n)) return "RENDA_MAIS"
  if (/educa/.test(n)) return "EDUCA_MAIS"
  if (/ipca/.test(n)) return semestral ? "IPCA_SEMESTRAL" : "IPCA"
  return semestral ? "PREFIXADO_SEMESTRAL" : "PREFIXADO"
}

/** Ticker de BDR termina em 32–35 ou 39 (ex.: AAPL34, AURA33) */
export function stockType(ticker: string): "STOCKS" | "BDR" {
  return /^[A-Z]{4}3[2-59]$/.test(ticker) ? "BDR" : "STOCKS"
}
