import { createClient, SupabaseClient, User } from "@supabase/supabase-js";

export type AuthContextResult =
  | {
      error: string;
      status: number;
      supabase?: undefined;
      user?: undefined;
      companyId?: undefined;
      roleName?: undefined;
      isDono?: undefined;
    }
  | {
      error?: undefined;
      status?: undefined;
      supabase: SupabaseClient;
      user: User;
      companyId: string;
      roleName: string;
      isDono: boolean;
    };

/**
 * Autentica a requisição via Bearer token do Supabase e resolve empresa e perfil.
 * Mantém o mesmo padrão de segurança multiempresa usado em /api/produtos-clientes.
 */
export async function getAuthenticatedRequestContext(
  req: Request
): Promise<AuthContextResult> {
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;

  if (!token) {
    return { error: "Token de autorização não fornecido.", status: 401 };
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return { error: "Configuração do Supabase ausente no servidor.", status: 500 };
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { error: "Sessão inválida ou expirada. Faça login novamente.", status: 401 };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, company_id, role_id, roles(name)")
    .eq("id", user.id)
    .single();

  if (profileError || !profile?.company_id) {
    return { error: "Perfil ou empresa não encontrados.", status: 403 };
  }

  const rawRoles = profile.roles as
    | { name?: string }
    | Array<{ name?: string }>
    | null;
  const roleName = Array.isArray(rawRoles)
    ? rawRoles[0]?.name || ""
    : rawRoles?.name || "";

  const normalizedRole = roleName.toLowerCase();
  const isDono =
    normalizedRole.startsWith("dono") || normalizedRole.startsWith("admin");

  return {
    supabase,
    user,
    companyId: String(profile.company_id),
    roleName,
    isDono,
  };
}
