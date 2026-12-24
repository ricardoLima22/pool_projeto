import { Wrench, ChevronRight, MapPin, Clock, Navigation } from "lucide-react";

export const ChamadoCard = ({
  title,
  client,
  address,
  time,
  status,
  isPriority,
  priorityNote,
  onClick,
  onGpsClick,
}: {
  title: string;
  client: string;
  address: string;
  time?: string;
  status?: string;
  isPriority?: boolean;
  priorityNote?: string | null;
  onClick?: () => void;
  onGpsClick?: (e: React.MouseEvent) => void;
}) => {
  const isCompleted = ["concluido", "concluído", "confirmada", "em_execucao"].includes(status?.toLowerCase() || "");
  const showPriorityHighlight = Boolean(isPriority && !isCompleted);

  return (
    <div
      onClick={onClick}
      className={`rounded-xl p-3.5 sm:p-4 shadow-xs border hover:shadow-sm transition-all cursor-pointer group flex items-center gap-3 ${
        showPriorityHighlight
          ? "bg-red-50 border-red-200 hover:border-red-300"
          : "bg-card border-border hover:border-slate-300"
      }`}
    >
      <div
        className={`rounded-full p-2.5 shrink-0 ${
          showPriorityHighlight
            ? "bg-white border border-red-100"
            : "bg-primary/10"
        }`}
      >
        <Wrench
          className={`h-4 w-4 sm:h-4.5 sm:w-4.5 ${
            showPriorityHighlight ? "text-red-600" : "text-primary"
          }`}
        />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <p className="font-semibold text-sm sm:text-[15px] text-slate-900 truncate">{title}</p>
            {showPriorityHighlight && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-700 shrink-0">
                <span className="h-1.5 w-1.5 rounded-full bg-red-600" />
                Prioridade
              </span>
            )}
          </div>
          <ChevronRight
            className={`h-4 w-4 transition-colors shrink-0 ${
              showPriorityHighlight
                ? "text-red-400 group-hover:text-red-600"
                : "text-muted-foreground group-hover:text-primary"
            }`}
          />
        </div>
        <p className={`text-xs sm:text-sm mt-0.5 truncate ${showPriorityHighlight ? "text-slate-700" : "text-muted-foreground"}`}>
          {client}
        </p>
        <div className={`flex items-center gap-1 text-xs mt-1 min-w-0 ${showPriorityHighlight ? "text-slate-600" : "text-muted-foreground"}`}>
          <MapPin className={`h-3 w-3 shrink-0 ${showPriorityHighlight ? "text-red-400" : ""}`} />
          <span className="truncate">{address}</span>
          {onGpsClick && address && address !== 'Sem endereço' && address !== 'Endereço não informado' && address !== 'Endereço não cadastrado' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onGpsClick(e);
              }}
              className={`shrink-0 text-[10px] px-1.5 py-0.5 rounded font-semibold flex items-center gap-0.5 ml-1 transition-colors ${
                showPriorityHighlight
                  ? "text-[#008080] bg-white hover:bg-teal-50 border border-red-100"
                  : "text-[#008080] bg-teal-50/80 hover:bg-teal-100"
              }`}
              title="Abrir GPS"
            >
              <Navigation className="h-2.5 w-2.5" />
              GPS
            </button>
          )}
        </div>
        {showPriorityHighlight && priorityNote && (
          <p
            className="mt-1.5 pl-2 border-l-2 border-red-400 text-xs text-red-900 font-medium truncate"
            title={priorityNote}
          >
            {priorityNote}
          </p>
        )}
        {time && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground mt-1.5">
            <Clock className="h-3 w-3 shrink-0" />
            {time}
          </div>
        )}
      </div>
      {status && (
        <div className="shrink-0 text-right">
          <span
            className={`text-[11px] font-medium whitespace-nowrap px-2 py-0.5 rounded-md ${
              isCompleted
                ? "text-emerald-700 bg-emerald-50/80"
                : showPriorityHighlight
                ? "text-red-800/80 bg-white/80"
                : "text-amber-700 bg-amber-50/80"
            }`}
          >
            {isCompleted ? 'Concluído' : 'Pendente'}
          </span>
        </div>
      )}
    </div>
  );
};
