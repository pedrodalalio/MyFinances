import { describe, expect, it } from "vitest"
import { parseItauStatement } from "./parse-pdf"

// Texto no formato que o pdf-parse extrai do PDF do Itaú (dados fictícios)
const ITAU_TEXT = [
  "FULANO DE TAL",
  "Extrato conta corrente",
  "Lançamentos",
  "DataLançamentosDescriçãoValor (R$)Saldo (R$)",
  "15/12/2026",
  "PIX ENVIADOMARIA DA SILVA",
  "-474,91",
  "15/12/2026",
  "PIX DEVOLVIDOLOJA EXEMPLO DE",
  "PAGAMENTO LTDA",
  "474,91",
  "14/12/2026",
  "3.498,55",
  "14/12/2026",
  "PAGAMENTO DE PIX QR",
  "CODE",
  "MC DONALD'S",
  "-87,60",
  "",
  "DataLançamentosDescriçãoValor (R$)Saldo (R$)",
  "10/12/2026",
  "PAGAMENTO DE BOLETOIMOBILIARIA EXEMPLO LTDA",
  "-1.352,34",
  "07/12/2026",
  "SAÍDAPAGAMENTOCONTA",
  "COPASA",
  "-31,94",
  "28/11/2026",
  "SALÁRIOEMPRESA EXEMPLO LTDA",
  "7.256,16",
  "29/11/2026",
  "6.447,24",
  "Posição consolidada",
  "Descrição Valor",
  "01/12/2026",
  "Algo depois do fim",
  "-1,00",
].join("\n")

describe("parseItauStatement", () => {
  const result = parseItauStatement(ITAU_TEXT)

  it("lê os lançamentos e ignora saldos do dia e o que vem depois da tabela", () => {
    expect(result).toHaveLength(6)
  })

  it("separa o tipo do nome e junta descrições de várias linhas", () => {
    expect(result.map((t) => t.description)).toEqual([
      "PIX ENVIADO - MARIA DA SILVA",
      "PIX DEVOLVIDO - LOJA EXEMPLO DE PAGAMENTO LTDA",
      "PAGAMENTO DE PIX QR CODE - MC DONALD'S",
      "PAGAMENTO DE BOLETO - IMOBILIARIA EXEMPLO LTDA",
      "SAÍDA - PAGAMENTOCONTA COPASA",
      "SALÁRIO - EMPRESA EXEMPLO LTDA",
    ])
  })

  it("valor com sinal negativo é saída; sem sinal é entrada", () => {
    expect(result.map((t) => [t.amount, t.isCredit])).toEqual([
      [474.91, false],
      [474.91, true],
      [87.6, false],
      [1352.34, false],
      [31.94, false],
      [7256.16, true],
    ])
  })

  it("usa a data do lançamento", () => {
    expect(result[0].date.toISOString().slice(0, 10)).toBe("2026-12-15")
    expect(result[5].date.toISOString().slice(0, 10)).toBe("2026-11-28")
  })

  it("texto sem a tabela do Itaú não gera nada", () => {
    expect(parseItauStatement("01/06/2026Pix enviado - Fulano-R$ 15,00")).toEqual([])
  })
})
