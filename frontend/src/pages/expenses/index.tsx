import { ListSkeleton } from "@/components/LoadingSkeletons";
import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Plus, Wallet, Trash2, Edit, CheckCircle2, Circle } from "lucide-react";
import { toast } from "sonner";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "@/utils/api";
import { invalidateFinancialData, queryKeys } from "@/lib/query";
import QueryError from "@/components/QueryError";

import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/PageHeader";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const months = [
  { value: "01", label: "Janeiro" },
  { value: "02", label: "Fevereiro" },
  { value: "03", label: "Março" },
  { value: "04", label: "Abril" },
  { value: "05", label: "Maio" },
  { value: "06", label: "Junho" },
  { value: "07", label: "Julho" },
  { value: "08", label: "Agosto" },
  { value: "09", label: "Setembro" },
  { value: "10", label: "Outubro" },
  { value: "11", label: "Novembro" },
  { value: "12", label: "Dezembro" },
];


const paymentMethods = [
  { value: "PIX", label: "PIX" },
  { value: "CASH", label: "Dinheiro" },
  { value: "DEBIT_CARD", label: "Cartão de Débito" },
  { value: "BANK_TRANSFER", label: "Transferência Bancária" },
  { value: "OTHER", label: "Outro" },
];

const formatCurrency = (value: number): string => {
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
};

const formatDate = (dateString: string): string => {
  return new Date(dateString).toLocaleDateString("pt-BR", { timeZone: "UTC" });
};

const blankFormValues = () => ({
  name: "",
  description: "",
  amount: "",
  payment_method: "PIX",
  category: "",
  date: new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .split("T")[0],
  is_recurring: false,
  end_month: "",
  end_year: "",
});

const expenseSchema = z
  .object({
    name: z.string().min(1, "Nome é obrigatório"),
    description: z.string().optional(),
    amount: z.string().refine((val) => !isNaN(Number(val)) && Number(val) > 0, {
      message: "Valor deve ser um número positivo",
    }),
    payment_method: z.string().min(1, "Método de pagamento é obrigatório"),
    category: z.string().optional(),
    date: z.string().min(1, "Data é obrigatória"),
    is_recurring: z.boolean(),
    // Último mês/ano em que o gasto fixo se repete (vazios = sem prazo)
    end_month: z.string().optional(),
    end_year: z.string().optional(),
  })
  .refine(
    (values) => {
      if (!values.is_recurring) return true;
      return !!values.end_month === !!values.end_year;
    },
    {
      message: "Selecione mês e ano do término",
      path: ["end_month"],
    },
  )
  .refine(
    (values) => {
      if (!values.is_recurring || !values.end_month || !values.end_year)
        return true;
      return `${values.end_year}-${values.end_month}` >= values.date.slice(0, 7);
    },
    {
      message: "O término deve ser igual ou posterior ao início",
      path: ["end_month"],
    },
  );

type ExpenseFormValues = z.infer<typeof expenseSchema>;

interface Expense {
  id: string;
  name: string;
  description?: string;
  amount: string;
  payment_method: string;
  category?: string;
  month: string;
  year: number;
  date: string;
  created_at: string;
  is_recurring?: boolean;
  recurring_id?: string;
  recurring_end_month?: string | null;
  recurring_end_year?: number | null;
}

const ExpensesPage = () => {
  const queryClient = useQueryClient();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [deletingExpense, setDeletingExpense] = useState<Expense | null>(null);
  const [selectedPeriod, setSelectedPeriod] = useState(() => {
    const today = new Date();
    return `${today.getFullYear()}-${(today.getMonth() + 1).toString().padStart(2, "0")}`;
  });

  const selectedMonth = parseInt(selectedPeriod.split("-")[1]);
  const selectedYear = parseInt(selectedPeriod.split("-")[0]);

  const periodMonths = (() => {
    const result: { month: string; year: number; key: string }[] = [];
    const today = new Date();
    const start = new Date(today.getFullYear(), today.getMonth() - 11);
    const end = new Date(today.getFullYear(), today.getMonth() + 3);
    let current = new Date(start);
    while (current <= end) {
      const m = (current.getMonth() + 1).toString().padStart(2, "0");
      const y = current.getFullYear();
      result.push({ month: m, year: y, key: `${y}-${m}` });
      current.setMonth(current.getMonth() + 1);
    }
    return result;
  })();

  useEffect(() => {
    document.title = "Gastos | MyFinances";
  }, []);

  const form = useForm<ExpenseFormValues>({
    resolver: zodResolver(expenseSchema),
    defaultValues: blankFormValues(),
  });

  // Fecha o modal limpando o modo edição e o formulário, em qualquer caminho
  // de saída (X, ESC, cancelar, salvar) — senão "Novo gasto" reabre em edição.
  const closeDialog = () => {
    setIsDialogOpen(false);
    setEditingExpense(null);
    form.reset(blankFormValues());
  };

  const isRecurring = form.watch("is_recurring");

  // Anos oferecidos no "Repete até": do ano de início do gasto em diante
  const formStartYear =
    parseInt((form.watch("date") || "").slice(0, 4)) ||
    new Date().getFullYear();
  const endYearOptions = Array.from({ length: 12 }, (_, i) =>
    (formStartYear + i).toString(),
  );

  const selectedMonthStr = selectedMonth.toString().padStart(2, "0");

  // placeholderData mantém os dados do mês anterior na tela enquanto o novo
  // mês carrega (evita piscar o estado vazio ao trocar de período).
  const expensesQuery = useQuery({
    queryKey: queryKeys.expenses(selectedMonthStr, selectedYear),
    queryFn: async () => {
      const response = await api.get(
        `/expenses/${selectedMonthStr}/${selectedYear}`,
      );
      return (response.data.expenses || []) as Expense[];
    },
    placeholderData: keepPreviousData,
  });

  const checksQuery = useQuery({
    queryKey: queryKeys.paymentChecks(selectedMonthStr, selectedYear),
    queryFn: async () => {
      const response = await api.get(
        `/payment-checks/${selectedMonthStr}/${selectedYear}`,
      );
      return (response.data.checks || []) as string[];
    },
    placeholderData: keepPreviousData,
  });

  const expenses = expensesQuery.data ?? [];
  const paidKeys = checksQuery.data ?? [];
  const isError = expensesQuery.isError || checksQuery.isError;

  const retry = () => {
    expensesQuery.refetch();
    checksQuery.refetch();
  };

  // Invalida os gastos de todos os meses (fixos aparecem em vários), o recurso
  // de recorrentes e tudo que deriva do saldo.
  const invalidateExpenses = () => {
    queryClient.invalidateQueries({ queryKey: ["expenses"] });
    queryClient.invalidateQueries({ queryKey: queryKeys.recurringExpenses });
    invalidateFinancialData();
  };

  // Checklist de pagamentos: a chave usa o id do template do gasto fixo, então
  // a marcação sobrevive à navegação entre meses (cada mês tem seus checks).
  const paymentKey = (expense: Expense) => `rec_${expense.recurring_id}`;

  const isPaid = (expense: Expense) => paidKeys.includes(paymentKey(expense));

  const togglePaidMutation = useMutation({
    mutationFn: ({ key, paid }: { key: string; paid: boolean }) =>
      api.put("/payment-checks", {
        item_key: key,
        month: selectedMonthStr,
        year: selectedYear,
        paid,
      }),
    // Atualização otimista: marca/desmarca na hora e desfaz se a API falhar
    onMutate: async ({ key, paid }) => {
      const queryKey = queryKeys.paymentChecks(selectedMonthStr, selectedYear);
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<string[]>(queryKey);
      queryClient.setQueryData<string[]>(queryKey, (old = []) =>
        paid ? [...old, key] : old.filter((k) => k !== key),
      );
      return { previous, queryKey };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous !== undefined) {
        queryClient.setQueryData(context.queryKey, context.previous);
      }
      toast.error("Não foi possível salvar a marcação de pagamento.");
    },
    onSettled: (_data, _error, _variables, context) => {
      if (context) {
        queryClient.invalidateQueries({ queryKey: context.queryKey });
      }
    },
  });

  const togglePaid = (expense: Expense) => {
    const key = paymentKey(expense);
    togglePaidMutation.mutate({ key, paid: !paidKeys.includes(key) });
  };

  const saveExpenseMutation = useMutation({
    mutationFn: async (values: ExpenseFormValues) => {
      const [yearStr, monthStr, dayStr] = values.date.split("-");
      const amount = Math.round(parseFloat(values.amount) * 100) / 100;

      if (editingExpense) {
        if (editingExpense.is_recurring && editingExpense.recurring_id) {
          // Edição de gasto fixo: vale do mês selecionado em diante (versionamento).
          // Término vazio = remove o limite (null); preenchido = novo fim.
          await api.put(`/recurring-expenses/${editingExpense.recurring_id}`, {
            effective_month: selectedMonthStr,
            effective_year: selectedYear,
            name: values.name,
            description: values.description,
            amount,
            payment_method: values.payment_method,
            category: values.category,
            day_of_month: parseInt(dayStr),
            end_month: values.end_month || null,
            end_year: values.end_year ? parseInt(values.end_year) : null,
          });
        } else {
          await api.put(`/expenses/${editingExpense.id}`, {
            name: values.name,
            description: values.description,
            amount,
            payment_method: values.payment_method,
            category: values.category,
            month: monthStr,
            year: parseInt(yearStr),
            date: values.date,
          });
        }
      } else if (values.is_recurring) {
        await api.post("/recurring-expenses", {
          name: values.name,
          description: values.description,
          amount,
          payment_method: values.payment_method,
          category: values.category,
          day_of_month: parseInt(dayStr),
          start_month: monthStr,
          start_year: parseInt(yearStr),
          end_month: values.end_month || undefined,
          end_year: values.end_year ? parseInt(values.end_year) : undefined,
        });
      } else {
        await api.post("/expenses", {
          name: values.name,
          description: values.description,
          amount,
          payment_method: values.payment_method,
          category: values.category,
          month: monthStr,
          year: parseInt(yearStr),
          date: values.date,
        });
      }
    },
    onSuccess: () => {
      closeDialog();
      invalidateExpenses();
    },
    onError: () => {
      toast.error(
        editingExpense
          ? "Não foi possível atualizar o gasto."
          : "Não foi possível salvar o gasto.",
      );
    },
  });

  const loading = saveExpenseMutation.isPending;

  const onSubmit = (values: ExpenseFormValues) => {
    saveExpenseMutation.mutate(values);
  };

  const editExpense = (expense: Expense) => {
    setEditingExpense(expense);
    form.reset({
      name: expense.name,
      description: expense.description || "",
      amount: parseFloat(expense.amount).toFixed(2),
      payment_method: expense.payment_method,
      category: expense.category || "",
      date: expense.date.split("T")[0],
      is_recurring: expense.is_recurring || false,
      end_month: expense.recurring_end_month || "",
      end_year: expense.recurring_end_year
        ? expense.recurring_end_year.toString()
        : "",
    });
    setIsDialogOpen(true);
  };

  const deleteExpenseMutation = useMutation({
    mutationFn: async (expense: Expense) => {
      if (expense.is_recurring && expense.recurring_id) {
        // Exclusão de gasto fixo: encerra a partir do mês selecionado.
        await api.delete(
          `/recurring-expenses/${expense.recurring_id}?month=${selectedMonthStr}&year=${selectedYear}`,
        );
      } else {
        await api.delete(`/expenses/${expense.id}`);
      }
    },
    onSuccess: invalidateExpenses,
    onError: () => toast.error("Não foi possível excluir o gasto."),
    onSettled: () => setDeletingExpense(null),
  });

  const deleteExpense = (expense: Expense) =>
    deleteExpenseMutation.mutate(expense);

  const getPaymentMethodLabel = (method: string) => {
    const paymentMethod = paymentMethods.find((p) => p.value === method);
    return paymentMethod ? paymentMethod.label : method;
  };

  const totalExpenses = expenses.reduce(
    (sum, expense) => sum + parseFloat(expense.amount),
    0,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Saídas"
        title="Gastos"
        description="Lance gastos do dia a dia (PIX, dinheiro, débito) e acompanhe o fluxo do mês."
        action={
          <Dialog
            open={isDialogOpen}
            onOpenChange={(open) => {
              if (open) {
                setIsDialogOpen(true);
              } else {
                closeDialog();
              }
            }}
          >
            <DialogTrigger asChild>
              <Button>
                <Plus className="mr-2 h-4 w-4" />
                Novo gasto
              </Button>
            </DialogTrigger>
          <DialogContent
            className="sm:max-w-[425px]"
            onInteractOutside={(e) => e.preventDefault()}
          >
            <DialogHeader>
              <DialogTitle>
                {editingExpense ? "Editar Gasto" : "Adicionar Gasto"}
              </DialogTitle>
              <DialogDescription>
                {editingExpense
                  ? "Edite as informações do seu gasto."
                  : "Adicione um novo gasto simples."}
              </DialogDescription>
            </DialogHeader>

            <Form {...form}>
              <form
                onSubmit={form.handleSubmit(onSubmit)}
                className="space-y-4"
              >
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nome do Gasto</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Ex: Almoço, Transporte..."
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Descrição (opcional)</FormLabel>
                      <FormControl>
                        <Textarea
                          placeholder="Detalhes sobre o gasto..."
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="amount"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Valor</FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            step="0.01"
                            placeholder="0,00"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="payment_method"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Forma de Pagamento</FormLabel>
                        <Select
                          onValueChange={field.onChange}
                          defaultValue={field.value}
                        >
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="Selecione" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {paymentMethods.map((method) => (
                              <SelectItem
                                key={method.value}
                                value={method.value}
                              >
                                {method.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={form.control}
                  name="date"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Data</FormLabel>
                      <FormControl>
                        <Input type="date" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="is_recurring"
                  render={({ field }) => (
                    <FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
                      <div className="space-y-0.5">
                        <FormLabel className="text-base">
                          Fixo mensal (recorrente)
                        </FormLabel>
                        <div className="text-sm text-muted-foreground">
                          Repete todo mês automaticamente (luz, internet, água, aluguel...).
                        </div>
                      </div>
                      <FormControl>
                        <Switch
                          checked={field.value}
                          onCheckedChange={field.onChange}
                          disabled={!!editingExpense}
                        />
                      </FormControl>
                    </FormItem>
                  )}
                />

                {isRecurring && (
                  <>
                    <p className="-mt-1 text-xs text-muted-foreground">
                      {editingExpense
                        ? `A alteração vale a partir de ${months.find((m) => m.value === selectedMonth.toString().padStart(2, "0"))?.label}/${selectedYear}, preservando os meses anteriores. A data define o dia do mês da cobrança.`
                        : "A data escolhida define o mês inicial e o dia da cobrança."}
                    </p>

                    <div className="grid grid-cols-2 gap-4">
                      <FormField
                        control={form.control}
                        name="end_month"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Repete até (opcional)</FormLabel>
                            <Select
                              onValueChange={(value) =>
                                field.onChange(value === "none" ? "" : value)
                              }
                              value={field.value || "none"}
                            >
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="Sem prazo" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="none">Sem prazo</SelectItem>
                                {months.map((month) => (
                                  <SelectItem
                                    key={month.value}
                                    value={month.value}
                                  >
                                    {month.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="end_year"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Ano</FormLabel>
                            <Select
                              onValueChange={(value) =>
                                field.onChange(value === "none" ? "" : value)
                              }
                              value={field.value || "none"}
                            >
                              <FormControl>
                                <SelectTrigger>
                                  <SelectValue placeholder="—" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="none">—</SelectItem>
                                {endYearOptions.map((year) => (
                                  <SelectItem key={year} value={year}>
                                    {year}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <p className="-mt-1 text-xs text-muted-foreground">
                      Último mês em que o gasto se repete (ex.: curso com
                      duração definida). "Sem prazo" repete indefinidamente.
                    </p>
                  </>
                )}

                <FormField
                  control={form.control}
                  name="category"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Categoria (opcional)</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Ex: Alimentação, Transporte..."
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <div className="flex justify-end gap-3">
                  <Button type="button" variant="outline" onClick={closeDialog}>
                    Cancelar
                  </Button>
                  <Button type="submit" disabled={loading}>
                    {loading
                      ? editingExpense
                        ? "Atualizando..."
                        : "Salvando..."
                      : editingExpense
                        ? "Atualizar"
                        : "Salvar"}
                  </Button>
                </div>
              </form>
            </Form>
          </DialogContent>
        </Dialog>
        }
      />

      {/* Carrossel de meses */}
      <div className="overflow-x-auto rounded-xl border border-border bg-card/40 p-1">
        <div className="flex gap-1 min-w-max">
          {periodMonths.map((period) => {
            const monthName = months.find(m => m.value === period.month)?.label || period.month;
            const isActive = selectedPeriod === period.key;

            return (
              <button
                key={period.key}
                type="button"
                onClick={() => setSelectedPeriod(period.key)}
                className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-primary/10 text-primary"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                }`}
              >
                <span className="font-mono text-xs uppercase tracking-wider">
                  {monthName.slice(0, 3)}/{period.year.toString().slice(-2)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Total de gastos do mês */}
      {!isError && expenses.length > 0 && (
        <Card className="border-destructive/20 bg-destructive/[0.03]">
          <CardContent className="flex items-center justify-between py-4">
            <div className="flex items-center gap-2.5">
              <span className="grid size-9 place-items-center rounded-lg bg-destructive/15 text-destructive">
                <Wallet className="size-4" />
              </span>
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                  Saídas do mês
                </p>
                <p className="text-sm font-medium text-muted-foreground">
                  Total acumulado
                </p>
              </div>
            </div>
            <span className="font-display text-3xl font-bold tabular text-destructive">
              R$ {formatCurrency(totalExpenses)}
            </span>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4">
        {isError ? (
          <QueryError onRetry={retry} />
        ) : expensesQuery.isPending ? (
          <ListSkeleton />
        ) : expenses.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12">
              <Wallet className="h-12 w-12 text-muted-foreground mb-4" />
              <h3 className="text-lg font-semibold mb-2">
                Nenhum gasto cadastrado
              </h3>
              <p className="text-muted-foreground text-center mb-4">
                Comece adicionando seus gastos simples para acompanhar suas
                finanças.
              </p>
              <Button onClick={() => setIsDialogOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />
                Adicionar Primeiro Gasto
              </Button>
            </CardContent>
          </Card>
        ) : (
          expenses.map((expense) => (
            <Card key={expense.id}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <Wallet className="h-5 w-5" />
                      {expense.name}
                      {expense.is_recurring && (
                        <Badge className="border-primary/30 bg-primary/10 text-primary">
                          {expense.recurring_end_month && expense.recurring_end_year
                            ? `Fixo até ${expense.recurring_end_month}/${expense.recurring_end_year}`
                            : "Fixo"}
                        </Badge>
                      )}
                    </CardTitle>
                    {expense.description && (
                      <CardDescription>{expense.description}</CardDescription>
                    )}
                  </div>
                  <div className="flex gap-1">
                    {expense.is_recurring && expense.recurring_id && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => togglePaid(expense)}
                        title={
                          isPaid(expense)
                            ? "Pagamento feito neste mês (clique para desmarcar)"
                            : "Marcar como pago neste mês"
                        }
                        className={
                          isPaid(expense)
                            ? "text-[color:var(--success)] hover:bg-[color:var(--success)]/10"
                            : "text-muted-foreground hover:bg-accent"
                        }
                      >
                        {isPaid(expense) ? (
                          <CheckCircle2 className="mr-1 h-4 w-4" />
                        ) : (
                          <Circle className="mr-1 h-4 w-4" />
                        )}
                        Pago
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => editExpense(expense)}
                      className="text-primary hover:bg-primary/10"
                    >
                      <Edit className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setDeletingExpense(expense)}
                      className="text-destructive hover:bg-destructive/10"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 md:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
                  <div>
                    <p className="text-muted-foreground">Valor</p>
                    <p className="font-semibold">
                      R$ {formatCurrency(parseFloat(expense.amount))}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Forma de Pagamento</p>
                    <p className="font-semibold">
                      {getPaymentMethodLabel(expense.payment_method)}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Data</p>
                    <p className="font-semibold">{formatDate(expense.date)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Período</p>
                    <p className="font-semibold">
                      {expense.month}/{expense.year}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex gap-2">
                  {expense.category && (
                    <Badge variant="secondary">{expense.category}</Badge>
                  )}
                  <Badge variant="outline">
                    {getPaymentMethodLabel(expense.payment_method)}
                  </Badge>
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>

      <AlertDialog
        open={!!deletingExpense}
        onOpenChange={(open) => !open && setDeletingExpense(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deletingExpense?.is_recurring
                ? "Excluir gasto fixo?"
                : "Excluir gasto?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deletingExpense?.is_recurring
                ? `"${deletingExpense?.name}" deixará de se repetir a partir de ${
                    months.find(
                      (m) =>
                        m.value === selectedMonth.toString().padStart(2, "0"),
                    )?.label
                  }/${selectedYear}. Os meses anteriores serão preservados — exceto se este for o primeiro mês do gasto fixo, caso em que ele será removido por completo.`
                : `"${deletingExpense?.name}" será excluído permanentemente.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deletingExpense && deleteExpense(deletingExpense)}
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default ExpensesPage;
