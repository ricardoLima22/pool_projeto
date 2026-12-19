import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  createAndDeliverNotifications,
  formatPoolListSummary,
  getBrazilDateInfo,
  getSupabaseAdmin,
  NotificationInsertInput,
} from "@/lib/notificationsServer";

function isAuthorizedCronRequest(req: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;

  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";
  if (!token) return false;

  const a = Buffer.from(token);
  const b = Buffer.from(secret);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function resolveCommercialSlot(hourBR: number, force: boolean): string | null {
  if (hourBR >= 7 && hourBR < 12) return "slot-08";
  if (hourBR >= 12 && hourBR < 17) return "slot-13";
  if (hourBR >= 17 && hourBR <= 21) return "slot-18";
  if (force) return `slot-manual-${String(hourBR).padStart(2, "0")}`;
  return null;
}

/**
 * POST /api/notifications/cron/pending-visits
 * Executado em horário comercial a cada 5h (08h, 13h e 18h Brasília) via GitHub Actions.
 * Garante a agenda do dia, verifica piscinas ainda pendentes hoje e envia 1 resumo por
 * funcionário responsável + 1 resumo consolidado para o(s) dono(s) da empresa.
 */
export async function POST(req: Request) {
  try {
    if (!isAuthorizedCronRequest(req)) {
      return NextResponse.json(
        { error: "Não autorizado." },
        { status: 401 }
      );
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json(
        { error: "SUPABASE_SERVICE_ROLE_KEY não configurada no servidor." },
        { status: 500 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const force = body?.force === true;
    const onlyCompanyId =
      typeof body?.companyId === "string" ? body.companyId.trim() : null;

    const { dateStr, hour, dayOfWeek, dayStartISO, dayEndISO } =
      getBrazilDateInfo();
    const slot = resolveCommercialSlot(hour, force);

    if (!slot) {
      return NextResponse.json({
        success: true,
        skipped: "outside_commercial_hours",
        dateStr,
        hourBR: hour,
      });
    }

    let companiesQuery = admin.from("companies").select("id, name");
    if (onlyCompanyId) {
      companiesQuery = companiesQuery.eq("id", onlyCompanyId);
    }
    const { data: companies, error: compErr } = await companiesQuery;

    if (compErr || !companies) {
      return NextResponse.json(
        { error: compErr?.message || "Erro ao listar empresas." },
        { status: 500 }
      );
    }

    const notificationsToCreate: NotificationInsertInput[] = [];
    let companiesWithPending = 0;

    for (const company of companies) {
      const companyId = String(company.id);

      // 1. Clientes da empresa + perfis ativos
      const [customersRes, profilesRes] = await Promise.all([
        admin
          .from("customers")
          .select("id, name, funcionario_id")
          .eq("company_id", companyId),
        admin
          .from("profiles")
          .select("id, full_name, ativo, roles(name)")
          .eq("company_id", companyId),
      ]);

      const customers = customersRes.data ?? [];
      if (customers.length === 0) continue;

      const customerMap = new Map<
        string,
        { id: string; name: string; funcionario_id: string | null }
      >();
      const customerIds: string[] = [];
      for (const c of customers) {
        const id = String(c.id);
        customerIds.push(id);
        customerMap.set(id, {
          id,
          name: String(c.name || "Cliente"),
          funcionario_id: c.funcionario_id ? String(c.funcionario_id) : null,
        });
      }

      // 2. Garante agendamentos de HOJE caso ninguém tenha aberto o app ainda
      const [todayDaysRes, existingTodayRes] = await Promise.all([
        admin
          .from("customer_cleaning_days")
          .select("customer_id, funcionario_id")
          .in("customer_id", customerIds)
          .eq("dia_semana", dayOfWeek),
        admin
          .from("cleaning_schedules")
          .select("id, customer_id, funcionario_id, status")
          .eq("company_id", companyId)
          .eq("data_agendada", dateStr),
      ]);

      const existingByCustomer = new Set<string>(
        (existingTodayRes.data ?? []).map((s) => String(s.customer_id))
      );

      const missingSchedules: Array<{
        company_id: string;
        customer_id: string;
        funcionario_id: string | null;
        data_agendada: string;
        status: string;
      }> = [];

      for (const row of todayDaysRes.data ?? []) {
        const custId = String(row.customer_id);
        if (existingByCustomer.has(custId)) continue;
        existingByCustomer.add(custId);
        const cust = customerMap.get(custId);
        missingSchedules.push({
          company_id: companyId,
          customer_id: custId,
          funcionario_id:
            (row.funcionario_id ? String(row.funcionario_id) : null) ||
            cust?.funcionario_id ||
            null,
          data_agendada: dateStr,
          status: "pendente",
        });
      }

      if (missingSchedules.length > 0) {
        await admin.from("cleaning_schedules").insert(missingSchedules);
      }

      // 3. Busca pendentes de hoje + visitas já concluídas hoje (fuso Brasília)
      const [pendingRes, visitsTodayRes] = await Promise.all([
        admin
          .from("cleaning_schedules")
          .select("id, customer_id, funcionario_id, status")
          .eq("company_id", companyId)
          .eq("data_agendada", dateStr)
          .eq("status", "pendente"),
        admin
          .from("visits")
          .select("customer_id")
          .in("customer_id", customerIds)
          .gte("visit_date", dayStartISO)
          .lt("visit_date", dayEndISO),
      ]);

      const visitedTodaySet = new Set<string>(
        (visitsTodayRes.data ?? []).map((v) => String(v.customer_id))
      );

      // Deduplica por customer_id e exclui quem já tem visita hoje
      const pendingByCustomer = new Map<
        string,
        { customerId: string; customerName: string; funcionarioId: string | null }
      >();

      for (const sched of pendingRes.data ?? []) {
        const custId = String(sched.customer_id);
        if (visitedTodaySet.has(custId)) continue;
        if (pendingByCustomer.has(custId)) continue;

        const cust = customerMap.get(custId);
        if (!cust) continue;

        pendingByCustomer.set(custId, {
          customerId: custId,
          customerName: cust.name,
          funcionarioId:
            (sched.funcionario_id ? String(sched.funcionario_id) : null) ||
            cust.funcionario_id ||
            null,
        });
      }

      if (pendingByCustomer.size === 0) continue;
      companiesWithPending += 1;

      // 4. Mapa de perfis ativos (donos e funcionários)
      const activeProfiles = new Map<
        string,
        { id: string; fullName: string; isOwner: boolean }
      >();
      const ownerIds: string[] = [];

      for (const p of profilesRes.data ?? []) {
        if (p.ativo === false) continue;
        const rawRoles = p.roles as
          | { name?: string }
          | Array<{ name?: string }>
          | null;
        const roleName = (
          Array.isArray(rawRoles) ? rawRoles[0]?.name : rawRoles?.name
        )?.toLowerCase() ?? "";
        const isOwner =
          roleName.startsWith("dono") || roleName.startsWith("admin");
        const id = String(p.id);
        activeProfiles.set(id, {
          id,
          fullName: String(p.full_name || "Responsável").trim(),
          isOwner,
        });
        if (isOwner) ownerIds.push(id);
      }

      const ownerSet = new Set(ownerIds);

      // 5. Agrupa pendentes por funcionário responsável
      const poolsByEmployee = new Map<string, string[]>();
      const allPendingNames: string[] = [];

      for (const item of pendingByCustomer.values()) {
        allPendingNames.push(item.customerName);
        if (item.funcionarioId && activeProfiles.has(item.funcionarioId)) {
          const list = poolsByEmployee.get(item.funcionarioId) ?? [];
          list.push(item.customerName);
          poolsByEmployee.set(item.funcionarioId, list);
        }
      }

      // 6. Cria 1 resumo por funcionário (exceto se ele também for dono, pois receberá o resumo consolidado)
      for (const [employeeId, poolNames] of poolsByEmployee.entries()) {
        if (ownerSet.has(employeeId)) continue;
        const count = poolNames.length;
        const summary = formatPoolListSummary(poolNames, 3);

        notificationsToCreate.push({
          company_id: companyId,
          recipient_id: employeeId,
          actor_id: null,
          type: "visitas_pendentes",
          title:
            count === 1
              ? "1 piscina pendente hoje"
              : `${count} piscinas pendentes hoje`,
          body: `Ainda ${count === 1 ? "falta" : "faltam"} ${count} ${count === 1 ? "piscina" : "piscinas"} na sua rota de hoje: ${summary}.`,
          url: "/funcionario",
          metadata: {
            date: dateStr,
            slot,
            pending_count: count,
            pool_names: poolNames.slice(0, 15),
          },
          dedupe_key: `pending_visits:${dateStr}:${slot}:${employeeId}`,
        });
      }

      // 7. Cria 1 resumo consolidado para cada Dono/Admin ativo da empresa
      const totalPending = pendingByCustomer.size;
      const summaryAll = formatPoolListSummary(allPendingNames, 3);
      const breakdownParts: string[] = [];
      for (const [empId, list] of poolsByEmployee.entries()) {
        const firstName =
          activeProfiles.get(empId)?.fullName.split(" ")[0] || "Equipe";
        breakdownParts.push(`${firstName}: ${list.length}`);
      }
      const breakdownText =
        breakdownParts.length > 0
          ? ` (${breakdownParts.slice(0, 3).join(", ")}${breakdownParts.length > 3 ? "…" : ""})`
          : "";

      for (const ownerId of ownerIds) {
        notificationsToCreate.push({
          company_id: companyId,
          recipient_id: ownerId,
          actor_id: null,
          type: "visitas_pendentes",
          title:
            totalPending === 1
              ? "1 piscina pendente hoje"
              : `${totalPending} piscinas pendentes hoje`,
          body: `${totalPending === 1 ? "Falta" : "Faltam"} ${totalPending} ${totalPending === 1 ? "piscina" : "piscinas"} hoje${breakdownText}: ${summaryAll}.`,
          url: "/home",
          metadata: {
            date: dateStr,
            slot,
            pending_count: totalPending,
            pool_names: allPendingNames.slice(0, 15),
          },
          dedupe_key: `pending_visits:${dateStr}:${slot}:${ownerId}`,
        });
      }
    }

    const delivery = await createAndDeliverNotifications(
      admin,
      notificationsToCreate
    );

    return NextResponse.json({
      success: true,
      dateStr,
      hourBR: hour,
      slot,
      companiesChecked: companies.length,
      companiesWithPending,
      ...delivery,
    });
  } catch (err) {
    console.error("[POST /api/notifications/cron/pending-visits] Erro:", err);
    return NextResponse.json(
      { error: "Erro interno ao processar lembretes de visitas pendentes." },
      { status: 500 }
    );
  }
}
