"use client";

import { useState } from "react";
import {
  Pencil,
  Trash2,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  X,
} from "lucide-react";
import {
  ExpenseWithOccurrences,
  ExpenseCategory,
  formatBRL,
  formatDateBR,
  fromCents,
  toCents,
} from "@/services/financial";
import ConfirmDeleteDialog from "@/components/ConfirmDeleteDialog";

type Props = {
  expenses: ExpenseWithOccurrences[];
  categories: ExpenseCategory[];
  loading?: boolean;
  isSingleMonth: boolean;
  periodLabel: string;
  onEdit: (expense: ExpenseWithOccurrences) => void;
  onDelete: (id: string) => Promise<void>;
  filterCategory: string;
  onFilterCategory: (v: string) => void;
};

// ─── Skeleton row ─────────────────────────────────────────────────────────────

function SkeletonRow() {
  return (
    <tr className="border-b border-border animate-pulse">
      {[...Array(6)].map((_, j) => (
        <td key={j} className="px-4 py-3">
          <div className="h-4 bg-muted rounded w-3/4" />
        </td>
      ))}
    </tr>
  );
}

// ─── Sort icon ────────────────────────────────────────────────────────────────

function SortIcon({
  field,
  sortField,
  sortAsc,
}: {
  field: string;
  sortField: string;
  sortAsc: boolean;
}) {
  if (sortField !== field) return null;
  return sortAsc ? (
    <ChevronUp className="w-3.5 h-3.5 inline ml-1" />
  ) : (
    <ChevronDown className="w-3.5 h-3.5 inline ml-1" />
  );
}

// ─── Expense Table ────────────────────────────────────────────────────────────

export function ExpenseTable({
  expenses,
  categories,
  loading,
  isSingleMonth,
  periodLabel,
  onEdit,
  onDelete,
  filterCategory,
  onFilterCategory,
}: Props) {
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] =
    useState<ExpenseWithOccurrences | null>(null);
  const [filterRecurrence, setFilterRecurrence] = useState<
    "" | "unico" | "mensal"
  >("");
  const [sortField, setSortField] = useState<"expense_date" | "value">(
    "expense_date"
  );
  const [sortAsc, setSortAsc] = useState(false);

  // Filtra apenas a visualização da tabela (sem alterar os KPIs globais do período)
  const filtered = expenses.filter((exp) => {
    if (filterCategory === "__sem_categoria__" && exp.category_id !== null) {
      return false;
    }
    if (
      filterCategory &&
      filterCategory !== "__sem_categoria__" &&
      exp.category_id !== filterCategory
    ) {
      return false;
    }
    if (filterRecurrence && exp.recurrence !== filterRecurrence) {
      return false;
    }
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    if (sortField === "value") {
      const diff = Number(a.periodTotal) - Number(b.periodTotal);
      return sortAsc ? diff : -diff;
    }
    const cmp = a.expense_date.localeCompare(b.expense_date);
    return sortAsc ? cmp : -cmp;
  });

  const hasListFilter = Boolean(filterCategory || filterRecurrence);
  const filteredSubtotal = fromCents(
    filtered.reduce((acc, e) => acc + toCents(e.periodTotal), 0)
  );

  const handleSort = (field: "expense_date" | "value") => {
    if (sortField === field) setSortAsc(!sortAsc);
    else {
      setSortField(field);
      setSortAsc(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmTarget) return;
    const id = confirmTarget.id;
    setDeletingId(id);
    try {
      await onDelete(id);
    } finally {
      setDeletingId(null);
      setConfirmTarget(null);
    }
  };

  return (
    <>
      <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden flex flex-col">
        {/* Barra de filtros da lista */}
        <div className="flex items-center justify-between gap-2.5 flex-wrap p-3.5 sm:p-4 border-b border-border">
          <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
            <select
              value={filterCategory}
              onChange={(e) => onFilterCategory(e.target.value)}
              aria-label="Filtrar lista por categoria"
              className="chip-select flex-1 sm:flex-none min-w-0 max-w-full"
            >
              <option value="">Todas as categorias</option>
              <option value="__sem_categoria__">Sem categoria</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>

            <select
              value={filterRecurrence}
              onChange={(e) =>
                setFilterRecurrence(e.target.value as "" | "unico" | "mensal")
              }
              aria-label="Filtrar lista por recorrência"
              className="chip-select flex-1 sm:flex-none min-w-0 max-w-full"
            >
              <option value="">Todas as recorrências</option>
              <option value="mensal">Somente Mensais</option>
              <option value="unico">Somente Únicos</option>
            </select>

            {hasListFilter && (
              <button
                type="button"
                onClick={() => {
                  onFilterCategory("");
                  setFilterRecurrence("");
                }}
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground px-2 py-1 rounded-lg hover:bg-muted transition-colors"
              >
                <X className="h-3.5 w-3.5" />
                Limpar
              </button>
            )}
          </div>

          <div className="text-xs text-muted-foreground">
            {hasListFilter ? (
              <span>
                Filtro da lista ({filtered.length}):{" "}
                <strong className="text-card-foreground">
                  {formatBRL(filteredSubtotal)}
                </strong>
              </span>
            ) : (
              <span>
                {filtered.length}{" "}
                {filtered.length === 1 ? "lançamento" : "lançamentos"} em{" "}
                <strong className="text-card-foreground">{periodLabel}</strong>
              </span>
            )}
          </div>
        </div>

        {/* Tabela */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wider text-muted-foreground border-b border-border">
                <th
                  className="text-left font-semibold px-3 sm:px-4 py-2.5 sm:py-3 cursor-pointer hover:text-foreground transition-colors select-none whitespace-nowrap"
                  onClick={() => handleSort("expense_date")}
                >
                  Data{" "}
                  <SortIcon
                    field="expense_date"
                    sortField={sortField}
                    sortAsc={sortAsc}
                  />
                </th>
                <th className="text-left font-semibold px-3 sm:px-4 py-2.5 sm:py-3">Descrição</th>
                <th className="text-left font-semibold px-3 sm:px-4 py-2.5 sm:py-3">Categoria</th>
                <th className="text-left font-semibold px-3 sm:px-4 py-2.5 sm:py-3">Recorrência</th>
                <th
                  className="text-right font-semibold px-3 sm:px-4 py-2.5 sm:py-3 cursor-pointer hover:text-foreground transition-colors select-none whitespace-nowrap"
                  onClick={() => handleSort("value")}
                >
                  {isSingleMonth ? "Valor" : "Total no Período"}{" "}
                  <SortIcon
                    field="value"
                    sortField={sortField}
                    sortAsc={sortAsc}
                  />
                </th>
                <th className="text-right font-semibold px-3 sm:px-4 py-2.5 sm:py-3">Ações</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                [...Array(5)].map((_, i) => <SkeletonRow key={i} />)
              ) : sorted.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="text-center py-12 text-sm text-muted-foreground"
                  >
                    {hasListFilter
                      ? "Nenhum lançamento corresponde aos filtros aplicados."
                      : "Nenhum lançamento neste período."}
                  </td>
                </tr>
              ) : (
                sorted.map((exp) => {
                  const cat = exp.expense_categories;
                  const showMultiOccurrence =
                    !isSingleMonth &&
                    exp.recurrence === "mensal" &&
                    exp.periodOccurrences > 1;

                  return (
                    <tr
                      key={exp.id}
                      className="border-b border-border last:border-0 hover:bg-muted/50 transition-colors"
                    >
                      {/* Data */}
                      <td className="px-3 sm:px-4 py-2.5 sm:py-3 text-muted-foreground whitespace-nowrap">
                        {formatDateBR(exp.expense_date)}
                      </td>

                      {/* Descrição + nota */}
                      <td className="px-3 sm:px-4 py-2.5 sm:py-3 min-w-[140px] max-w-[220px]">
                        <p className="font-semibold text-card-foreground break-words">
                          {exp.description}
                        </p>
                        {exp.notes && (
                          <p className="text-xs text-muted-foreground break-words">
                            {exp.notes}
                          </p>
                        )}
                      </td>

                      {/* Categoria badge */}
                      <td className="px-3 sm:px-4 py-2.5 sm:py-3 whitespace-nowrap">
                        {cat ? (
                          <span
                            className="text-xs font-medium px-2.5 py-1 rounded-full"
                            style={{
                              color: cat.color,
                              backgroundColor: `${cat.color}22`,
                              border: `1px solid ${cat.color}44`,
                            }}
                          >
                            {cat.name}
                          </span>
                        ) : (
                          <span className="text-muted-foreground text-xs">—</span>
                        )}
                      </td>

                      {/* Recorrência badge */}
                      <td className="px-3 sm:px-4 py-2.5 sm:py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full border ${
                            exp.recurrence === "mensal"
                              ? "border-primary/40 text-primary bg-primary/10"
                              : "border-border text-muted-foreground"
                          }`}
                        >
                          {exp.recurrence === "mensal" && (
                            <RefreshCw className="h-3 w-3" />
                          )}
                          {exp.recurrence === "mensal"
                            ? showMultiOccurrence
                              ? `Mensal · ${exp.periodOccurrences}x`
                              : "Mensal"
                            : "Único"}
                        </span>
                      </td>

                      {/* Valor */}
                      <td className="px-3 sm:px-4 py-2.5 sm:py-3 text-right whitespace-nowrap">
                        <p className="font-bold text-card-foreground">
                          {formatBRL(exp.periodTotal)}
                        </p>
                        {showMultiOccurrence && (
                          <p className="text-[11px] text-muted-foreground">
                            {formatBRL(exp.value)}/mês
                          </p>
                        )}
                      </td>

                      {/* Ações */}
                      <td className="px-3 sm:px-4 py-2.5 sm:py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onEdit(exp)}
                            aria-label={`Editar gasto ${exp.description}`}
                            className="p-2 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmTarget(exp)}
                            disabled={deletingId === exp.id}
                            aria-label={`Excluir gasto ${exp.description}`}
                            className="p-2 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors disabled:opacity-50"
                          >
                            {deletingId === exp.id ? (
                              <span className="w-4 h-4 border-2 border-destructive/30 border-t-destructive rounded-full animate-spin inline-block" />
                            ) : (
                              <Trash2 className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDeleteDialog
        isOpen={Boolean(confirmTarget)}
        onOpenChange={(open: boolean) => {
          if (!open) setConfirmTarget(null);
        }}
        onConfirm={handleConfirmDelete}
        title="Excluir lançamento"
        description={
          confirmTarget
            ? `Tem certeza que deseja excluir "${confirmTarget.description}" (${formatBRL(
                confirmTarget.value
              )})? Esta ação não pode ser desfeita.`
            : ""
        }
        confirmText="Excluir"
        cancelText="Cancelar"
      />
    </>
  );
}
