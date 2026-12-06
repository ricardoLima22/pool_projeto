import { NextResponse } from "next/server";
import { getAuthenticatedRequestContext } from "@/lib/apiAuth";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SELECT_FIELDS = "id, company_id, name, pix_key, created_at, updated_at";

/**
 * GET /api/pix-keys
 * Lista todas as chaves Pix cadastradas pela empresa autenticada (isolado por company_id).
 */
export async function GET(req: Request) {
  try {
    const ctx = await getAuthenticatedRequestContext(req);
    if (ctx.error) {
      return NextResponse.json({ error: ctx.error }, { status: ctx.status });
    }

    if (!ctx.isDono) {
      return NextResponse.json(
        {
          error:
            "Acesso negado: apenas o Dono/Admin pode consultar as chaves Pix da empresa.",
        },
        { status: 403 }
      );
    }

    const { supabase, companyId } = ctx;
    const { data, error } = await supabase
      .from("pix_key")
      .select(SELECT_FIELDS)
      .eq("company_id", companyId)
      .order("name", { ascending: true })
      .order("created_at", { ascending: true });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ pixKeys: data ?? [] });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Erro interno no servidor.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * POST /api/pix-keys
 * Cadastra uma nova chave Pix para a empresa autenticada, impedindo duplicidade dentro da mesma empresa.
 */
export async function POST(req: Request) {
  try {
    const ctx = await getAuthenticatedRequestContext(req);
    if (ctx.error) {
      return NextResponse.json({ error: ctx.error }, { status: ctx.status });
    }

    if (!ctx.isDono) {
      return NextResponse.json(
        {
          error:
            "Acesso negado: apenas o Dono/Admin pode cadastrar chaves Pix.",
        },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Corpo da requisição inválido." },
        { status: 400 }
      );
    }

    const name = String(body.name || "").trim();
    const pixKey = String(body.pix_key || "").trim();

    if (!name) {
      return NextResponse.json(
        { error: "Informe um nome de identificação para a chave Pix." },
        { status: 400 }
      );
    }
    if (name.length > 80) {
      return NextResponse.json(
        { error: "O nome de identificação deve ter no máximo 80 caracteres." },
        { status: 400 }
      );
    }
    if (!pixKey) {
      return NextResponse.json(
        { error: "Informe o valor da chave Pix." },
        { status: 400 }
      );
    }
    if (pixKey.length > 140) {
      return NextResponse.json(
        { error: "A chave Pix deve ter no máximo 140 caracteres." },
        { status: 400 }
      );
    }

    const { supabase, companyId } = ctx;

    const { data, error } = await supabase
      .from("pix_key")
      .insert({
        company_id: companyId,
        name,
        pix_key: pixKey,
      })
      .select(SELECT_FIELDS)
      .single();

    if (error) {
      if (error.code === "23505") {
        return NextResponse.json(
          { error: "Esta chave Pix já está cadastrada para esta empresa." },
          { status: 409 }
        );
      }
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ pixKey: data }, { status: 201 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Erro interno no servidor.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * PATCH /api/pix-keys
 * Atualiza nome e/ou valor de uma chave Pix da empresa autenticada.
 */
export async function PATCH(req: Request) {
  try {
    const ctx = await getAuthenticatedRequestContext(req);
    if (ctx.error) {
      return NextResponse.json({ error: ctx.error }, { status: ctx.status });
    }

    if (!ctx.isDono) {
      return NextResponse.json(
        {
          error:
            "Acesso negado: apenas o Dono/Admin pode editar chaves Pix.",
        },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Corpo da requisição inválido." },
        { status: 400 }
      );
    }

    const id = String(body.id || "").trim();
    const name = String(body.name || "").trim();
    const pixKey = String(body.pix_key || "").trim();

    if (!UUID_REGEX.test(id)) {
      return NextResponse.json(
        { error: "Identificador da chave Pix inválido." },
        { status: 400 }
      );
    }
    if (!name) {
      return NextResponse.json(
        { error: "Informe um nome de identificação para a chave Pix." },
        { status: 400 }
      );
    }
    if (name.length > 80) {
      return NextResponse.json(
        { error: "O nome de identificação deve ter no máximo 80 caracteres." },
        { status: 400 }
      );
    }
    if (!pixKey) {
      return NextResponse.json(
        { error: "Informe o valor da chave Pix." },
        { status: 400 }
      );
    }
    if (pixKey.length > 140) {
      return NextResponse.json(
        { error: "A chave Pix deve ter no máximo 140 caracteres." },
        { status: 400 }
      );
    }

    const { supabase, companyId } = ctx;

    const { data, error } = await supabase
      .from("pix_key")
      .update({
        name,
        pix_key: pixKey,
      })
      .eq("id", id)
      .eq("company_id", companyId)
      .select(SELECT_FIELDS)
      .maybeSingle();

    if (error) {
      if (error.code === "23505") {
        return NextResponse.json(
          { error: "Esta chave Pix já está cadastrada para esta empresa." },
          { status: 409 }
        );
      }
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    if (!data) {
      return NextResponse.json(
        { error: "Chave Pix não encontrada para esta empresa." },
        { status: 404 }
      );
    }

    return NextResponse.json({ pixKey: data }, { status: 200 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Erro interno no servidor.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * DELETE /api/pix-keys?id=<uuid>
 * Exclui uma chave Pix pertencente à empresa autenticada.
 */
export async function DELETE(req: Request) {
  try {
    const ctx = await getAuthenticatedRequestContext(req);
    if (ctx.error) {
      return NextResponse.json({ error: ctx.error }, { status: ctx.status });
    }

    if (!ctx.isDono) {
      return NextResponse.json(
        {
          error:
            "Acesso negado: apenas o Dono/Admin pode excluir chaves Pix.",
        },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const body = await req.json().catch(() => ({}));
    const id = String(body?.id || searchParams.get("id") || "").trim();

    if (!UUID_REGEX.test(id)) {
      return NextResponse.json(
        { error: "Identificador da chave Pix inválido." },
        { status: 400 }
      );
    }

    const { supabase, companyId } = ctx;
    const { data, error } = await supabase
      .from("pix_key")
      .delete()
      .eq("id", id)
      .eq("company_id", companyId)
      .select("id")
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    if (!data) {
      return NextResponse.json(
        { error: "Chave Pix não encontrada para esta empresa." },
        { status: 404 }
      );
    }

    return NextResponse.json({ deletedId: data.id }, { status: 200 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Erro interno no servidor.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
