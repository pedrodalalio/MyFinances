import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { api } from "@/utils/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { formatRate, getInvestmentTypeLabel, isUnitPricedType } from "@/lib/investment-types";
import { formatCurrency } from "../types";
import { useInvalidateInvestments } from "../hooks/useInvestments";

export interface XpToCreate {
  key: string;
  group: string;
  body: {
    name: string;
    investment_type: string;
    amount: number;
    gross_yield?: number;
    net_value?: number;
    quantity?: number;
    ticker?: string;
    category?: string;
    interest_rate?: number;
    purchase_date?: string;
    maturity_date?: string;
    broker: string;
  };
}

interface XpCreateDialogProps {
  items: XpToCreate[];
  positionDate: string | null;
  onClose: () => void;
}

const GROUP_ORDER = ["Renda fixa", "Fundos", "Ações", "FIIs"];

const formatDate = (iso: string) => iso.split("-").reverse().join("/");

// Lista o que a planilha da XP tem e o app ainda não: o usuário escolhe o que
// cadastrar e o app cria um a um pelo mesmo endpoint do formulário.
export function XpCreateDialog({ items, positionDate, onClose }: XpCreateDialogProps) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const invalidate = useInvalidateInvestments();
  const open = items.length > 0;

  useEffect(() => {
    setSelected(new Set(items.map((item) => item.key)));
    setProgress(null);
  }, [items]);

  const groups = useMemo(() => {
    const map = new Map<string, XpToCreate[]>();
    for (const item of items) {
      map.set(item.group, [...(map.get(item.group) ?? []), item]);
    }
    return [...map.entries()].sort(
      ([a], [b]) =>
        (GROUP_ORDER.indexOf(a) + 1 || 99) - (GROUP_ORDER.indexOf(b) + 1 || 99),
    );
  }, [items]);

  const chosen = items.filter((item) => selected.has(item.key));
  const chosenTotal = chosen.reduce((sum, item) => sum + (item.body.gross_yield ?? 0), 0);
  const running = progress !== null;

  const toggle = (keys: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const key of keys) {
        if (on) next.add(key);
        else next.delete(key);
      }
      return next;
    });

  const create = async () => {
    setProgress({ done: 0, total: chosen.length });
    const failed: string[] = [];
    for (let i = 0; i < chosen.length; i++) {
      try {
        await api.post("/monthly-investments", chosen[i].body);
      } catch {
        failed.push(chosen[i].body.name);
      }
      setProgress({ done: i + 1, total: chosen.length });
    }
    invalidate();
    const ok = chosen.length - failed.length;
    if (ok > 0) toast.success(`${ok} investimento${ok === 1 ? "" : "s"} cadastrado${ok === 1 ? "" : "s"}`);
    if (failed.length > 0) {
      toast.error(`Não foi possível cadastrar: ${failed.join(", ")}`);
      // Mantém só os que falharam para tentar de novo
      setSelected(new Set(chosen.filter((c) => failed.includes(c.body.name)).map((c) => c.key)));
      setProgress(null);
      return;
    }
    onClose();
  };

  const detail = (item: XpToCreate) => {
    const b = item.body;
    if (isUnitPricedType(b.investment_type)) {
      return `${b.quantity} × ${formatCurrency(b.amount)}`;
    }
    const parts: string[] = [];
    if (b.interest_rate != null) parts.push(formatRate(b.interest_rate, b.investment_type, b.category));
    if (b.maturity_date) parts.push(`vence ${formatDate(b.maturity_date)}`);
    parts.push(`aplicado ${formatCurrency(b.amount)}`);
    return parts.join(" · ");
  };

  return (
    <Dialog open={open} onOpenChange={(value) => !value && !running && onClose()}>
      <DialogContent className="sm:max-w-[680px] max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Cadastrar investimentos da XP</DialogTitle>
          <DialogDescription>
            {items.length} ativo{items.length === 1 ? "" : "s"} da planilha ainda não
            {items.length === 1 ? " está" : " estão"} no app
            {positionDate ? `. Valores da posição de ${formatDate(positionDate)}` : ""}. Desmarque o
            que não quiser cadastrar.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 space-y-5 overflow-y-auto pr-1">
          {groups.map(([group, groupItems]) => {
            const keys = groupItems.map((item) => item.key);
            const allOn = keys.every((key) => selected.has(key));
            return (
              <div key={group} className="space-y-2">
                <label className="flex items-center gap-2 text-sm font-semibold">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={allOn}
                    disabled={running}
                    onChange={(e) => toggle(keys, e.target.checked)}
                  />
                  {group}
                  <span className="font-normal text-muted-foreground">({groupItems.length})</span>
                </label>
                <div className="divide-y rounded-lg border">
                  {groupItems.map((item) => (
                    <label
                      key={item.key}
                      className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-muted/40"
                    >
                      <input
                        type="checkbox"
                        className="size-4 shrink-0 accent-primary"
                        checked={selected.has(item.key)}
                        disabled={running}
                        onChange={(e) => toggle([item.key], e.target.checked)}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate font-medium">{item.body.name}</span>
                          <Badge variant="outline" className="shrink-0 text-[10px]">
                            {getInvestmentTypeLabel(item.body.investment_type, item.body.category)}
                          </Badge>
                        </div>
                        <p className="truncate text-xs text-muted-foreground">{detail(item)}</p>
                      </div>
                      <span className="shrink-0 tabular-nums font-medium">
                        {formatCurrency(item.body.gross_yield ?? item.body.amount)}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        {running && (
          <div className="space-y-1">
            <Progress value={(progress.done / Math.max(1, progress.total)) * 100} />
            <p className="text-xs text-muted-foreground">
              Cadastrando {progress.done} de {progress.total}…
            </p>
          </div>
        )}

        <DialogFooter className="items-center gap-2 sm:justify-between">
          <p className="text-sm text-muted-foreground">
            {chosen.length} selecionado{chosen.length === 1 ? "" : "s"} · {formatCurrency(chosenTotal)}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClose} disabled={running}>
              Agora não
            </Button>
            <Button onClick={() => void create()} disabled={running || chosen.length === 0}>
              Cadastrar {chosen.length}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
