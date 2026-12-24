'use client';

import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from './ui/dialog';
import { Loader2 } from 'lucide-react';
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
  'Água verde',
  'Evento hoje',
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
          `Prioridade definida. ${result.employeeName} foi notificado.`
        );
      } else if (result.notifiedReason === 'no_employee') {
        toast.success('Prioridade definida (nenhum funcionário atribuído).');
      } else if (result.notifiedReason === 'inactive_employee') {
        toast.warning('Prioridade definida, mas o funcionário está inativo.');
      } else {
        toast.success('Prioridade salva.');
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
      toast.success('Prioridade removida.');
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
      <DialogContent className="sm:max-w-sm p-5 rounded-2xl bg-white shadow-lg border border-slate-200/90">
        <DialogHeader className="text-left space-y-1 pr-6">
          <DialogTitle className="text-base font-semibold text-slate-900 tracking-tight">
            {visit.isPriority ? 'Editar prioridade' : 'Priorizar visita'}
          </DialogTitle>
          <p className="text-xs text-slate-500 truncate">
            {visit.customerName}
          </p>
          <DialogDescription className="sr-only">
            Defina uma observação opcional e marque esta visita como prioridade.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSavePriority} className="mt-2 space-y-3.5">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="priority-note-input"
                className="text-xs font-medium text-slate-600"
              >
                Observação <span className="text-slate-400">(opcional)</span>
              </label>
              {note.length > 140 && (
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {note.length}/200
                </span>
              )}
            </div>
            <textarea
              id="priority-note-input"
              rows={2}
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ex.: Ir antes das 10h"
              disabled={saving}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-400 transition-colors resize-none"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {QUICK_NOTES.map((suggestion) => {
              const selected = note.trim() === suggestion;
              return (
                <button
                  key={suggestion}
                  type="button"
                  disabled={saving}
                  onClick={() => setNote(selected ? '' : suggestion)}
                  className={`text-xs px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                    selected
                      ? 'bg-slate-900 text-white font-medium'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {suggestion}
                </button>
              );
            })}
          </div>

          <div className="pt-1 flex items-center gap-2">
            {visit.isPriority && (
              <button
                type="button"
                disabled={saving}
                onClick={handleRemovePriority}
                className="px-3 py-2.5 rounded-xl text-xs font-medium text-slate-500 hover:text-red-600 hover:bg-red-50/70 transition-colors disabled:opacity-50 cursor-pointer"
              >
                Remover
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#008080] hover:bg-[#006b6b] active:scale-[0.99] text-white font-semibold text-sm py-2.5 px-4 transition-all disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {saving
                ? 'Salvando...'
                : visit.isPriority
                ? 'Atualizar'
                : 'Salvar prioridade'}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
