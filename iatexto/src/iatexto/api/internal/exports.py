from __future__ import annotations
import re
from typing import TYPE_CHECKING
from iatexto._logging import get_logger
from iatexto.api.internal.metadata_labels import (
    com_rotulos_do_wizard,
    restaurar_metadados,
    rotulos_do_wizard,
)
from iatexto.api.internal.nome_de_arquivo import nome_de_arquivo
from iatexto.documentos import COLUNA_PROCESSADO
from iatexto.i18n import tr
from iatexto.topic_display import OUTLIER_LABEL, numero_de_exibicao

if TYPE_CHECKING:
    import pandas as pd
    from iatexto.api.internal.store import JobSession

# Builders de export - logica de dados pura, sem roteamento.
#
# Extraido de ``routes.py`` para que o router de exports fique fino. Estas
# funcoes constroem DataFrames (base classificada, corpus Iramuteq) usados
# pelo pacote de resultados (``internal/package.py``/``package_zip.py``).
# Nenhuma levanta HTTPException - a traducao para HTTP fica no router.


log = get_logger(__name__)

# Teto do nome do tópico na marca ``*T_`` do corpus Iramuteq: as primeiras
# ``_PALAVRAS_NOME_IRAMUTEQ`` palavras, unidas por ``_``, até
# ``_MAX_NOME_IRAMUTEQ`` caracteres. O parser aceita mais, mas a marca vira
# coluna de variável nas análises dele e nomes longos deixam de caber em
# qualquer tabela; o rótulo automático inteiro (oito termos colados) era
# ilegível.
_PALAVRAS_NOME_IRAMUTEQ = 3
_MAX_NOME_IRAMUTEQ = 30

# Texto de um documento sem texto processado no corpus Iramuteq. Pontuação
# sozinha: o IRaMuTeQ mantém o texto como um segmento sem formas, que conta
# no total e não entra na matriz.
_TEXTO_VAZIO_IRAMUTEQ = "."

# Colunas da base classificada com os escores do documento no seu tópico
# (na ordem de ``results._SCORE_COLS``) e o posto dentro dele.
COLUNAS_DE_ESCORE = ("N-TF-IDF", "N-Simi", "χ²", "Escore")
COLUNA_POSTO = "Posto"
# Posição do documento em ``df_documentos``, só na base pedida com
# ``chaves``.
COLUNA_DOC = "_doc"


# Constrói a "base classificada": cada segmento com seu tópico, nome
# do tópico, metadados originais e as similaridades segmento × tópico.
#
# Os valores de metadados ficam ORIGINAIS na planilha: sanitizá-los é
# requisito do formato do IRaMuTeQ, aplicado só no corpus dele.
#
# Uma linha por SEGMENTO, na ordem da segmentação: os documentos com o
# tópico do modelo, e os segmentos que a Etapa 03 excluiu por falta de
# vocabulário válido com ``Tópico`` vazio e o rótulo de excluído em
# ``Nome Tópico`` — status distinto do não classificado (-1), que entrou
# no modelo e não achou tópico.
#
# Retorna (df, colunas_de_metadado) — a lista alimenta o builder do
# corpus Iramuteq. ``chaves`` mantém ``COLUNA_DOC`` (a posição do
# documento, vazia no excluído) e ``Segmento``: é por elas que o gerador
# de conjuntos de documentos acha as linhas de um recorte.
def _build_classified_dataframe(
    session: JobSession, lang: str | None = None, chaves: bool = False
) -> tuple[pd.DataFrame, list[str]]:
    import pandas as pd
    from iatexto.api.internal.results import _detect_topic_column

    modelo = session.modelo
    if modelo is None or getattr(modelo, "topicos_info", None) is None:
        raise RuntimeError("Topic data not available.")
    df_docs = getattr(getattr(modelo, "iatexto", None), "df_documentos", None)
    if df_docs is None or "Tópico" not in getattr(df_docs, "columns", []):
        raise RuntimeError("Classified documents not available — run the model stage first.")
    df = df_docs.copy().reset_index(drop=True)

    info = modelo.topicos_info
    topic_col = _detect_topic_column(info)
    dict_nomes = _nomes_correntes_por_topico(info, topic_col)
    df["Nome Tópico"] = df["Tópico"].map(
        lambda t: dict_nomes.get(int(t), "") if pd.notna(t) else ""
    )
    # Número que o app mostra, ao lado do id interno. ``Tópico`` continua
    # 0-based: é a chave para cruzar a planilha com a API. Não
    # classificados ficam em branco — não têm número de exibição.
    df["Tópico (nº)"] = df["Tópico"].map(
        lambda t: (numero_de_exibicao(int(t)) or "") if pd.notna(t) else ""
    )
    df = _com_escores_e_posto(df, session)
    df[COLUNA_DOC] = pd.array(range(len(df)), dtype="Int64")

    # Similaridades documento × tópico (paridade #5 — computadas no fit
    # e nunca expostas). Colunas alinhadas posicionalmente: a coluna i
    # da matriz corresponde ao tópico i (outliers excluídos no cálculo
    # dos centroides). Entram ANTES dos excluídos, que não têm linha na
    # matriz.
    simis = getattr(modelo, "similaridades_textos_x_topicos", None)
    colunas_simi: list[str] = []
    if simis is not None:
        df_sim = pd.DataFrame(simis).round(5)
        if len(df_sim) == len(df):
            df_sim.columns = [
                f"Simi_{numero_de_exibicao(i)}"
                + (f": {dict_nomes[i]}" if dict_nomes.get(i) else "")
                for i in range(df_sim.shape[1])
            ]
            colunas_simi = list(df_sim.columns)
            df = pd.concat([df, df_sim.reset_index(drop=True)], axis=1)
        else:
            log.warning(
                "Similarity matrix rows (%d) != documents (%d); omitting from export.",
                len(df_sim),
                len(df),
            )

    df = _com_segmentos_excluidos(
        df, session.df_segmentado, tr(lang, "exports:excludedLabel"), manter_segmento=chaves
    )

    # Vale para documentos e excluídos. As colunas de metadado ficam antes
    # das de similaridade, como sempre estiveram na planilha.
    df, meta_cols = com_metadados_originais(df, session)
    if meta_cols:
        df = df[[c for c in df.columns if c not in colunas_simi] + colunas_simi]
    if not chaves:
        df = df.drop(columns=[COLUNA_DOC])
    return df.reset_index(drop=True), meta_cols


# Os escores do documento no seu tópico e o posto dentro dele: com eles a
# planilha reproduz a ordem da aba de
# documentos característicos. O posto sai da mesma ordenação da aba
# (``_escores_do_topico``), tópico a tópico; não classificado fica sem
# escore e sem posto. As colunas de escore que o modelo pendura em
# ``df_documentos`` saem antes: senão a base as levaria ou não conforme a
# aba de textos já tivesse sido aberta. Falha aqui não bloqueia a base.
def _com_escores_e_posto(df: pd.DataFrame, session: JobSession) -> pd.DataFrame:
    from iatexto.api.internal.results import _SCORE_COLS

    df = df.drop(columns=[c for c in _SCORE_COLS if c in df.columns])
    try:
        valores, postos = _escores_e_postos(session, df["Tópico"])
    except Exception as exc:
        log.warning("Document scores unavailable for export: %s", exc)
        return df
    for coluna, nome in zip(_SCORE_COLS, COLUNAS_DE_ESCORE, strict=True):
        df[nome] = valores[coluna]
    df[COLUNA_POSTO] = postos
    return df


# Escores (uma série por coluna de ``_SCORE_COLS``, NaN fora de tópico) e
# posto de cada documento, alinhados à posição em ``df_documentos``.
def _escores_e_postos(session: JobSession, topicos: pd.Series) -> tuple[dict, pd.Series]:
    import pandas as pd
    from iatexto.api.internal.results import (
        _SCORE_COLS,
        _df_documentos_com_escores,
        _escores_do_topico,
        _require_iatexto,
    )

    ia = _require_iatexto(session)
    escores = _df_documentos_com_escores(session, ia).reset_index(drop=True)
    if len(escores) != len(topicos):
        raise RuntimeError("score rows do not match documents")
    classificado = (topicos >= 0).to_numpy()
    valores = {c: escores[c].where(classificado).round(6) for c in _SCORE_COLS}
    postos = pd.Series(pd.NA, index=topicos.index, dtype="Int64")
    for topico in sorted({int(t) for t in topicos if t >= 0}):
        indices = ia.modelo._get_indices_textos_no_topico(topico)
        if indices:
            ordem, _ = _escores_do_topico(escores, indices)
            postos.iloc[ordem] = range(1, len(ordem) + 1)
    return valores, postos


# Junta os metadados originais por ``Índice`` (índice do texto de origem;
# linhas do mesmo texto repetem os metadados). Desfaz o encurtamento de
# rótulos: na análise o rótulo curto é o que mantém a AC e o χ² legíveis,
# mas a planilha é o entregável de pesquisa e tem de sair com o valor
# íntegro. Depois troca o nome original da coluna pelo rótulo da Etapa 01,
# que é o nome que o usuário escolheu ler. Devolve (df, colunas de metadado).
def com_metadados_originais(df: pd.DataFrame, session: JobSession) -> tuple[pd.DataFrame, list[str]]:
    metadados = session.metadados
    if (
        metadados is None
        or getattr(metadados, "columns", None) is None
        or len(metadados.columns) == 0
        or "Índice" not in df.columns
    ):
        return df, []
    meta_cols = [str(c) for c in metadados.columns]
    df = df.merge(metadados, left_on="Índice", right_index=True, how="left")
    df = restaurar_metadados(df, session.metadados_rotulos, meta_cols)
    restauradas = _nomes_restaurados(meta_cols, session.metadados_rotulos)
    renomear = com_rotulos_do_wizard(restauradas, rotulos_do_wizard(getattr(session, "state", None)))
    if renomear:
        df = df.rename(columns=renomear)
    return df, [renomear.get(c, c) for c in restauradas]


# Acrescenta aos documentos os segmentos que a retenção da Etapa 03
# excluiu, cada um na sua posição da segmentação, e descarta a coluna
# ``Segmento`` que servia de chave para isso. ``Tópico`` vira inteiro
# anulável: com float, os ids sairiam como ``0.0`` na planilha.
# ``manter_segmento`` deixa a coluna, para quem precisa achar a linha.
def _com_segmentos_excluidos(
    df: pd.DataFrame, df_segmentado, rotulo: str, manter_segmento: bool = False
) -> pd.DataFrame:
    import pandas as pd

    descartar = [] if manter_segmento else ["Segmento"]
    if "Segmento" not in df.columns or df_segmentado is None:
        return df.drop(columns=descartar, errors="ignore")
    segmentos = df_segmentado.reset_index(drop=True)
    fora = segmentos.index.difference(pd.Index(df["Segmento"]))
    if len(fora):
        colunas = [c for c in ("Índice", "Texto", COLUNA_PROCESSADO) if c in segmentos.columns]
        excluidos = segmentos.loc[fora, colunas].copy()
        excluidos["Segmento"] = fora
        excluidos["Nome Tópico"] = rotulo
        excluidos["Tópico (nº)"] = ""
        df = pd.concat([df, excluidos], ignore_index=True)
        df = df.sort_values("Segmento", kind="stable")
    df["Tópico"] = df["Tópico"].astype("Int64")
    return df.drop(columns=descartar).reset_index(drop=True)


# Nome corrente de cada tópico, lido de ``topicos_info["Nome"]`` — a
# coluna que carrega o rótulo customizado quando o usuário renomeou na
# Etapa 07, e o automático quando não. Sai sem o prefixo numérico ("2 - "),
# que aqui seria redundante: o número já tem coluna própria.
#
# Falha aqui não bloqueia: exporta sem a coluna de nomes.
def _nomes_correntes_por_topico(info: pd.DataFrame, topic_col: str) -> dict[int, str]:
    from iatexto.api.internal.results import _row_name, _sem_prefixo_numerico

    nomes: dict[int, str] = {}
    try:
        for _, row in info.iterrows():
            topic_n = int(row[topic_col])
            nomes[topic_n] = _sem_prefixo_numerico(_row_name(row), topic_n)
    except Exception as exc:
        log.warning("Topic label lookup failed for export: %s", exc)
        return {}
    return nomes


# Nomes das colunas de metadado depois de ``restaurar_metadados`` —
# encurtar o nome da variável também renomeia a coluna, e o builder do
# corpus Iramuteq lê a lista pelo nome.
def _nomes_restaurados(colunas: list[str], rotulos: dict | None) -> list[str]:
    mapa = (rotulos or {}).get("colunas") or {}
    return [mapa.get(coluna, coluna) for coluna in colunas]


# Serializa a base classificada no formato de corpus do Iramuteq:
# ``**** *Var_valor ... *T_N_nome`` + o texto do segmento.
# Sanitização (``\W+`` removido de nomes e valores) é requisito do
# parser do Iramuteq.
#
# ``N`` é o número de EXIBIÇÃO do tópico (1..K), e ``nome`` é o rótulo
# corrente — o customizado quando existe. O arquivo é terminal (nada no
# IATexto o reimporta) e num formato de linha estrelada não há coluna ao
# lado onde guardar o id interno, então aqui ele não aparece. O corte em
# ``_MAX_NOME_IRAMUTEQ`` vem DEPOIS da sanitização, para o limite contar
# caracteres que de fato sobrevivem ao arquivo.
#
# ``texto_processado`` grava o texto depois da Etapa 02 (minúsculas, sem
# palavras vazias, lematizado) em vez do bruto: o IRaMuTeQ recebe o
# vocabulário que o IATexto analisou. Sem n-gramas, que nascem na Etapa 03.
# Texto processado vazio (documento que a Etapa 03 excluiu, só com palavras
# vazias) sai como ``_TEXTO_VAZIO_IRAMUTEQ``: o parser do IRaMuTeQ descarta
# texto vazio sem aviso, e o total dele ficaria menor que o do IATexto, que
# conta os excluídos no mínimo automático da CHD.
#
# Variável booleana sai como ``*Var_1`` / ``*Var_0``, presente em todo texto
# da base: uma regra só para as binárias de origem e
# as booleanas do banco, sem o ``True``/``False`` do Python no corpus.
def _build_iramuteq_corpus(
    df: pd.DataFrame,
    meta_cols: list[str],
    lang: str | None = None,
    texto_processado: bool = False,
) -> str:
    def _clean(value: object) -> str:
        return re.sub(r"\W+", "", str(value).strip())

    coluna = COLUNA_PROCESSADO if texto_processado else "Texto"
    outlier = tr(lang, "exports:outlierLabel")
    booleanas = _colunas_booleanas(df, meta_cols)
    lines: list[str] = []
    for _, row in df.iterrows():
        texto = _texto_da_linha(row, coluna).replace("*", "")
        if texto_processado and not texto.strip():
            texto = _TEXTO_VAZIO_IRAMUTEQ
        rotulo = _marca_de_topico(row, _clean, outlier)
        metas = " ".join(
            f"*{_clean(col)}_{_valor_estrelado(row.get(col, ''), col in booleanas, _clean)}"
            for col in meta_cols
        )
        header = f"**** {metas} *T_{rotulo}" if metas else f"**** *T_{rotulo}"
        lines.append(f"{header}\n{texto}\n")
    return "\n".join(lines)


# As colunas de metadado booleanas, pela mesma régua do χ²
# (``chi2.dummies_esparsas``): todos os valores entre True/False/1/0.
def _colunas_booleanas(df: pd.DataFrame, meta_cols: list[str]) -> set[str]:
    return {
        col
        for col in meta_cols
        if col in df.columns
        and len(df[col])
        and df[col].astype(str).isin(_FORMAS_BOOLEANAS).all()
    }


# Valor de uma variável na linha estrelada: booleana vira 1 ou 0, o resto
# passa pela sanitização do IRaMuTeQ.
def _valor_estrelado(valor: object, booleana: bool, limpar) -> str:
    if booleana:
        return "1" if str(valor) in _FORMAS_VERDADEIRAS else "0"
    return limpar(valor)


_FORMAS_BOOLEANAS = ("True", "False", "1", "0")
_FORMAS_VERDADEIRAS = ("True", "1")


# Texto de uma linha na coluna pedida; célula ausente ou vazia (NaN) vira
# texto vazio, nunca "nan".
def _texto_da_linha(row, coluna: str) -> str:
    import pandas as pd

    valor = row.get(coluna, "")
    return "" if valor is None or (not isinstance(valor, str) and pd.isna(valor)) else str(valor)


# Nome de arquivo de download no padrão único do app
# (``<projeto>_<vista>[_<recorte>]_<AAAAMMDD-HHMM>.<ext>``, ver
# ``nome_de_arquivo``). ``kind`` é a vista.
def _safe_export_name(project_name: str, kind: str, ext: str, recorte: str | None = None) -> str:
    return nome_de_arquivo(project_name, kind, ext, recorte=recorte)


# A marca ``*T_`` de uma linha: número de exibição + nome do tópico. Os
# não classificados não têm número, então saem pelo nome — sem ele a marca
# viraria ``*T__nome``, que o parser do Iramuteq lê como variável vazia.
# Segmento excluído (``Tópico`` vazio) sai pelo rótulo que a base
# classificada pôs em ``Nome Tópico``, e não como não classificado.
def _marca_de_topico(row, limpar, outlier: str = OUTLIER_LABEL) -> str:
    import pandas as pd

    bruto = row.get("Tópico", "")
    tem_topico = pd.notna(bruto) and bruto != ""
    numero = numero_de_exibicao(int(bruto)) if tem_topico else None
    nome = limpar(row.get("Nome Tópico", ""))
    if numero is None:
        return limpar(outlier) if tem_topico or not nome else nome
    curto = _nome_curto_iramuteq(row.get("Nome Tópico", ""))
    return f"{numero}_{curto}" if curto else str(numero)


# Nome do tópico na marca ``*T_``: as primeiras palavras do rótulo, unidas
# por ``_`` e cortadas no teto. O corte vem depois da sanitização, para o
# teto contar caracteres que de fato sobrevivem ao arquivo.
def _nome_curto_iramuteq(nome: object) -> str:
    palavras = re.findall(r"[^\W_]+", nome if isinstance(nome, str) else "")
    return "_".join(palavras[:_PALAVRAS_NOME_IRAMUTEQ])[:_MAX_NOME_IRAMUTEQ].rstrip("_")


__all__ = [
    "_build_classified_dataframe",
    "_build_iramuteq_corpus",
    "_safe_export_name",
]
