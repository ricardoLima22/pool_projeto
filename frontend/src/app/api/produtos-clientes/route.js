import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

function getAuthenticatedSupabase(req) {
    const authHeader = req.headers.get('authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

    if (!token) {
        return { supabase: null, token: null };
    }

    const supabase = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
        {
            global: {
                headers: {
                    Authorization: `Bearer ${token}`,
                },
            },
        }
    );

    return { supabase, token };
}

async function getAuthenticatedUserContext(supabase) {
    const {
        data: { user },
        error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
        return { error: 'Não autenticado.', status: 401 };
    }

    const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('id, company_id, role_id, roles(name)')
        .eq('id', user.id)
        .single();

    if (profileError || !profile?.company_id) {
        return { error: 'Perfil ou empresa não encontrados.', status: 403 };
    }

    const roleName = Array.isArray(profile.roles)
        ? profile.roles[0]?.name
        : profile.roles?.name;

    const normalizedRole = (roleName || '').toLowerCase();
    const isDono = normalizedRole === 'dono' || normalizedRole === 'admin';

    return {
        user,
        companyId: profile.company_id,
        roleName: roleName || '',
        isDono,
    };
}

/**
 * GET /api/produtos-clientes
 * Lista clientes permitidos ao usuário, produtos da empresa e vínculos de produtos AUSENTES nos clientes.
 */
export async function GET(req) {
    try {
        const { supabase } = getAuthenticatedSupabase(req);
        if (!supabase) {
            return NextResponse.json({ error: 'Token de autorização não fornecido.' }, { status: 401 });
        }

        const ctx = await getAuthenticatedUserContext(supabase);
        if (ctx.error) {
            return NextResponse.json({ error: ctx.error }, { status: ctx.status });
        }

        const { user, companyId, isDono, roleName } = ctx;

        const [customersRes, productsRes, absentProductsRes] = await Promise.all([
            supabase.rpc('get_accessible_customers_for_products'),
            supabase
                .from('products')
                .select('id, name, unit, brands(name)')
                .eq('company_id', companyId)
                .order('name', { ascending: true }),
            supabase
                .from('customer_products')
                .select('customer_id, product_id')
                .eq('company_id', companyId)
                .eq('is_absent', true),
        ]);

        if (customersRes.error) {
            return NextResponse.json({ error: customersRes.error.message }, { status: 400 });
        }
        if (productsRes.error) {
            return NextResponse.json({ error: productsRes.error.message }, { status: 400 });
        }
        if (absentProductsRes.error) {
            return NextResponse.json({ error: absentProductsRes.error.message }, { status: 400 });
        }

        const products = productsRes.data || [];
        const validProductIds = new Set(products.map((p) => String(p.id)));

        const permittedCustomers = (customersRes.data || []).filter((c) =>
            isDono ? true : c.funcionario_id === user.id
        );

        const absentMap = new Map();
        for (const row of absentProductsRes.data || []) {
            const pId = String(row.product_id);
            if (!validProductIds.has(pId)) continue;
            if (!absentMap.has(row.customer_id)) {
                absentMap.set(row.customer_id, new Set());
            }
            absentMap.get(row.customer_id).add(pId);
        }

        const customers = permittedCustomers.map((c) => ({
            ...c,
            absentProductIds: Array.from(absentMap.get(c.id) || []),
        }));

        return NextResponse.json({
            role: roleName,
            isDono,
            customers,
            products,
        });
    } catch (err) {
        return NextResponse.json({ error: err.message || 'Erro interno no servidor.' }, { status: 500 });
    }
}

/**
 * POST /api/produtos-clientes
 * Registra um ou mais produtos como ausentes na residência de um cliente, validando permissões no back-end.
 */
export async function POST(req) {
    try {
        const { supabase } = getAuthenticatedSupabase(req);
        if (!supabase) {
            return NextResponse.json({ error: 'Token de autorização não fornecido.' }, { status: 401 });
        }

        const ctx = await getAuthenticatedUserContext(supabase);
        if (ctx.error) {
            return NextResponse.json({ error: ctx.error }, { status: ctx.status });
        }

        const { user, companyId, isDono } = ctx;
        const body = await req.json();
        const { customer_id, product_id, product_ids } = body || {};

        const rawIds = Array.isArray(product_ids)
            ? product_ids
            : product_id
            ? [product_id]
            : [];
        const uniqueProductIds = Array.from(new Set(rawIds.filter(Boolean).map(String)));

        if (!customer_id || uniqueProductIds.length === 0) {
            return NextResponse.json(
                { error: 'Parâmetros obrigatórios: customer_id e product_id (ou product_ids).' },
                { status: 400 }
            );
        }

        // Valida se o cliente pertence à empresa e se o usuário tem autorização
        const { data: customer, error: custErr } = await supabase
            .from('customers')
            .select('id, company_id, funcionario_id')
            .eq('id', customer_id)
            .eq('company_id', companyId)
            .single();

        if (custErr || !customer) {
            return NextResponse.json({ error: 'Cliente não encontrado.' }, { status: 404 });
        }

        if (!isDono && customer.funcionario_id !== user.id) {
            return NextResponse.json(
                { error: 'Acesso negado: você só pode alterar produtos ausentes de clientes designados a você.' },
                { status: 403 }
            );
        }

        // Valida se todos os produtos pertencem à mesma empresa
        const { data: foundProducts, error: prodErr } = await supabase
            .from('products')
            .select('id')
            .eq('company_id', companyId)
            .in('id', uniqueProductIds);

        if (prodErr || !foundProducts || foundProducts.length !== uniqueProductIds.length) {
            return NextResponse.json(
                { error: 'Um ou mais produtos não foram encontrados para esta empresa.' },
                { status: 404 }
            );
        }

        const now = new Date().toISOString();
        const rows = uniqueProductIds.map((pid) => ({
            customer_id,
            product_id: pid,
            company_id: companyId,
            is_absent: true,
            updated_by: user.id,
            updated_at: now,
        }));

        const { error } = await supabase
            .from('customer_products')
            .upsert(rows, { onConflict: 'customer_id,product_id' });

        if (error) {
            return NextResponse.json({ error: error.message }, { status: 400 });
        }

        return NextResponse.json({
            status: 'sucesso',
            customer_id,
            product_ids: uniqueProductIds,
        });
    } catch (err) {
        return NextResponse.json({ error: err.message || 'Erro interno no servidor.' }, { status: 500 });
    }
}

/**
 * DELETE /api/produtos-clientes
 * Remove um produto da lista de ausentes de um cliente, preservando registros históricos.
 */
export async function DELETE(req) {
    try {
        const { supabase } = getAuthenticatedSupabase(req);
        if (!supabase) {
            return NextResponse.json({ error: 'Token de autorização não fornecido.' }, { status: 401 });
        }

        const ctx = await getAuthenticatedUserContext(supabase);
        if (ctx.error) {
            return NextResponse.json({ error: ctx.error }, { status: ctx.status });
        }

        const { user, companyId, isDono } = ctx;
        const { searchParams } = new URL(req.url);

        let body = {};
        try {
            body = await req.json();
        } catch {
            body = {};
        }

        const customer_id = body?.customer_id || searchParams.get('customer_id');
        const product_id = body?.product_id || searchParams.get('product_id');

        if (!customer_id || !product_id) {
            return NextResponse.json(
                { error: 'Parâmetros obrigatórios: customer_id e product_id.' },
                { status: 400 }
            );
        }

        // Valida se o cliente pertence à empresa e se o usuário tem autorização
        const { data: customer, error: custErr } = await supabase
            .from('customers')
            .select('id, company_id, funcionario_id')
            .eq('id', customer_id)
            .eq('company_id', companyId)
            .single();

        if (custErr || !customer) {
            return NextResponse.json({ error: 'Cliente não encontrado.' }, { status: 404 });
        }

        if (!isDono && customer.funcionario_id !== user.id) {
            return NextResponse.json(
                { error: 'Acesso negado: você só pode alterar produtos ausentes de clientes designados a você.' },
                { status: 403 }
            );
        }

        const now = new Date().toISOString();
        const [deleteRes, clearLegacyRes] = await Promise.all([
            supabase
                .from('customer_products')
                .delete()
                .eq('customer_id', customer_id)
                .eq('product_id', product_id)
                .eq('company_id', companyId)
                .eq('legacy_present', false),
            supabase
                .from('customer_products')
                .update({
                    is_absent: false,
                    updated_by: user.id,
                    updated_at: now,
                })
                .eq('customer_id', customer_id)
                .eq('product_id', product_id)
                .eq('company_id', companyId)
                .eq('legacy_present', true),
        ]);

        const opError = deleteRes.error || clearLegacyRes.error;
        if (opError) {
            return NextResponse.json({ error: opError.message }, { status: 400 });
        }

        return NextResponse.json({
            status: 'sucesso',
            customer_id,
            product_id,
        });
    } catch (err) {
        return NextResponse.json({ error: err.message || 'Erro interno no servidor.' }, { status: 500 });
    }
}

/**
 * PATCH /api/produtos-clientes
 * Designa ou remove um cliente de um funcionário (exclusivo para Dono/Admin).
 */
export async function PATCH(req) {
    try {
        const { supabase } = getAuthenticatedSupabase(req);
        if (!supabase) {
            return NextResponse.json({ error: 'Token de autorização não fornecido.' }, { status: 401 });
        }

        const ctx = await getAuthenticatedUserContext(supabase);
        if (ctx.error) {
            return NextResponse.json({ error: ctx.error }, { status: ctx.status });
        }

        if (!ctx.isDono) {
            return NextResponse.json(
                { error: 'Acesso negado: apenas o dono pode designar ou remover clientes dos funcionários.' },
                { status: 403 }
            );
        }

        const body = await req.json();
        const { customer_id, funcionario_id } = body || {};

        if (!customer_id) {
            return NextResponse.json({ error: 'customer_id é obrigatório.' }, { status: 400 });
        }

        const { data, error } = await supabase.rpc('assign_customer_employee', {
            p_customer_id: customer_id,
            p_funcionario_id: funcionario_id || null,
        });

        if (error) {
            return NextResponse.json({ error: error.message }, { status: 400 });
        }

        return NextResponse.json({ status: 'sucesso', data });
    } catch (err) {
        return NextResponse.json({ error: err.message || 'Erro interno no servidor.' }, { status: 500 });
    }
}
