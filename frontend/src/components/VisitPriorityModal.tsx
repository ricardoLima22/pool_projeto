'use client';

import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from './ui/dialog';
import { AlertTriangle, BellRing, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { updateVisitPriority } from '@/services/visitPriority';

export type PriorityModalVisit = {
  id: string;
  customerName: string;
  funcionarioName?: string | null;
  hasAssignedEmployee: boolean;
  isPriority: boolean;
  priorityNote?: string | null;
};

interface VisitPriorityModalProps {
  isOpen: boolean;
  onClose: () => void;
  visit: PriorityModalVisit | null;
  onSaved: (updated: {
    id: string;
    is_priority: boolean;
    priority_note: string | null;
    priority_set_at: string | null;
    priority_set_by: string | null;
  }) => void;
}

const QUICK_NOTES = [
  'Ir antes das 10h',
  'Cliente aguarda no local',
  'Água verde / urgente',
  'Evento hoje na piscina',
];

export default function VisitPriorityModal({
  isOpen,
  onClose,
  visit,
  onSaved,
}: VisitPriorityModalProps) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen && visit) {
      setNote(visit.priorityNote || '');
    }
  }, [isOpen, visit]);

  if (!visit) return null;

  const handleSavePriority = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    setSaving(true);
    try {
      const result = await updateVisitPriority({
        scheduleId: visit.id,
        isPriority: true,
        priorityNote: note.trim() || null,
      });

      onSaved(result.schedule);

      if (result.notified && result.employeeName) {
        toast.success(
          `Prioridade definida! Notificação enviada para ${result.employeeName}.`
        );
      } else if (result.notifiedReason === 'no_employee') {
        toast.success(
          'Prioridade marcada no card. Nenhum funcionário atribuído para notificar.'
        );
      } else if (result.notifiedReason === 'self_assigned') {
        toast.success('Prioridade marcada no card.');
      } else if (result.notifiedReason === 'inactive_employee') {
        toast.warning(
          'Prioridade marcada, mas o funcionário atribuído está inativo.'
        );
      } else {
        toast.success('Prioridade atualizada no card.');
      }

      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar a prioridade.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRemovePriority = async () => {
    if (saving) return;

    setSaving(true);
    try {
      const result = await updateVisitPriority({
        scheduleId: visit.id,
        isPriority: false,
        priorityNote: null,
      });

      onSaved(result.schedule);
      toast.success('Prioridade removida desta visita.');
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Não foi possível remover a prioridade.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="sm:max-w-md p-4 sm:p-6 rounded-2xl bg-white shadow-xl border border-slate-100">
        <DialogHeader className="text-left space-y-2 pr-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-rose-50 border border-rose-100 flex items-center justify-center text-rose-600 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <DialogTitle className="text-base font-bold text-slate-800">
                {visit.isPriority
                  ? 'Editar Prioridade da Visita'
                  : 'Marcar Visita como Prioridade'}
              </DialogTitle>
              <p className="text-xs text-slate-500 font-medium truncate">
                {visit.customerName}
              </p>
            </div>
          </div>
          <DialogDescription className="sr-only">
            Defina esta visita de hoje como prioridade e envie uma notificação imediata para o funcionário responsável.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSavePriority} className="mt-3 space-y-3">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="priority-note-input"
                className="text-xs font-bold text-slate-700"
              >
                Motivo ou horário{' '}
                <span className="font-normal text-slate-400">(opcional)</span>
              </label>
              <span className="text-[11px] text-slate-400 tabular-nums">
                {note.length}/200
              </span>
            </div>
            <textarea
              id="priority-note-input"
              rows={2}
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder='Ex.: "Ir antes das 10h" ou "Cliente tem visita hoje"'
              disabled={saving}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-rose-400 focus:ring-2 focus:ring-rose-100 transition-all resize-none"
            />
          </div>

          {/* Atalhos rápidos */}
          <div className="flex flex-wrap gap-1.5">
            {QUICK_NOTES.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                disabled={saving}
                onClick={() => setNote(suggestion)}
                className={`text-[11px] font-medium px-2.5 py-1 rounded-full border transition-colors cursor-pointer ${
                  note.trim() === suggestion
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-rose-300 hover:text-rose-700 hover:bg-rose-50/60'
                }`}
              >
                {suggestion}
              </button>
            ))}
          </div>

          {/* Botões de ação */}
          <div className="pt-2 flex flex-col gap-2">
            <button
              type="submit"
              disabled={saving}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-[0.99] text-white font-bold text-sm py-3 px-4 shadow-sm transition-all disabled:opacity-60 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <BellRing className="w-4 h-4" />
              )}
              {saving
                ? 'Salvando...'
                : visit.isPriority
                ? 'Atualizar Prioridade e Notificar'
                : 'Definir Prioridade e Notificar'}
            </button>

            {visit.isPriority && (
              <button
                type="button"
                disabled={saving}
                onClick={handleRemovePriority}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-rose-600 font-semibold text-xs py-2.5 px-4 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remover prioridade
              </button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
