from __future__ import annotations
import csv
import io
import json
import re
from fastapi import APIRouter, Depends, Form, Header, HTTPException, Response, UploadFile, status
from fastapi import File as FastApiFile
from pydantic import BaseModel, Field
from iatexto._logging import get_logger
from iatexto.api._deps import _require_session, _require_stage, get_store
from iatexto.api.internal import project_log
from iatexto.api.internal.exports import _safe_export_name
from iatexto.api.internal.store import InMemoryJobStore
from iatexto.api.internal.tasks import _invalidate_from
from iatexto.api.mapping import frontend_state_to_config
from iatexto.i18n import coded, coded_message, error_detail, tr
from iatexto.steps.load.utils.loaders import decodificar_texto
from iatexto.steps.preprocess.utils.lemma_sources import (
    FONTE_LEMA_PADRAO,
    lemas_do_usuario,
    ler_dicionario_usuario,
    normalizar_fonte_lema,
)
from iatexto.termos import canonizar_forma, palavra_do_usuario, tem_emoji

# Dicionário de lemas do projeto — as correções do usuário sobre a fonte
# embarcada da Etapa 03.
#
# Um arquivo por projeto, gravado em ``<projeto>/lemma_dict/user_dict.json``
# no formato ``{lingua: {forma: lema}}``. É um overlay sobre a fonte
# escolhida: permite corrigir vinte palavras do IRaMuTeQ sem descartar as
# outras 143 mil. A leitura também aceita a forma plana, sem idioma — ver
# ``ler_dicionario_usuario``.
#
# A edição é por DIFF (``PATCH``), não por arquivo inteiro: um idioma pode ter
# dezenas de milhares de pares, e mandar tudo a cada tecla seria absurdo. Pelo
# mesmo motivo a leitura é paginada e filtrada no servidor.

log = get_logger(__name__)

router = APIRouter(prefix="/api")

# Teto de tamanho do upload. Um dicionário de lemas escrito à mão tem
# centenas ou poucos milhares de linhas; o do IRaMuTeQ para português, que
# cobre um idioma inteiro, tem 143 mil pares e ~4 MB.
_MAX_BYTES = 16 * 1024 * 1024

# Teto de entradas por página, para uma query maliciosa ou distraída não
# pedir o dicionário inteiro de volta.
_MAX_PAGE_SIZE = 200


# Diff de uma seção de idioma: o que criar/alterar e o que remover.
class LemmaDictPatch(BaseModel):
    upsert: dict[str, str] = Field(default_factory=dict)
    remove: list[str] = Field(default_factory=list)


# Trocar o dicionário muda o resultado da lematização, então invalida o
# pré-processamento e tudo a jusante.
#
# O caminho normal de invalidação é o ``compute_invalidation_anchor`` (``defasagem``) do
# PATCH /state, mas ele compara seções do state — e o arquivo não está lá
# de propósito (o wizard não manda caminhos). Sem esta chamada, enviar ou
# remover um dicionário deixava na tela o resultado do dicionário anterior,
# sem aviso nenhum.
def _invalidar_preprocess(session, store) -> None:
    _invalidate_from(session, "preprocess")
    with session.lock:
        session.current_stage = None
        session.error = None
        session.status = "complete" if session.has_results() else "created"
    store.write_meta(session, completed_stages=list(session.completed_stages))


# Normaliza um código de idioma para o formato que o resto do pipeline usa.
# ``*`` é a seção do dicionário plano, sem idioma, e é endereçável para
# poder ser editada.
def _normalizar_lingua(lingua: str) -> str:
    limpo = (lingua or "").strip().lower()
    if limpo == "*" or (len(limpo) == 2 and limpo.isalpha()):
        return limpo
    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail=coded_message("lemmaDictInvalidLang", lang=lingua),
    )


# Interpreta o arquivo como ``{forma: lema}``, ou como ``{lingua: {forma:
# lema}}`` quando ele traz uma seção por idioma. JSON precisa ser um objeto;
# CSV/TSV precisa ter duas colunas (forma, lema), com ou sem cabeçalho. O
# encoding é detectado como no corpus (UTF-8, Windows-1252...).
#
# Devolve ``{None: mapa}`` para o arquivo de um idioma só (o idioma é o que o
# formulário escolheu) e ``{lingua: mapa, ...}`` para o aninhado — é o formato
# em que o dicionário de normalização é exportado, e sem aceitá-lo de volta
# "carregar em outro projeto" exigiria o usuário picotar o arquivo à mão.
def _parse_dicionario(nome: str, bruto: bytes) -> dict[str | None, dict[str, str]]:
    texto = decodificar_texto(bruto)

    if nome.lower().endswith(".json"):
        try:
            dados = json.loads(texto)
        except ValueError as exc:
            raise coded(ValueError, "lemmaDictInvalidJson", error=exc) from exc
        if not isinstance(dados, dict) or not dados:
            raise coded(ValueError, "lemmaDictJsonNotObject")
        if all(isinstance(valor, dict) for valor in dados.values()):
            return {
                _normalizar_lingua(lingua): _normalizar_pares(mapa.items())
                for lingua, mapa in dados.items()
            }
        return {None: _normalizar_pares(dados.items())}

    delimitador = "\t" if nome.lower().endswith(".tsv") or "\t" in texto[:2000] else ","
    linhas = [linha for linha in csv.reader(io.StringIO(texto), delimiter=delimitador)]
    mapa = _normalizar_pares(
        (linha[0], linha[1]) for linha in linhas if len(linha) >= 2 and linha[0].strip() != "forma"
    )
    if not mapa:
        raise coded(ValueError, "lemmaDictNoPairs")
    return {None: mapa}


# Minúsculas e sem espaço nas pontas, dos dois lados. Normalizar na escrita,
# e não na hora de lematizar, mantém o pipeline com um formato só e faz o
# erro aparecer quando o usuário ainda tem o arquivo em mãos.
#
# **Token vazio é DESCARTE**, não par inválido: a forma passa a não produzir
# token nenhum, que é a mesma representação que o pipeline já usa para
# stopword (``tokens_mapper`` grava ``""``, e a Etapa 04 monta as "stopwords
# reconhecidas" justamente a partir dela). É o que dá remoção POR IDIOMA, que
# a lista de stopwords não oferece — ela é uma só para o corpus inteiro.
#
# Emoji é aceito dos dois lados (``🤦‍♀ → 🤦``), sem seletor e sem tom de
# pele, que é como o texto chega à correção.
#
# Token que não tem letra nenhuma é recusado. Antes qualquer string passava:
# quem escrevia ``''`` achando que era vazio gravava um token de dois
# apóstrofos, que sobrevivia ao teste de stopword e só era descartado lá na
# frente pela regra de termo (``iatexto.termos``) — a palavra sumia sem
# aparecer em lugar nenhum do relatório.
def _normalizar_pares(pares) -> dict[str, str]:
    normalizados: dict[str, str] = {}
    for forma, lema in pares:
        chave = palavra_do_usuario(str(forma).strip().lower())
        if not chave:
            continue
        token = "" if lema is None else palavra_do_usuario(str(lema).strip().lower())
        if token and not re.search(r"\w", token) and not tem_emoji(token):
            raise coded(ValueError, "lemmaDictTokenNoLetter", form=chave, token=token)
        normalizados[chave] = token
    return normalizados


# Contagem por idioma, que é o que a Etapa 03 mostra ao lado da fonte.
def _estado(caminho) -> dict[str, object]:
    por_lingua = ler_dicionario_usuario(str(caminho) if caminho else None)
    contagens = {lingua: len(mapa) for lingua, mapa in por_lingua.items()}
    total = sum(contagens.values())
    return {"present": total > 0, "entries": total, "byLanguage": contagens}


# O dicionário forma→token que a análise DE FATO produziu, para baixar.
#
# Não é o dicionário de correções: é a materialização da normalização inteira
# — minusculização, limpeza, lema, correções do usuário, stem e acentos —,
# uma linha por forma que SOBREVIVE ao pré-processamento. É o que permite
# publicar junto com o trabalho o que foi realmente aplicado, em vez de
# descrever a configuração e pedir fé.
#
# Sai no MESMO formato do dicionário do projeto (``{lingua: {forma: token}}``),
# e por isso volta pelo upload em outro projeto sem conversão. Em multilíngue
# são os mappers POR IDIOMA, não o global: o global é uma projeção com perda
# ("vazio vence") e reimportá-lo apagaria de um idioma o que é stopword só no
# outro.
#
# As formas removidas como stopword ficam de FORA, ainda que o formato
# saiba representá-las (token vazio = descarte). Incluí-las transformaria a
# lista de stopwords inteira — centenas de entradas por idioma — em
# correções do projeto ao importar em outro lugar, o que é o oposto do que
# este arquivo deve carregar: as remoções pertencem à lista, não ao
# dicionário de correções. O registro do que foi removido vive na Etapa 04 e
# no relatório.
@router.get(
    "/jobs/{job_id}/normalization-dict",
    response_class=Response,
    responses={200: {"content": {"application/json": {}}}},
)
def export_normalization_dict(
    job_id: str,
    store: InMemoryJobStore = Depends(get_store),
    accept_language: str | None = Header(default=None),
) -> Response:
    session = _require_session(job_id, store)
    _require_stage(session, "preprocess")

    por_lingua = session.tokens_mapper_por_lingua or {}
    if not por_lingua:
        linguas = list(session.linguas_utilizadas or [])
        por_lingua = {(linguas[0] if linguas else "*"): session.tokens_mapper or {}}

    corpo = json.dumps(
        {
            lingua: {forma: token for forma, token in sorted(mapa.items()) if token}
            for lingua, mapa in sorted(por_lingua.items())
        },
        ensure_ascii=False,
        indent=1,
    )
    nome = _safe_export_name(
        session.name, tr(accept_language, "exports:files.normalization"), "json"
    )
    return Response(
        content=corpo.encode("utf-8"),
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{nome}"'},
    )


# Estado do dicionário do projeto, para a Etapa 03 saber se há customização.
@router.get("/jobs/{job_id}/lemma-dict")
def get_lemma_dict(job_id: str, store: InMemoryJobStore = Depends(get_store)) -> dict[str, object]:
    session = _require_session(job_id, store)
    return _estado(session.lemma_dict_path)


# Uma página das entradas de um idioma, filtrada pelo servidor.
#
# Paginar aqui, e não no cliente, é o que permite editar um dicionário de
# 143 mil pares: o modal nunca segura mais que uma página na memória.
@router.get("/jobs/{job_id}/lemma-dict/{lingua}")
def list_lemma_dict(
    job_id: str,
    lingua: str,
    q: str = "",
    page: int = 0,
    page_size: int = 20,
    store: InMemoryJobStore = Depends(get_store),
) -> dict[str, object]:
    session = _require_session(job_id, store)
    codigo = _normalizar_lingua(lingua)
    mapa = ler_dicionario_usuario(
        str(session.lemma_dict_path) if session.lemma_dict_path else None
    ).get(codigo, {})

    termo = q.strip().lower()
    pares = sorted(
        (forma, lema)
        for forma, lema in mapa.items()
        if not termo or termo in forma or termo in lema
    )
    tamanho = max(1, min(page_size, _MAX_PAGE_SIZE))
    inicio = max(0, page) * tamanho
    return {
        "lingua": codigo,
        "total": len(pares),
        "rows": [
            {"forma": forma, "lema": lema} for forma, lema in pares[inicio : inicio + tamanho]
        ],
    }


# O TOKEN FINAL que a configuração atual produz para uma forma, e se o
# projeto já a sobrescreve.
#
# Existe porque o editor mostra só as CORREÇÕES do usuário, e um projeto novo
# começa com a tabela vazia — o que se lê como "não há dicionário", quando na
# verdade a fonte embarcada está ativa com suas 143 mil entradas.
#
# Roda a CADEIA INTEIRA, não só o dicionário de lemas: com a stemização
# ligada é o Snowball que decide o token final, e mostrar o lema seria mentir
# sobre o que vai para o vocabulário. Token vazio significa que a forma é
# stopword e some antes de chegar lá — informação que o usuário precisa antes
# de escrever uma correção que não teria efeito nenhum.
#
# São DUAS perguntas, e cada uma quer um processador diferente:
#
#   - ``token`` é o que a FONTE faz com a forma, sem as correções do projeto.
#     É o contraste que permite decidir se vale escrever a sua.
#   - ``stopword`` e ``descartada`` são o que o pipeline REAL faz, correções
#     incluídas. Antes as duas saíam do mesmo processador sem o dicionário, e
#     a linha mentia depois de uma correção: marcar "direita" como não
#     reduzida devolve "direito" ao vocabulário, mas a tela continuava
#     dizendo que "direito" era removida como stopword.
#
# Um processador só atende as duas: ``sem_correcoes`` é uma cópia rasa que
# compartilha o dicionário da fonte por referência, sem recarregá-lo.
@router.get("/jobs/{job_id}/lemma-dict/{lingua}/lookup")
def lookup_lemma(
    job_id: str, lingua: str, forma: str = "", store: InMemoryJobStore = Depends(get_store)
) -> dict[str, object]:
    from iatexto.steps.preprocess.tokenize import PreProcessadorTexto
    from iatexto.steps.preprocess.utils.stopword_sources import carregar_stopwords

    session = _require_session(job_id, store)
    codigo = _normalizar_lingua(lingua)
    chave = canonizar_forma((forma or "").strip().lower())
    vazio = {
        "forma": chave,
        "fonte": None,
        "token": None,
        "stopword": False,
        "descartada": False,
        "sobrescrito": False,
    }
    if not chave or codigo == "*":
        return vazio

    cfg = frontend_state_to_config(session.state)
    # O wizard nunca manda caminho; quem resolve o dicionário do projeto é o
    # servidor, como em ``_config_do_session`` e no endpoint de divergências.
    if session.lemma_dict_path is not None:
        cfg.preprocess.lematizacao_dict_usuario = str(session.lemma_dict_path)
    kwargs = cfg.preprocess.model_dump_preprocess_only()
    stopwords = (
        carregar_stopwords(codigo, list(cfg.preprocess.stopwords_fontes))
        if cfg.preprocess.remocao_stopwords
        else set()
    )
    processador = PreProcessadorTexto(stopwords, [codigo], **kwargs)
    token_real = processador.pre_processar_texto(chave).strip()
    token_fonte = processador.sem_correcoes().pre_processar_texto(chave).strip()

    overlay = lemas_do_usuario(
        codigo, str(session.lemma_dict_path) if session.lemma_dict_path else None
    )
    return {
        "forma": chave,
        "fonte": normalizar_fonte_lema(cfg.preprocess.lematizacao_fonte) or FONTE_LEMA_PADRAO,
        "token": token_fonte or None,
        "stopword": not token_real,
        # A remoção veio de um DESCARTE seu, e não da lista. O teste é a
        # normalização sozinha: só uma correção produz token vazio ali (a
        # fonte nunca mapeia para vazio), e a remoção por stopword acontece
        # no passo seguinte. Comparar os dois processadores não serviria —
        # marcar "direita" como não reduzida também muda o resultado dela,
        # sem que ninguém a tenha descartado.
        "descartada": processador.normalizar_token(chave) == "",
        "sobrescrito": chave in overlay,
    }


# Aplica um diff a uma seção de idioma.
#
# ``upsert`` cria ou altera; ``remove`` apaga. Mandar só o que mudou é o que
# torna a edição viável num dicionário grande, e evita que duas abas abertas
# no mesmo projeto sobrescrevam o trabalho uma da outra por inteiro.
@router.patch("/jobs/{job_id}/lemma-dict/{lingua}")
def patch_lemma_dict(
    job_id: str,
    lingua: str,
    body: LemmaDictPatch,
    store: InMemoryJobStore = Depends(get_store),
) -> dict[str, object]:
    session = _require_session(job_id, store)
    codigo = _normalizar_lingua(lingua)
    por_lingua = ler_dicionario_usuario(
        str(session.lemma_dict_path) if session.lemma_dict_path else None
    )

    secao = dict(por_lingua.get(codigo, {}))
    try:
        secao.update(_normalizar_pares(body.upsert.items()))
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=error_detail(exc)
        ) from exc
    for forma in body.remove:
        secao.pop(str(forma).strip().lower(), None)
    por_lingua[codigo] = secao

    store.workspace.save_lemma_dict(session.folder, por_lingua)
    _invalidar_preprocess(session, store)
    log.info("job %s: dicionário de lemas de %s com %d pares", job_id, codigo, len(secao))
    project_log.registrar_no_projeto(
        session,
        "lemmas.edited",
        etapa="preprocess",
        lang=codigo,
        upserted=len(body.upsert),
        removed=len(body.remove),
    )
    return _estado(session.lemma_dict_path)


# Envia (ou substitui) as entradas a partir de um arquivo.
#
# O upload substitui as seções de idioma que o arquivo traz, e não o arquivo
# todo: quem manda uma planilha de português não quer perder o que já escreveu
# em francês. Um arquivo plano vale para o idioma da aba; um com seções
# nomeadas — o formato em que a normalização é exportada — escreve cada uma no
# seu idioma.
@router.post("/jobs/{job_id}/lemma-dict")
def upload_lemma_dict(
    job_id: str,
    file: UploadFile = FastApiFile(...),
    lang: str = Form(default="*"),
    store: InMemoryJobStore = Depends(get_store),
) -> dict[str, object]:
    session = _require_session(job_id, store)
    codigo = _normalizar_lingua(lang)

    bruto = file.file.read(_MAX_BYTES + 1)
    if len(bruto) > _MAX_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=coded_message("lemmaDictTooLarge", mb=_MAX_BYTES // (1024 * 1024)),
        )
    try:
        secoes = _parse_dicionario(file.filename or "dict.csv", bruto)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=error_detail(exc)
        ) from exc

    por_lingua = ler_dicionario_usuario(
        str(session.lemma_dict_path) if session.lemma_dict_path else None
    )
    # ``None`` é o arquivo de um idioma só: vai para a aba aberta. Um arquivo
    # com seções nomeadas manda no destino de cada uma, e o ``lang`` do
    # formulário é ignorado — quem exportou um dicionário pt+fr não quer as
    # duas seções empilhadas na aba do português.
    escritas = {(codigo if lingua is None else lingua): mapa for lingua, mapa in secoes.items()}
    por_lingua.update(escritas)
    caminho = store.workspace.save_lemma_dict(session.folder, por_lingua)
    _invalidar_preprocess(session, store)
    total = sum(len(mapa) for mapa in escritas.values())
    log.info("job %s: %d pares em %s (idiomas %s)", job_id, total, caminho, sorted(escritas))
    project_log.registrar_no_projeto(
        session,
        "lemmas.uploaded",
        etapa="preprocess",
        file=file.filename,
        pairs=total,
        langs=sorted(escritas),
    )
    return {
        **_estado(session.lemma_dict_path),
        "filename": file.filename,
        "lingua": codigo,
        "linguas": sorted(escritas),
    }


# Remove as entradas de um idioma.
@router.delete("/jobs/{job_id}/lemma-dict/{lingua}")
def delete_lemma_dict_lingua(
    job_id: str, lingua: str, store: InMemoryJobStore = Depends(get_store)
) -> dict[str, object]:
    session = _require_session(job_id, store)
    codigo = _normalizar_lingua(lingua)
    por_lingua = ler_dicionario_usuario(
        str(session.lemma_dict_path) if session.lemma_dict_path else None
    )
    por_lingua.pop(codigo, None)
    store.workspace.save_lemma_dict(session.folder, por_lingua)
    _invalidar_preprocess(session, store)
    project_log.registrar_no_projeto(session, "lemmas.cleared", etapa="preprocess", lang=codigo)
    return _estado(session.lemma_dict_path)


# Remove o dicionário inteiro do projeto.
@router.delete("/jobs/{job_id}/lemma-dict")
def delete_lemma_dict(
    job_id: str, store: InMemoryJobStore = Depends(get_store)
) -> dict[str, object]:
    session = _require_session(job_id, store)
    store.workspace.delete_lemma_dict(session.folder)
    _invalidar_preprocess(session, store)
    project_log.registrar_no_projeto(session, "lemmas.deleted", etapa="preprocess")
    return {"present": False, "entries": 0, "byLanguage": {}}
