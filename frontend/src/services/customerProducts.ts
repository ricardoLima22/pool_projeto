import { supabase } from "@/lib/supabase";

// ─── Types ───────────────────────────────────────────────────────────────────

export type CompanyProduct = {
  id: string;
  name: string;
  unit: string;
  brand_name: string | null;
};

export type CompanyEmployee = {
  id: string;
  full_name: string;
  role_name: string;
};

export type CustomerWithAbsentProducts = {
  id: string;
  name: string;
  address: string | null;
  pool_volume_m3: number | null;
  pool_size: string | null;
  company_id: string;
  funcionario_id: string | null;
  funcionario_name: string | null;
  absentProductIds: string[];
};

export type CustomerAbsentProductsInitialData = {
  userId: string;
  companyId: string;
  isDono: boolean;
  roleName: string;
  customers: CustomerWithAbsentProducts[];
  products: CompanyProduct[];
  employees: CompanyEmployee[];
};

// ─── Queries & Mutations ─────────────────────────────────────────────────────

/**
 * Carrega os clientes permitidos pelo perfil do usuário autenticado,
 * os produtos da empresa, os vínculos de produtos AUSENTES em cada cliente
 * e (para o Dono/Admin) a lista de funcionários para designação.
 */
export async function loadCustomerProductsData(): Promise<CustomerAbsentProductsInitialData | null> {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return null;
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, company_id, role_id, roles(name)")
    .eq("id", user.id)
    .single();

  if (profileError || !profile?.company_id) {
    throw new Error("Perfil ou empresa do usuário não encontrados.");
  }

  const rawRoles = profile.roles as unknown;
  const roleName = Array.isArray(rawRoles)
    ? (rawRoles[0] as { name?: string })?.name || ""
    : (rawRoles as { name?: string } | null)?.name || "";

  const normalizedRole = roleName.toLowerCase();
  const isDono = normalizedRole === "dono" || normalizedRole === "admin";
  const companyId = profile.company_id as string;

  // 1. Busca clientes via RPC segura no banco (valida Dono vs Funcionário no Postgres)
  // 2. Busca produtos da empresa
  // 3. Busca apenas vínculos marcados como ausentes (is_absent = true)
  // 4. Para Dono/Admin, busca funcionários ativos para designação
  const [customersRpcRes, productsRes, absentProductsRes, employeesRes] =
    await Promise.all([
      supabase.rpc("get_accessible_customers_for_products"),
      supabase
        .from("products")
        .select("id, name, unit, brands(name)")
        .eq("company_id", companyId)
        .order("name", { ascending: true }),
      supabase
        .from("customer_products")
        .select("customer_id, product_id")
        .eq("company_id", companyId)
        .eq("is_absent", true),
      isDono
        ? supabase
            .from("profiles")
            .select("id, full_name, ativo, roles(name)")
            .eq("company_id", companyId)
            .eq("ativo", true)
            .order("full_name", { ascending: true })
        : Promise.resolve({ data: [], error: null }),
    ]);

  if (customersRpcRes.error) {
    throw customersRpcRes.error;
  }
  if (productsRes.error) {
    throw productsRes.error;
  }
  if (absentProductsRes.error) {
    throw absentProductsRes.error;
  }

  // Mapeia os produtos válidos da empresa (para ignorar vínculos órfãos se houver)
  const validProductIds = new Set<string>();
  const products: CompanyProduct[] = (productsRes.data ?? []).map(
    (p: Record<string, unknown>) => {
      const id = String(p.id);
      validProductIds.add(id);
      const brandsField = p.brands as
        | { name?: string }
        | { name?: string }[]
        | null;
      const brandName = Array.isArray(brandsField)
        ? brandsField[0]?.name ?? null
        : brandsField?.name ?? null;

      return {
        id,
        name: String(p.name ?? ""),
        unit: String(p.unit ?? ""),
        brand_name: brandName,
      };
    }
  );

  // Agrupa product_ids ausentes por customer_id evitando duplicatas
  const absentByCustomer = new Map<string, Set<string>>();
  for (const row of absentProductsRes.data ?? []) {
    const cId = String(row.customer_id);
    const pId = String(row.product_id);
    if (!validProductIds.has(pId)) continue;
    if (!absentByCustomer.has(cId)) {
      absentByCustomer.set(cId, new Set<string>());
    }
    absentByCustomer.get(cId)!.add(pId);
  }

  // Filtra também na camada de serviço por segurança adicional
  const rawCustomers = (customersRpcRes.data ?? []) as Array<{
    id: string;
    name: string;
    address: string | null;
    pool_volume_m3: number | null;
    pool_size: string | null;
    company_id: string;
    funcionario_id: string | null;
    funcionario_name: string | null;
  }>;

  const permittedCustomers = isDono
    ? rawCustomers
    : rawCustomers.filter((c) => c.funcionario_id === user.id);

  const customers: CustomerWithAbsentProducts[] = permittedCustomers.map(
    (c) => ({
      ...c,
      absentProductIds: Array.from(absentByCustomer.get(c.id) ?? []),
    })
  );

  const employees: CompanyEmployee[] = [];
  if (isDono && employeesRes.data) {
    for (const emp of employeesRes.data as Array<Record<string, unknown>>) {
      const empRoles = emp.roles as
        | { name?: string }
        | { name?: string }[]
        | null;
      const empRoleName = Array.isArray(empRoles)
        ? empRoles[0]?.name ?? ""
        : empRoles?.name ?? "";
      if (
        emp.ativo === true &&
        ["funcionario", "dono", "admin"].includes(empRoleName.toLowerCase())
      ) {
        employees.push({
          id: String(emp.id),
          full_name: String(emp.full_name ?? ""),
          role_name: empRoleName,
        });
      }
    }
  }

  return {
    userId: user.id,
    companyId,
    isDono,
    roleName,
    customers,
    products,
    employees,
  };
}

/**
 * Registra um ou mais produtos como ausentes na residência do cliente.
 * - Políticas RLS do PostgreSQL validam company_id, produto da empresa e permissão Dono/Funcionário.
 * - A constraint UNIQUE(customer_id, product_id) impede duplicidades.
 * - Registros históricos (legacy_present = true) são preservados sem sobrescrever a flag legacy_present.
 * - Nenhuma movimentação de estoque é executada.
 */
export async function addAbsentCustomerProducts(params: {
  customerId: string;
  productIds: string[];
  companyId: string;
}): Promise<void> {
  const { customerId, productIds, companyId } = params;
  const uniqueProductIds = Array.from(new Set(productIds.filter(Boolean)));
  if (uniqueProductIds.length === 0) return;

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error("Sessão expirada. Faça login novamente.");
  }

  const now = new Date().toISOString();
  const payload = uniqueProductIds.map((productId) => ({
    customer_id: customerId,
    product_id: productId,
    company_id: companyId,
    is_absent: true,
    updated_by: user.id,
    updated_at: now,
  }));

  const { error } = await supabase
    .from("customer_products")
    .upsert(payload, { onConflict: "customer_id,product_id" });

  if (error) {
    throw new Error(
      error.code === "42501"
        ? "Sem permissão para registrar produtos ausentes neste cliente."
        : error.message
    );
  }
}

/**
 * Remove um produto da lista de produtos ausentes do cliente.
 * - Para vínculos novos (legacy_present = false), remove o registro de ausência.
 * - Para registros históricos (legacy_present = true), apenas desativa is_absent = false
 *   sem excluir o dado histórico.
 * - Não altera o cadastro geral do produto nem o estoque.
 */
export async function removeAbsentCustomerProduct(params: {
  customerId: string;
  productId: string;
  companyId: string;
}): Promise<void> {
  const { customerId, productId, companyId } = params;

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error("Sessão expirada. Faça login novamente.");
  }

  const now = new Date().toISOString();

  const [deleteRes, clearLegacyRes] = await Promise.all([
    supabase
      .from("customer_products")
      .delete()
      .eq("customer_id", customerId)
      .eq("product_id", productId)
      .eq("company_id", companyId)
      .eq("legacy_present", false),
    supabase
      .from("customer_products")
      .update({
        is_absent: false,
        updated_by: user.id,
        updated_at: now,
      })
      .eq("customer_id", customerId)
      .eq("product_id", productId)
      .eq("company_id", companyId)
      .eq("legacy_present", true),
  ]);

  const error = deleteRes.error || clearLegacyRes.error;
  if (error) {
    throw new Error(
      error.code === "42501"
        ? "Sem permissão para remover produtos ausentes deste cliente."
        : error.message
    );
  }
}

/**
 * Designa ou remove um cliente de um funcionário.
 * Executado via função RPC no banco que valida explicitamente se o usuário é Dono/Admin
 * e sincroniza também os agendamentos pendentes e dias de limpeza do cliente.
 */
export async function assignCustomerToEmployee(
  customerId: string,
  funcionarioId: string | null
): Promise<void> {
  const { error } = await supabase.rpc("assign_customer_employee", {
    p_customer_id: customerId,
    p_funcionario_id: funcionarioId || null,
  });

  if (error) {
    throw new Error(
      error.code === "42501"
        ? "Apenas o dono pode designar ou remover clientes dos funcionários."
        : error.message
    );
  }
}
