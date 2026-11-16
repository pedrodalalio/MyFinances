import { useQuery } from "@tanstack/react-query";

import { api } from "@/utils/api";
import { queryKeys } from "@/lib/query";
import type { FiiIncomeData } from "@/components/FiiIncomePanel";

// Proventos já recebidos por ticker de FII, desde a compra de cada lote.
// O backend estima cruzando a data de compra com a data-com de cada provento
// (os proventos caem na XP, fora do app). Mesma query da aba "Proventos FII",
// então o cache é compartilhado e não dispara scraping extra.
export function useFiiReceived(enabled = true) {
  const query = useQuery<FiiIncomeData>({
    queryKey: queryKeys.fiiIncome,
    queryFn: async () => (await api.get("/investments/fii-income")).data,
    enabled,
  });

  const byTicker: Record<string, number> = {};
  for (const fund of query.data?.funds ?? []) {
    byTicker[fund.ticker.toUpperCase()] = fund.received_total;
  }

  return { byTicker, isReady: !!query.data };
}
