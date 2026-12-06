"use client";

import { useState, useEffect } from "react";
import { KeyRound, Plus, Pencil, Trash2, X, Check } from "lucide-react";
import { toast } from "sonner";
import ConfirmDeleteDialog from "@/components/ConfirmDeleteDialog";
import {
  createPixKey,
  deletePixKey,
  PixKeyRecord,
  updatePixKey,
} from "@/services/pixKeys";

type Props = {
  pixKeys: PixKeyRecord[];
  onClose: () => void;
  onCreated: (created: PixKeyRecord) => void;
  onUpdated: (previous: PixKeyRecord, updated: PixKeyRecord) => void;
  onDeleted: (deleted: PixKeyRecord) => void;
};

export function PixKeysModal({
  pixKeys,
  onClose,
  onCreated,
  onUpdated,
  onDeleted,
}: Props) {
  const [name, setName] = useState("");
  const [pixKeyValue, setPixKeyValue] = useState("");
  const [editingRecord, setEditingRecord] = useState<PixKeyRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deletingRecord, setDeletingRecord] = useState<PixKeyRecord | null>(
    null
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving && !deletingRecord) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saving, deletingRecord, onClose]);

  const resetForm = () => {
    setName("");
    setPixKeyValue("");
    setEditingRecord(null);
    setFormError(null);
  };

  const handleStartEdit = (record: PixKeyRecord) => {
    setEditingRecord(record);
    setName(record.name);
    setPixKeyValue(record.pix_key);
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const cleanName = name.trim();
    const cleanKey = pixKeyValue.trim();

    if (!cleanName) {
      setFormError("Informe o nome de identificação (ex: Pix Nubank).");
      return;
    }
    if (!cleanKey) {
      setFormError("Informe o valor da chave Pix.");
      return;
    }

    // Validação imediata de duplicidade dentro da empresa (também garantida pelo banco)
    const normalizedNew = cleanKey.toLowerCase();
    const duplicate = pixKeys.find(
      (k) =>
        k.pix_key.trim().toLowerCase() === normalizedNew &&
        k.id !== editingRecord?.id
    );
    if (duplicate) {
      setFormError(
        `Esta chave Pix já está cadastrada como "${duplicate.name}".`
      );
      return;
    }

    setSaving(true);
    setFormError(null);

    try {
      if (editingRecord) {
        const updated = await updatePixKey({
          id: editingRecord.id,
          name: cleanName,
          pix_key: cleanKey,
        });
        onUpdated(editingRecord, updated);
        toast.success("Chave Pix atualizada com sucesso!");
        resetForm();
      } else {
        const created = await createPixKey({
          name: cleanName,
          pix_key: cleanKey,
        });
        onCreated(created);
        toast.success("Chave Pix cadastrada com sucesso!");
        resetForm();
      }
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Erro ao salvar a chave Pix."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingRecord) return;
    const target = deletingRecord;
    try {
      await deletePixKey(target.id);
      if (editingRecord?.id === target.id) {
        resetForm();
      }
      onDeleted(target);
      toast.success("Chave Pix excluída.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Erro ao excluir a chave Pix."
      );
    } finally {
      setDeletingRecord(null);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
        onClick={() => !saving && onClose()}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pix-keys-modal-title"
          onClick={(e) => e.stopPropagation()}
          className="bg-white border border-slate-200 rounded-2xl w-full max-w-md max-h-[90dvh] flex flex-col shadow-xl p-4 sm:p-5"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3 mb-4 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="p-2 rounded-xl bg-teal-50 text-[#008080] shrink-0">
                <KeyRound className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h2
                  id="pix-keys-modal-title"
                  className="font-bold text-slate-800 text-base leading-tight"
                >
                  Chaves Pix da Empresa
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingRecord
                    ? "Editando chave selecionada"
                    : "Cadastre, edite ou remova suas chaves Pix"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              aria-label="Fechar gerenciador de chaves Pix"
              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Formulário cadastro / edição (inspirado em Nova Marca) */}
          <form onSubmit={handleSubmit} className="space-y-3 mb-4 shrink-0">
            <div>
              <label
                htmlFor="pix-name-input"
                className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1"
              >
                Nome de identificação
              </label>
              <input
                id="pix-name-input"
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (formError) setFormError(null);
                }}
                disabled={saving}
                placeholder="Ex: Pix Nubank, Pix Itaú, Pix Empresa..."
                className="w-full border-b-2 border-slate-200 bg-transparent py-2 text-slate-800 placeholder:text-slate-400 focus:border-[#008080] focus:outline-none transition-colors text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="pix-value-input"
                className="text-[11px] font-semibold tracking-wide text-[#008080] uppercase block mb-1"
              >
                Chave Pix
              </label>
              <input
                id="pix-value-input"
                type="text"
                required
                maxLength={140}
                value={pixKeyValue}
                onChange={(e) => {
                  setPixKeyValue(e.target.value);
                  if (formError) setFormError(null);
                }}
                disabled={saving}
                placeholder="CPF, CNPJ, e-mail, telefone ou chave aleatória"
                className="w-full border-b-2 border-slate-200 bg-transparent py-2 text-slate-800 placeholder:text-slate-400 focus:border-[#008080] focus:outline-none transition-colors text-sm"
              />
            </div>

            {formError && (
              <p
                role="alert"
                className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2"
              >
                {formError}
              </p>
            )}

            <div className="flex gap-2 pt-1">
              {editingRecord && (
                <button
                  type="button"
                  onClick={resetForm}
                  disabled={saving}
                  className="px-3 py-2.5 rounded-xl border border-slate-200 text-slate-600 font-semibold text-xs hover:bg-slate-50 transition-colors shrink-0"
                >
                  Cancelar
                </button>
              )}
              <button
                type="submit"
                disabled={saving}
                className="flex-1 inline-flex items-center justify-center gap-1.5 bg-[#2ECC71] hover:bg-[#27ae60] text-white py-2.5 px-3 rounded-xl font-bold text-xs tracking-wide shadow-xs active:scale-[0.98] transition-all disabled:opacity-60 uppercase"
              >
                {editingRecord ? (
                  <>
                    <Check className="h-3.5 w-3.5 shrink-0" />
                    {saving ? "Salvando..." : "Salvar alterações"}
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5 shrink-0" />
                    {saving ? "Salvando..." : "Cadastrar chave Pix"}
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Lista de chaves cadastradas */}
          <div className="border-t border-slate-100 pt-3 flex-1 min-h-0 flex flex-col">
            <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase mb-2 shrink-0">
              Chaves cadastradas ({pixKeys.length})
            </p>

            <div className="space-y-2 overflow-y-auto flex-1 min-h-0 max-h-60 pr-0.5">
              {pixKeys.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-6 bg-slate-50 rounded-xl border border-slate-100">
                  Nenhuma chave Pix cadastrada ainda.
                </p>
              ) : (
                pixKeys.map((item) => {
                  const isBeingEdited = editingRecord?.id === item.id;
                  return (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 border transition-colors ${
                        isBeingEdited
                          ? "bg-teal-50/70 border-[#008080]/40"
                          : "bg-slate-50/80 border-slate-200/70"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-800 truncate">
                          {item.name}
                        </p>
                        <p className="text-xs text-slate-500 break-all mt-0.5">
                          {item.pix_key}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleStartEdit(item)}
                          disabled={saving}
                          aria-label={`Editar chave ${item.name}`}
                          title="Editar"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-[#008080] hover:bg-teal-50 transition-colors"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingRecord(item)}
                          disabled={saving}
                          aria-label={`Excluir chave ${item.name}`}
                          title="Excluir"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>

      <ConfirmDeleteDialog
        isOpen={Boolean(deletingRecord)}
        onOpenChange={(open: boolean) => {
          if (!open) setDeletingRecord(null);
        }}
        onConfirm={handleConfirmDelete}
        title="Excluir chave Pix"
        description={
          deletingRecord
            ? `Tem certeza que deseja excluir a chave "${deletingRecord.name}" (${deletingRecord.pix_key})?`
            : ""
        }
        confirmText="Excluir"
        cancelText="Cancelar"
      />
    </>
  );
}
