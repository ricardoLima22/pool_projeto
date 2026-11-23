from datetime import datetime, timezone
from fastapi import APIRouter, HTTPException, Depends
from database import supabase
from schemas import (
    CustomerAbsentProductsAddSchema,
    CustomerAbsentProductRemoveSchema,
    CustomerDesignationSchema,
)
from security import verificar_token

router = APIRouter(
    prefix="/produtos-clientes",
    tags=["Produtos Ausentes nos Clientes"],
)


def _obter_contexto_usuario(token_payload: dict) -> dict:
    user_id = token_payload.get("sub")
    if not user_id:
        raise HTTPException(status_code=401, detail="Usuário não identificado no token.")

    res_profile = (
        supabase.table("profiles")
        .select("id, company_id, role_id, roles(name)")
        .eq("id", user_id)
        .single()
        .execute()
    )
    profile = res_profile.data
    if not profile or not profile.get("company_id"):
        raise HTTPException(status_code=403, detail="Perfil ou empresa não encontrados.")

    roles_data = profile.get("roles")
    if isinstance(roles_data, list):
        role_name = (roles_data[0].get("name") if roles_data else "") or ""
    elif isinstance(roles_data, dict):
        role_name = roles_data.get("name") or ""
    else:
        role_name = ""

    is_dono = role_name.lower() in ("dono", "admin")

    return {
        "user_id": str(user_id),
        "company_id": str(profile["company_id"]),
        "role_name": role_name,
        "is_dono": is_dono,
    }


@router.get("/")
async def listar_produtos_ausentes_nos_clientes(token_payload: dict = Depends(verificar_token)):
    try:
        ctx = _obter_contexto_usuario(token_payload)
        company_id = ctx["company_id"]
        user_id = ctx["user_id"]
        is_dono = ctx["is_dono"]

        # 1. Busca clientes conforme permissão do perfil
        query_clientes = (
            supabase.table("customers")
            .select("id, name, address, pool_volume_m3, pool_size, company_id, funcionario_id")
            .eq("company_id", company_id)
        )
        if not is_dono:
            query_clientes = query_clientes.eq("funcionario_id", user_id)

        res_clientes = query_clientes.order("name").execute()
        clientes = res_clientes.data or []

        # 2. Busca todos os produtos da empresa
        res_produtos = (
            supabase.table("products")
            .select("id, name, unit, brand_id, brands(name)")
            .eq("company_id", company_id)
            .order("name")
            .execute()
        )
        produtos = res_produtos.data or []
        valid_product_ids = {str(p["id"]) for p in produtos}

        # 3. Busca apenas os produtos marcados como ausentes nos clientes permitidos
        customer_ids = [str(c["id"]) for c in clientes]
        absent_by_customer = {cid: [] for cid in customer_ids}

        if customer_ids:
            res_vinculos = (
                supabase.table("customer_products")
                .select("customer_id, product_id")
                .eq("company_id", company_id)
                .eq("is_absent", True)
                .in_("customer_id", customer_ids)
                .execute()
            )
            seen = set()
            for row in res_vinculos.data or []:
                cid = str(row["customer_id"])
                pid = str(row["product_id"])
                if cid in absent_by_customer and pid in valid_product_ids and (cid, pid) not in seen:
                    seen.add((cid, pid))
                    absent_by_customer[cid].append(pid)

        clientes_formatados = []
        clientes_com_ausentes = 0
        total_produtos_ausentes = 0

        for c in clientes:
            cid = str(c["id"])
            pids = absent_by_customer.get(cid, [])
            if len(pids) > 0:
                clientes_com_ausentes += 1
            total_produtos_ausentes += len(pids)
            clientes_formatados.append({
                **c,
                "absent_product_ids": pids,
                "absent_products_count": len(pids),
            })

        return {
            "role": ctx["role_name"],
            "is_dono": is_dono,
            "indicadores": {
                "total_clientes": len(clientes_formatados),
                "clientes_com_ausentes": clientes_com_ausentes,
                "total_produtos_ausentes": total_produtos_ausentes,
            },
            "customers": clientes_formatados,
            "products": produtos,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/ausentes")
async def adicionar_produtos_ausentes(
    dados: CustomerAbsentProductsAddSchema,
    token_payload: dict = Depends(verificar_token),
):
    try:
        ctx = _obter_contexto_usuario(token_payload)
        company_id = ctx["company_id"]
        user_id = ctx["user_id"]
        is_dono = ctx["is_dono"]

        customer_id = str(dados.customer_id)
        raw_ids = list(dados.product_ids or [])
        if dados.product_id:
            raw_ids.append(dados.product_id)

        unique_product_ids = list(dict.fromkeys(str(pid) for pid in raw_ids))
        if not unique_product_ids:
            raise HTTPException(
                status_code=400,
                detail="Informe ao menos um produto (product_id ou product_ids).",
            )

        # Valida cliente e permissão
        res_cliente = (
            supabase.table("customers")
            .select("id, company_id, funcionario_id")
            .eq("id", customer_id)
            .eq("company_id", company_id)
            .single()
            .execute()
        )
        cliente = res_cliente.data
        if not cliente:
            raise HTTPException(status_code=404, detail="Cliente não encontrado.")

        if not is_dono and str(cliente.get("funcionario_id") or "") != user_id:
            raise HTTPException(
                status_code=403,
                detail="Acesso negado: você só pode alterar produtos ausentes de clientes designados a você.",
            )

        # Valida se todos os produtos pertencem à empresa
        res_produtos = (
            supabase.table("products")
            .select("id")
            .eq("company_id", company_id)
            .in_("id", unique_product_ids)
            .execute()
        )
        encontrados = {str(p["id"]) for p in (res_produtos.data or [])}
        if len(encontrados) != len(unique_product_ids):
            raise HTTPException(
                status_code=404,
                detail="Um ou mais produtos não foram encontrados para esta empresa.",
            )

        now_iso = datetime.now(timezone.utc).isoformat()
        rows = [
            {
                "customer_id": customer_id,
                "product_id": pid,
                "company_id": company_id,
                "is_absent": True,
                "updated_by": user_id,
                "updated_at": now_iso,
            }
            for pid in unique_product_ids
        ]

        supabase.table("customer_products").upsert(
            rows,
            on_conflict="customer_id,product_id",
        ).execute()

        return {
            "status": "sucesso",
            "customer_id": customer_id,
            "product_ids": unique_product_ids,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.delete("/ausentes")
async def remover_produto_ausente(
    dados: CustomerAbsentProductRemoveSchema,
    token_payload: dict = Depends(verificar_token),
):
    try:
        ctx = _obter_contexto_usuario(token_payload)
        company_id = ctx["company_id"]
        user_id = ctx["user_id"]
        is_dono = ctx["is_dono"]

        customer_id = str(dados.customer_id)
        product_id = str(dados.product_id)

        # Valida cliente e permissão
        res_cliente = (
            supabase.table("customers")
            .select("id, company_id, funcionario_id")
            .eq("id", customer_id)
            .eq("company_id", company_id)
            .single()
            .execute()
        )
        cliente = res_cliente.data
        if not cliente:
            raise HTTPException(status_code=404, detail="Cliente não encontrado.")

        if not is_dono and str(cliente.get("funcionario_id") or "") != user_id:
            raise HTTPException(
                status_code=403,
                detail="Acesso negado: você só pode alterar produtos ausentes de clientes designados a você.",
            )

        now_iso = datetime.now(timezone.utc).isoformat()

        # Exclui vínculos novos de ausência e preserva registros históricos (legacy_present = true)
        supabase.table("customer_products").delete().eq(
            "customer_id", customer_id
        ).eq("product_id", product_id).eq("company_id", company_id).eq(
            "legacy_present", False
        ).execute()

        supabase.table("customer_products").update(
            {
                "is_absent": False,
                "updated_by": user_id,
                "updated_at": now_iso,
            }
        ).eq("customer_id", customer_id).eq("product_id", product_id).eq(
            "company_id", company_id
        ).eq("legacy_present", True).execute()

        return {
            "status": "sucesso",
            "customer_id": customer_id,
            "product_id": product_id,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.patch("/{customer_id}/designacao")
async def designar_cliente_funcionario(
    customer_id: str,
    dados: CustomerDesignationSchema,
    token_payload: dict = Depends(verificar_token),
):
    try:
        ctx = _obter_contexto_usuario(token_payload)
        if not ctx["is_dono"]:
            raise HTTPException(
                status_code=403,
                detail="Apenas o dono pode designar ou remover clientes dos funcionários.",
            )

        company_id = ctx["company_id"]
        novo_func_id = str(dados.funcionario_id) if dados.funcionario_id else None

        res_cliente = (
            supabase.table("customers")
            .select("id, company_id")
            .eq("id", customer_id)
            .eq("company_id", company_id)
            .single()
            .execute()
        )
        if not res_cliente.data:
            raise HTTPException(status_code=404, detail="Cliente não encontrado.")

        if novo_func_id:
            res_func = (
                supabase.table("profiles")
                .select("id, company_id")
                .eq("id", novo_func_id)
                .eq("company_id", company_id)
                .single()
                .execute()
            )
            if not res_func.data:
                raise HTTPException(status_code=400, detail="Funcionário inválido para esta empresa.")

        supabase.table("customers").update({"funcionario_id": novo_func_id}).eq(
            "id", customer_id
        ).eq("company_id", company_id).execute()

        supabase.table("cleaning_schedules").update({"funcionario_id": novo_func_id}).eq(
            "customer_id", customer_id
        ).eq("status", "pendente").execute()

        supabase.table("customer_cleaning_days").update({"funcionario_id": novo_func_id}).eq(
            "customer_id", customer_id
        ).execute()

        return {
            "status": "sucesso",
            "customer_id": customer_id,
            "funcionario_id": novo_func_id,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))
