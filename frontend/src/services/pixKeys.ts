import { supabase } from "@/lib/supabase";

export type PixKeyRecord = {
  id: string;
  company_id: string;
  name: string;
  pix_key: string;
  created_at: string;
  updated_at: string;
};

async function getAccessToken(): Promise<string> {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error || !session?.access_token) {
    throw new Error("Sessão expirada. Faça login novamente.");
  }

  return session.access_token;
}

export async function fetchPixKeys(): Promise<PixKeyRecord[]> {
  const token = await getAccessToken();
  const res = await fetch("/api/pix-keys", {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
    },
    cache: "no-store",
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error || "Não foi possível carregar as chaves Pix.");
  }

  return (json.pixKeys ?? []) as PixKeyRecord[];
}

export async function createPixKey(params: {
  name: string;
  pix_key: string;
}): Promise<PixKeyRecord> {
  const token = await getAccessToken();
  const res = await fetch("/api/pix-keys", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      name: params.name.trim(),
      pix_key: params.pix_key.trim(),
    }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error || "Erro ao cadastrar a chave Pix.");
  }

  return json.pixKey as PixKeyRecord;
}

export async function updatePixKey(params: {
  id: string;
  name: string;
  pix_key: string;
}): Promise<PixKeyRecord> {
  const token = await getAccessToken();
  const res = await fetch("/api/pix-keys", {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      id: params.id,
      name: params.name.trim(),
      pix_key: params.pix_key.trim(),
    }),
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error || "Erro ao atualizar a chave Pix.");
  }

  return json.pixKey as PixKeyRecord;
}

export async function deletePixKey(id: string): Promise<void> {
  const token = await getAccessToken();
  const res = await fetch(`/api/pix-keys?id=${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error || "Erro ao excluir a chave Pix.");
  }
}
