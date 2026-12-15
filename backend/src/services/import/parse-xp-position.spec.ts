import { describe, expect, it } from "vitest"
import { isXpPosition, parseXpPosition, parseXpRate, stockType } from "./parse-xp-position"
import { buildXpImportPlan, type PlanInvestment } from "./xp-import-plan"
import type { Cell } from "./parse-investment-spreadsheet"

// Linhas no formato que o leitor de .xlsx devolve para a posição da XP
// (células mescladas repetem o texto). Dados fictícios.
const B = [" ", " ", " ", " ", " ", " ", " "]
const ROWS: Cell[][] = [
  [" ", null, null, null, null, "Conta: 1 | Data da consulta: 07/10/2026 | Data da Posição Histórica: 30/06/2026"],
  ["Fulano, este é o seu patrimônio", "Total investido histórico"],
  B,
  ["Ações", "Ações", "Ações", "Ações", "Ações", "Ações", "R$ 1.300,00"],
  B,
  ["3,8% | Renda Variável Brasil", "Saldo", "% Alocação", "Rentabilidade", "Preço médio", "Último preço (R$)", "Qtd. total"],
  ["VALE3", "R$ 1.000,00", "1%", "0%", "R$ 0,00", "R$ 50,00", "20"],
  ["AAPL34", "R$ 300,00", "1%", "0%", "R$ 0,00", "R$ 30,00", "10"],
  ["VULC3", "R$ 0,00", "0%", "0%", "R$ 0,00", "R$ 14,14", "0"],
  B,
  ["Fundos de Investimentos", "Fundos de Investimentos", "", "", "", "", "R$ 10.500,00"],
  B,
  ["62,4% | Pós-Fixado", "", "", "Saldo", "% Alocação", "Valor aplicado", "Saldo líquido"],
  ["Fundo Exemplo RF", "", "", "R$ 10.500,00", "15%", "R$ 10.000,00", "R$ 10.400,00"],
  B,
  ["Renda Fixa", "Renda Fixa", "", "", "", "", "R$ 20.000,00"],
  B,
  ["7,8% | Prefixado", "Saldo a mercado", "% Alocação", "Valor aplicado", "Valor aplicado original", "Rentabilidade a mercado", "Data aplicação", "Data vencimento", "Quantidade", "Preço Unitário", "IR", "IOF", "Saldo líquido"],
  ["CDB BANCO X - FEV/2028", "R$ 20.000,00", "7%", "R$ 19.000,00", "R$ 0,00", "+ 13,30%", "24/02/2026", "24/02/2028", "19", "R$ 1.052,63", "R$ 175,00", "R$ 0,00", "R$ 19.825,00"],
  B,
  ["Posição de Fundos Imobiliários", "", "", "", "", "", "R$ 900,00"],
  B,
  ["3,5% | Fundos Listados", null, "Saldo", "% Alocação", "Preço médio (abertura)", "Última cotação", "Quantidade de Cotas"],
  ["KNCR11", "", "R$ 900,00", "1%", "R$ 0,00", "R$ 100,00", "9"],
]

describe("parseXpPosition", () => {
  const pos = parseXpPosition(ROWS)

  it("reconhece a planilha e a data da posição", () => {
    expect(isXpPosition(ROWS)).toBe(true)
    expect(isXpPosition([["Data", "Valor"]])).toBe(false)
    expect(pos.positionDate?.toISOString().slice(0, 10)).toBe("2026-06-30")
  })

  it("lê cada bloco com as colunas dele e pula posição zerada", () => {
    expect(pos.assets.map((a) => [a.kind, a.name])).toEqual([
      ["stock", "VALE3"],
      ["stock", "AAPL34"],
      ["fund", "Fundo Exemplo RF"],
      ["fixed", "CDB BANCO X - FEV/2028"],
      ["fii", "KNCR11"],
    ])
    const cdb = pos.assets[3]
    expect([cdb.gross, cdb.net, cdb.applied]).toEqual([20000, 19825, 19000])
    expect(cdb.maturityDate?.toISOString().slice(0, 10)).toBe("2028-02-24")
    expect([pos.assets[4].quantity, pos.assets[4].price]).toEqual([9, 100])
  })

  it("entende as taxas da XP", () => {
    expect(parseXpRate("112,25% CDI")).toEqual({ indexer: "CDI", rate: 112.25 })
    expect(parseXpRate("IPC-A + 9,50%")).toEqual({ indexer: "IPCA", rate: 9.5 })
    expect(parseXpRate("+ 13,30%", "Prefixado")).toEqual({ indexer: "PREFIXADO", rate: 13.3 })
    expect(stockType("AAPL34")).toBe("BDR")
    expect(stockType("BPAC11")).toBe("STOCKS")
  })
})

describe("buildXpImportPlan", () => {
  const pos = parseXpPosition(ROWS)

  it("sem nada cadastrado, propõe cadastrar tudo com o tipo certo", () => {
    const plan = buildXpImportPlan(pos, [])
    expect(plan.matched).toHaveLength(0)
    expect(plan.toCreate.map((t) => t.body.investment_type)).toEqual(["STOCKS", "BDR", "FII", "CDB", "FUNDS"])
    const cdb = plan.toCreate.find((t) => t.body.investment_type === "CDB")!.body
    expect(cdb).toMatchObject({ amount: 19000, gross_yield: 20000, net_value: 19825, category: "PREFIXADO", interest_rate: 13.3, purchase_date: "2026-02-24", maturity_date: "2028-02-24" })
    expect(plan.toCreate[0].body).toMatchObject({ ticker: "VALE3", quantity: 20, amount: 50, gross_yield: 1000 })
  })

  it("reimportar depois de cadastrar só atualiza, sem duplicar", () => {
    const first = buildXpImportPlan(pos, [])
    const created: PlanInvestment[] = first.toCreate.map((t, i) => ({
      id: String(i),
      name: t.body.name,
      investment_type: t.body.investment_type,
      status: "ACTIVE",
      ticker: t.body.ticker ?? null,
      amount: t.body.amount,
      quantity: t.body.quantity ?? null,
      purchase_date: t.body.purchase_date ? new Date(`${t.body.purchase_date}T12:00:00Z`) : null,
      maturity_date: t.body.maturity_date ? new Date(`${t.body.maturity_date}T12:00:00Z`) : null,
      gross_yield: t.body.gross_yield ?? null,
      net_value: t.body.net_value ?? null,
    }))
    const again = buildXpImportPlan(pos, created)
    expect(again.toCreate).toHaveLength(0)
    expect(again.priceUpdates.map((p) => p.ticker)).toEqual(["VALE3", "AAPL34", "KNCR11"])
    expect(again.matched.map((m) => m.paper).sort()).toEqual(["CDB BANCO X - FEV/2028", "Fundo Exemplo RF"])
  })
})
