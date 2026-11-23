"use client";

import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import {
  PeriodPreset,
  PeriodRange,
  formatDateBR,
} from "@/services/financial";

type Props = {
  preset: PeriodPreset;
  range: PeriodRange;
  refMonth: number;
  refYear: number;
  customFrom: string;
  customTo: string;
  onPresetChange: (preset: PeriodPreset) => void;
  onMonthYearChange: (month: number, year: number) => void;
  onStepMonth: (delta: number) => void;
  onCustomChange: (from: string, to: string) => void;
};

const PRESETS: Array<{ id: PeriodPreset; label: string }> = [
  { id: "current_month", label: "Mês atual" },
  { id: "prev_month", label: "Mês anterior" },
  { id: "last_3_months", label: "3 meses" },
  { id: "last_6_months", label: "6 meses" },
  { id: "current_year", label: "Ano atual" },
  { id: "custom", label: "Personalizado" },
];

const MONTHS = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

export function PeriodFilterBar({
  preset,
  range,
  refMonth,
  refYear,
  customFrom,
  customTo,
  onPresetChange,
  onMonthYearChange,
  onStepMonth,
  onCustomChange,
}: Props) {
  const currentYear = new Date().getFullYear();
  const years = Array.from(
    new Set([currentYear - 2, currentYear - 1, currentYear, currentYear + 1, refYear])
  ).sort((a, b) => a - b);

  const showMonthNav = preset === "current_month" || preset === "prev_month";

  return (
    <div className="bg-card border border-border rounded-2xl p-3.5 sm:p-4 shadow-sm mb-5 space-y-3">
      {/* Linha superior: Presets + Indicador de período ativo */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
        <div
          className="flex items-center gap-1.5 flex-wrap"
          role="group"
          aria-label="Selecionar período financeiro"
        >
          {PRESETS.map((item) => {
            const active = preset === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onPresetChange(item.id)}
                className={`px-2.5 sm:px-3 py-1.5 rounded-full text-xs font-semibold transition-all border ${
                  active
                    ? "bg-primary text-primary-foreground border-primary shadow-sm"
                    : "bg-muted/50 text-muted-foreground border-border hover:text-foreground hover:bg-muted"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Badge do período exibido */}
        <div className="inline-flex items-center gap-1.5 text-xs text-muted-foreground bg-muted/60 border border-border rounded-full px-3 py-1.5 self-start sm:self-auto shrink-0 max-w-full">
          <Calendar className="h-3.5 w-3.5 text-primary shrink-0" />
          <span className="font-semibold text-card-foreground truncate">
            {range.label}
          </span>
          <span className="hidden md:inline text-muted-foreground">
            ({formatDateBR(range.from)} – {formatDateBR(range.to)})
          </span>
        </div>
      </div>

      {/* Navegação mensal detalhada (modo mês único) */}
      {showMonthNav && (
        <div className="flex items-center gap-1.5 sm:gap-2 flex-nowrap sm:flex-wrap pt-2 border-t border-border/60">
          <button
            type="button"
            onClick={() => onStepMonth(-1)}
            aria-label="Mês anterior"
            className="p-2 sm:p-1.5 rounded-lg border border-border bg-muted/40 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <select
            value={refMonth}
            onChange={(e) => onMonthYearChange(Number(e.target.value), refYear)}
            aria-label="Selecionar mês"
            className="chip-select flex-1 min-w-0 sm:flex-none px-2.5 sm:px-3"
          >
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>

          <select
            value={refYear}
            onChange={(e) => onMonthYearChange(refMonth, Number(e.target.value))}
            aria-label="Selecionar ano"
            className="chip-select shrink-0 px-2.5 sm:px-3"
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => onStepMonth(1)}
            aria-label="Próximo mês"
            className="p-2 sm:p-1.5 rounded-lg border border-border bg-muted/40 text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <span className="text-xs text-muted-foreground ml-auto hidden sm:inline">
            {formatDateBR(range.from)} a {formatDateBR(range.to)}
          </span>
        </div>
      )}

      {/* Inputs de período personalizado */}
      {preset === "custom" && (
        <div className="grid grid-cols-1 sm:flex sm:items-center gap-2.5 sm:gap-3 flex-wrap pt-2 border-t border-border/60">
          <label className="flex items-center gap-2 text-xs text-muted-foreground min-w-0">
            <span className="font-semibold uppercase tracking-wide w-7 sm:w-auto shrink-0">De</span>
            <input
              type="date"
              value={customFrom}
              max={customTo || undefined}
              onChange={(e) => onCustomChange(e.target.value, customTo)}
              className="chip-select flex-1 sm:flex-none min-w-0"
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-muted-foreground min-w-0">
            <span className="font-semibold uppercase tracking-wide w-7 sm:w-auto shrink-0">Até</span>
            <input
              type="date"
              value={customTo}
              min={customFrom || undefined}
              onChange={(e) => onCustomChange(customFrom, e.target.value)}
              className="chip-select flex-1 sm:flex-none min-w-0"
            />
          </label>
        </div>
      )}
    </div>
  );
}
