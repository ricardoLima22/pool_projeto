import { Users, MapPin, Phone, ChevronRight, Navigation } from "lucide-react";

export const ClientCard = ({
  name,
  address,
  phone,
  cleaningDays,
  onClick,
  onGpsClick,
}: {
  name: string;
  address: string;
  phone: string;
  cleaningDays?: string;
  onClick?: () => void;
  onGpsClick?: (e: React.MouseEvent) => void;
}) => (
  <div onClick={onClick} className="bg-card rounded-xl p-3.5 sm:p-4 shadow-sm border border-border flex items-center gap-3 sm:gap-4 hover:shadow-md transition-shadow cursor-pointer group">
    <div className="bg-accent/10 rounded-full p-2.5 shrink-0">
      <Users className="h-5 w-5 text-accent" />
    </div>
    <div className="flex-1 min-w-0">
      <p className="font-semibold text-sm sm:text-base text-card-foreground truncate">{name}</p>
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-0.5 min-w-0">
        <MapPin className="h-3 w-3 shrink-0" />
        <span className="truncate">{address}</span>
        {onGpsClick && address && address !== 'Sem endereço' && address !== 'Endereço não informado' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onGpsClick(e);
            }}
            className="shrink-0 text-[10px] text-[#008080] bg-teal-50 hover:bg-teal-100 px-1.5 py-0.5 rounded border border-teal-200/60 font-semibold flex items-center gap-0.5 ml-1"
            title="Abrir GPS"
          >
            <Navigation className="h-2.5 w-2.5" />
            GPS
          </button>
        )}
      </div>
      {cleaningDays && (
        <p className="text-[11px] font-medium text-[#008080] mt-1 truncate">
          Limpeza: {cleaningDays}
        </p>
      )}
    </div>
    <div className="flex items-center gap-2 shrink-0">
      <div className="hidden sm:flex items-center gap-1 text-xs text-muted-foreground">
        <Phone className="h-3 w-3 shrink-0" />
        <span>{phone}</span>
      </div>
      <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-primary transition-colors shrink-0" />
    </div>
  </div>
);

