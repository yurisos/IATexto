from __future__ import annotations
import json
from collections import Counter
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field, replace
from pathlib import Path
from iatexto.api.internal.results import (
    _get_corpus_reader,
    _metadados_docs,
    _require_iatexto,
    _search_lower,
    _separar_variavel_categoria,
    _topic_text_context_base,
    bytes_por_unidade,
)
from iatexto.api.internal.store import JobSession
from iatexto.api.internal.texts import SpanContext, build_spans, resolve_ids, slice_window
from iatexto.api.schemas import (
    CorpusBlock,
    CorpusComposition,
    CorpusFacetsResult,
    CorpusFacetValue,
    CorpusFacetVariable,
    CorpusText,
    CorpusTextsResult,
    HighlightedMetadataItem,
)
from iatexto.documentos import COLUNA_INDICE, COLUNA_SEGMENTO
from iatexto.i18n import coded

# corpus_texts.py — a aba "Corpus": o corpus inteiro, na ordem natural.
#
# É o "corpus em cores" do IRaMuTeQ traduzido para o que este app já tem.
# A diferença em relação a todos os outros leitores da Etapa 08 (Resultados) é a unidade
# paginada: aqui a página é de TEXTOS (a linha original do corpus), e cada
# texto se abre nos seus documentos, cada um formatado pelo tópico em que
# caiu. Nos demais leitores a página é de documentos soltos, recortados por
# um alvo.
#
# Duas consequências que organizam o módulo inteiro:
#
#   (1) O universo da paginação não é o dos documentos. Um corpus não
#       segmentado com textos descartados tem mais textos que documentos,
#       então a resolução de ids usa ``resolve_ids`` — sem o recorte pelo
#       tamanho do corpus de documentos.
#
#   (2) A marcação inline não pode sair de um contexto só. Negrito/itálico/
#       sublinhado significam "vocabulário característico DESTE tópico", e
#       um texto atravessa vários. Cada bloco é montado com o contexto do
#       seu próprio tópico, aproveitando o cache por tópico que a aba de
#       textos representativos já enche.
#
# O filtro da aba (tópicos presentes, número de documentos, diversidade e
# variáveis de contexto) decide no nível do TEXTO, como a busca, e entra na
# mesma resolução de ids — um predicado só, um cache só. As facetas que o
# modal precisa para se desenhar saem do mesmo mapa de textos.
#
# Os segmentos que a retenção da Etapa 03 excluiu continuam na tela, sem
# cor — é o preto do IRaMuTeQ. Eles não existem no leitor de corpus (que só
# conhece documentos), então moram num artefato próprio, escrito uma vez a
# partir de ``df_segmentado`` e lido do disco depois. Carregar
# ``df_segmentado`` inteiro a cada sessão devolveria a RAM que a Etapa 08
# já pagou para perder.

_DESCARTADOS_JSONL = "segmentos_descartados.jsonl"
# Teto de valores por variável no modal de filtro. Uma descritiva pode ter
# quase um valor distinto por documento; a lista inteira não seria nem
# filtro nem tela. Os mais frequentes são os que restam.
_MAX_VALORES_POR_VARIAVEL = 50
# Faixas de tamanho médio de texto → textos por página. Um texto de 5 mil
# ocorrências ocupa várias telas sozinho; dez deles numa página fazem a
# paginação não significar nada. O usuário troca no seletor do rodapé.
_FAIXAS_POR_PAGINA = ((1000, 10), (5000, 5))
_MENOR_PAGINA = 1


# Caminhos do artefato de segmentos descartados e do seu hash.
def _paths_descartados(session: JobSession) -> tuple[Path | None, Path | None]:
    folder = session.output_folder
    if not folder:
        return None, None
    p = Path(folder) / _DESCARTADOS_JSONL
    return p, p.with_suffix(".hash")


# Impressão digital do corpus corrente, lida do arquivo que o leitor de
# corpus já mantém. Vem de lá, e não de um cálculo novo, porque é a mesma
# pergunta: mudou a retenção, mudou o conjunto de descartados.
def _impressao_do_corpus_em_disco(session: JobSession) -> str | None:
    folder = session.output_folder
    if not folder:
        return None
    path = Path(folder) / "corpus_bruto.hash"
    try:
        return path.read_text(encoding="utf-8").strip() or None
    except OSError:
        return None


# Lê o artefato quando ele descreve o corpus corrente. ``None`` manda
# reconstruir.
def _ler_descartados(session: JobSession, impressao: str | None) -> dict[int, tuple[int, str]]:
    path, path_hash = _paths_descartados(session)
    if path is None or impressao is None:
        return {}
    try:
        if path_hash.read_text(encoding="utf-8").strip() != impressao:
            return {}
        with open(path, encoding="utf-8") as f:
            return {int(s): (int(i), t) for s, i, t in map(json.loads, f)}
    except (OSError, ValueError):
        return {}


# Grava o artefato. O hash vai por último: um arquivo interrompido no meio
# fica sem ele e é reescrito na próxima leitura.
def _persistir_descartados(
    session: JobSession, mapa: dict[int, tuple[int, str]], impressao: str | None
) -> None:
    path, path_hash = _paths_descartados(session)
    if path is None or impressao is None:
        return
    try:
        path_hash.unlink(missing_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            for segmento, (indice, texto) in sorted(mapa.items()):
                f.write(json.dumps([segmento, indice, texto], ensure_ascii=False) + "\n")
        path_hash.write_text(impressao, encoding="utf-8")
    except OSError:
        pass


# Monta o mapa a partir de ``df_segmentado``: os segmentos cujo índice não
# está entre os documentos retidos. Mesma conta de ``_com_segmentos_
# excluidos`` nas exportações.
#
# Guarda o índice do texto junto com o texto do segmento, e não só o texto.
# É o que dispensa ``df_segmentado`` nas sessões seguintes: sem ele não
# haveria como saber a que texto um segmento descartado pertence.
def _construir_descartados(session: JobSession, df_docs) -> dict[int, tuple[int, str]]:
    segmentos = session.df_segmentado
    if segmentos is None or COLUNA_SEGMENTO not in getattr(df_docs, "columns", ()):
        return {}
    segmentos = segmentos.reset_index(drop=True)
    fora = segmentos.index.difference(df_docs[COLUNA_SEGMENTO])
    if not len(fora):
        return {}
    bloco = segmentos.loc[fora]
    indices = bloco[COLUNA_INDICE] if COLUNA_INDICE in bloco.columns else bloco.index
    return {
        int(s): (int(i), str(t)) for s, i, t in zip(fora, indices, bloco["Texto"], strict=False)
    }


# O mapa de descartados, memoizado no modelo. Não entra na invalidação por
# refino: depende da retenção da Etapa 03, que o refino não reexecuta —
# mesma razão pela qual ``_corpus_reader`` também sobrevive.
def _get_descartados(session: JobSession, modelo, df_docs) -> dict[int, tuple[int, str]]:
    cached = getattr(modelo, "_segmentos_descartados_cache", None)
    if cached is not None:
        return cached
    impressao = _impressao_do_corpus_em_disco(session)
    mapa = _ler_descartados(session, impressao)
    if not mapa:
        mapa = _construir_descartados(session, df_docs)
        _persistir_descartados(session, mapa, impressao)
    modelo._segmentos_descartados_cache = mapa
    return mapa


# Blocos de cada texto, em ordem de segmento: ``(segmento, doc_id, tópico)``
# para o que virou documento, ``(segmento, None, None)`` para o que a
# retenção excluiu.
#
# É a estrutura de que todo o resto sai — composição, contagem de
# documentos, conjunto de tópicos do texto e a própria montagem da página.
# Memoizada no modelo e invalidada com ele: o tópico de cada documento
# muda a cada refino.
def _get_mapa_de_textos(session: JobSession, modelo) -> list[list[tuple]]:
    cached = getattr(modelo, "_mapa_corpus_textos", None)
    if cached is not None:
        return cached
    df_docs = modelo.df_documentos
    descartados = _get_descartados(session, modelo, df_docs)
    por_texto: list[list[tuple]] = [[] for _ in range(_n_textos(session, df_docs, descartados))]
    _acrescentar_documentos(por_texto, df_docs, modelo.topicos_lista)
    _acrescentar_descartados(por_texto, descartados)
    for blocos in por_texto:
        blocos.sort(key=lambda b: b[0])
    modelo._mapa_corpus_textos = por_texto
    return por_texto


# Quantos textos o corpus tem. ``session.n_textos`` é a resposta certa,
# mas ela só existe depois que o Context foi restaurado do disco — lê-la
# cedo devolve ``None`` em projeto reaberto. O maior índice presente nos
# documentos e nos descartados é o piso que torna a conta independente
# dessa ordem de acesso.
def _n_textos(session: JobSession, df_docs, descartados: dict) -> int:
    piso = 0
    if COLUNA_INDICE in getattr(df_docs, "columns", ()) and len(df_docs):
        piso = int(df_docs[COLUNA_INDICE].max()) + 1
    if descartados:
        piso = max(piso, max(i for i, _ in descartados.values()) + 1)
    return max(int(session.n_textos or 0), piso)


# Um bloco por documento retido, na vaga do texto a que ele pertence.
def _acrescentar_documentos(por_texto: list[list[tuple]], df_docs, topicos) -> None:
    if df_docs is None or COLUNA_INDICE not in getattr(df_docs, "columns", ()):
        return
    segmentos = (
        df_docs[COLUNA_SEGMENTO] if COLUNA_SEGMENTO in df_docs.columns else range(len(df_docs))
    )
    for doc_id, (indice, segmento) in enumerate(
        zip(df_docs[COLUNA_INDICE], segmentos, strict=False)
    ):
        if 0 <= int(indice) < len(por_texto):
            topico = int(topicos[doc_id]) if doc_id < len(topicos) else None
            por_texto[int(indice)].append((int(segmento), doc_id, topico))


# Um bloco por segmento excluído, sem documento e sem tópico.
def _acrescentar_descartados(
    por_texto: list[list[tuple]], descartados: dict[int, tuple[int, str]]
) -> None:
    for segmento, (indice, _) in descartados.items():
        if 0 <= indice < len(por_texto):
            por_texto[indice].append((segmento, None, None))


# Texto bruto de um bloco, venha ele do leitor de corpus ou do artefato de
# descartados.
def _texto_do_bloco(bloco: tuple, reader, descartados: dict) -> str:
    _, doc_id, _ = bloco
    if doc_id is not None:
        return reader[doc_id]
    return descartados.get(bloco[0], (0, ""))[1]


# Contexto de marcação do tópico, com a busca corrente aplicada. ``None``
# para bloco sem tópico e para tópico sem documentos — nos dois casos o
# chamador cai no contexto neutro.
def _ctx_do_topico(session: JobSession, topico: int | None, search: str | None, cache: dict):
    if topico is None:
        return None
    if topico not in cache:
        prep, _, _ = _topic_text_context_base(session, topico)
        cache[topico] = None if prep is None else replace(prep[3], search_lower=search)
    return cache[topico]


# Composição do texto por tópico, em ordem decrescente de participação.
# Conta blocos, e não documentos: o excluído também ocupa espaço na tela e
# some da barra se não for contado.
#
# O empate desempata pelo número do tópico, e o excluído vai sempre para o
# fim. Sem isso a ordem saía da ordem de encontro dos blocos, e a mesma
# barra mudava de arranjo entre dois textos com a mesma composição.
def _composicao(blocos: Sequence[tuple]) -> list[CorpusComposition]:
    if not blocos:
        return []
    contagem = Counter(b[2] for b in blocos)
    total = len(blocos)
    ordenados = sorted(
        contagem.items(), key=lambda kv: (-kv[1], kv[0] is None, kv[0] if kv[0] is not None else 0)
    )
    return [CorpusComposition(topic_n=topico, share=n / total) for topico, n in ordenados]


# Rótulos de variáveis do texto, lidos do seu PRIMEIRO documento. São os
# mesmos que a tela mostra, e é sobre eles que o filtro por variável
# decide: filtrar por um valor que o leitor não exibe seria um filtro que
# o usuário não consegue conferir.
def _rotulos_do_texto(blocos: Sequence[tuple], metadata_por_doc: Sequence) -> Sequence[str]:
    doc_id = next((b[1] for b in blocos if b[1] is not None), None)
    if doc_id is None or doc_id >= len(metadata_por_doc):
        return ()
    return [str(v) for v in metadata_por_doc[doc_id]]


# Variáveis de contexto do texto, lidas do seu primeiro documento.
def _metadados_do_texto(blocos: Sequence[tuple], metadata_por_doc: Sequence) -> list:
    return [
        HighlightedMetadataItem(value=v, associated=False)
        for v in _rotulos_do_texto(blocos, metadata_por_doc)
    ]


# Um texto montado: cabeçalho e blocos marcados. É a parte cara do módulo,
# e por isso roda só sobre a janela que a página exibe.
def _montar_texto(
    text_n: int,
    blocos: Sequence[tuple],
    session: JobSession,
    reader,
    descartados: dict,
    neutro: SpanContext,
    cache_ctx: dict,
    metadata_por_doc: Sequence,
) -> CorpusText:
    montados = []
    for bloco in blocos:
        doc_id, topico = bloco[1], bloco[2]
        ctx = _ctx_do_topico(session, topico, neutro.search_lower, cache_ctx) or neutro
        idx = doc_id if doc_id is not None else len(reader)
        montados.append(
            CorpusBlock(
                doc_id=None if doc_id is None else str(doc_id),
                topic_n=topico,
                spans=build_spans(_texto_do_bloco(bloco, reader, descartados), ctx, idx),
            )
        )
    return CorpusText(
        text_n=text_n,
        metadata=_metadados_do_texto(blocos, metadata_por_doc),
        n_docs=sum(1 for b in blocos if b[1] is not None),
        composition=_composicao(blocos),
        blocks=montados,
    )


# Predicado da busca livre, no nível do TEXTO: casa se algum bloco dele
# contém o trecho procurado. ``None`` quando não há busca, para a resolução
# nem ler o corpus do disco.
def _matcher_de_busca(
    mapa: Sequence[Sequence[tuple]], reader, descartados: dict, search_lower: str | None
) -> Callable[[int], bool] | None:
    if not search_lower:
        return None

    def _casa(text_n: int) -> bool:
        if text_n >= len(mapa):
            return False
        return any(
            search_lower in _texto_do_bloco(b, reader, descartados).lower() for b in mapa[text_n]
        )

    return _casa


# Os quatro eixos do filtro da aba, já normalizados e hasheáveis — eles
# entram na chave do cache de consultas.
#
# A semântica de cada um saiu do que se pergunta a um corpus: tópicos é E
# (quem marca dois quer o texto em que os dois se encontram, que é o achado
# raro); variáveis é OU dentro da variável e E entre variáveis (marcar dois
# valores da mesma variável é ampliar, marcar duas variáveis é cruzar).
@dataclass(frozen=True)
class CorpusFiltro:
    topicos: frozenset[int] = field(default_factory=frozenset)
    min_docs: int | None = None
    max_docs: int | None = None
    diversidade: str | None = None
    metas: tuple[tuple[str, frozenset[str]], ...] = ()

    # Nada marcado: o leitor devolve o corpus inteiro e nem monta predicado.
    @property
    def vazio(self) -> bool:
        return not (
            self.topicos
            or self.metas
            or self.diversidade
            or self.min_docs is not None
            or self.max_docs is not None
        )

    # A identidade do filtro na chave do cache de ids.
    @property
    def chave(self) -> tuple:
        return (
            tuple(sorted(self.topicos)),
            self.min_docs,
            self.max_docs,
            self.diversidade,
            tuple((nome, tuple(sorted(vals))) for nome, vals in self.metas),
        )


# Nomes de coluna dos metadados, que são o que separa "Escolaridade_Médio"
# em variável e categoria. Vêm do modelo, a mesma fonte que gerou as
# dummies — ver ``_linhas_de_metadado`` em results.py.
def _colunas_de_metadados(modelo) -> list[str]:
    df = getattr(modelo, "metadados_df", None)
    return [str(c) for c in df.columns] if df is not None else []


# Variável e valor de um rótulo da linha de variáveis. Descritivas e
# categorias têm o mesmo formato, ``variável: valor``; a booleana é o nome
# puro da variável, e aí o valor é vazio.
def _variavel_do_rotulo(rotulo: str, colunas: Sequence[str]) -> tuple[str, str]:
    return _separar_variavel_categoria(rotulo, list(colunas))


# Agrupa rótulos escolhidos por variável: é o que transforma a lista plana
# que chega na consulta no "OU dentro, E entre" que o filtro promete.
def _agrupar_por_variavel(
    rotulos: Iterable[str], colunas: Sequence[str]
) -> tuple[tuple[str, frozenset[str]], ...]:
    grupos: dict[str, set[str]] = {}
    for rotulo in rotulos:
        nome, _ = _variavel_do_rotulo(str(rotulo), colunas)
        if nome:
            grupos.setdefault(nome, set()).add(str(rotulo))
    return tuple((nome, frozenset(vals)) for nome, vals in sorted(grupos.items()))


# O filtro a partir dos parâmetros crus da consulta.
def _montar_filtro(
    modelo,
    topics: Sequence[int] | None = None,
    min_docs: int | None = None,
    max_docs: int | None = None,
    diversity: str | None = None,
    meta: Sequence[str] | None = None,
) -> CorpusFiltro:
    return CorpusFiltro(
        topicos=frozenset(int(n) for n in (topics or ())),
        min_docs=min_docs,
        max_docs=max_docs,
        diversidade=diversity if diversity in ("single", "multi") else None,
        metas=_agrupar_por_variavel(meta or (), _colunas_de_metadados(modelo)),
    )


# Tópicos em que os documentos do texto caíram. O segmento excluído não
# tem tópico e não entra — ele não é um tópico a mais na conta.
def _topicos_do_texto(blocos: Sequence[tuple]) -> set[int]:
    return {b[2] for b in blocos if b[1] is not None and b[2] is not None}


# O texto passa no filtro por tópicos, quantidade e diversidade.
def _passa_na_estrutura(blocos: Sequence[tuple], filtro: CorpusFiltro) -> bool:
    topicos = _topicos_do_texto(blocos)
    if not filtro.topicos <= topicos:
        return False
    n_docs = sum(1 for b in blocos if b[1] is not None)
    if filtro.min_docs is not None and n_docs < filtro.min_docs:
        return False
    if filtro.max_docs is not None and n_docs > filtro.max_docs:
        return False
    if filtro.diversidade == "single" and len(topicos) != 1:
        return False
    return not (filtro.diversidade == "multi" and len(topicos) < 2)


# O texto passa no filtro por variáveis: ao menos um valor marcado de CADA
# variável marcada.
def _passa_nas_variaveis(rotulos: Sequence[str], filtro: CorpusFiltro) -> bool:
    if not filtro.metas:
        return True
    presentes = set(rotulos)
    return all(presentes & vals for _, vals in filtro.metas)


# Predicado da consulta: busca livre e filtro, no nível do TEXTO.
# ``None`` quando não há nem uma nem outro, para a resolução de ids nem
# ler o corpus do disco.
def _matcher_da_consulta(
    mapa: Sequence[Sequence[tuple]],
    reader,
    descartados: dict,
    search_lower: str | None,
    filtro: CorpusFiltro,
    metadata_por_doc: Sequence,
) -> Callable[[int], bool] | None:
    busca = _matcher_de_busca(mapa, reader, descartados, search_lower)
    if filtro.vazio:
        return busca

    def _casa(text_n: int) -> bool:
        if text_n >= len(mapa) or (busca is not None and not busca(text_n)):
            return False
        blocos = mapa[text_n]
        return _passa_na_estrutura(blocos, filtro) and _passa_nas_variaveis(
            _rotulos_do_texto(blocos, metadata_por_doc), filtro
        )

    return _casa


# Valores de cada variável de contexto, com em quantos TEXTOS cada um
# aparece — o que o modal de filtro precisa antes de abrir.
#
# Conta texto, e não documento, porque texto é a unidade da aba: um valor
# que aparece em 3 textos de 40 segmentos não pode se anunciar como 120.
def _contar_facetas(
    mapa: Sequence[Sequence[tuple]], metadata_por_doc: Sequence, colunas: Sequence[str]
) -> dict[str, Counter]:
    por_variavel: dict[str, Counter] = {}
    for blocos in mapa:
        for rotulo in _rotulos_do_texto(blocos, metadata_por_doc):
            nome, _ = _variavel_do_rotulo(rotulo, colunas)
            if nome:
                por_variavel.setdefault(nome, Counter())[rotulo] += 1
    return por_variavel


# Uma variável pronta para o modal: os valores mais frequentes primeiro,
# cortados no teto.
def _faceta_da_variavel(nome: str, contagem: Counter, colunas: Sequence[str]) -> CorpusFacetVariable:
    ordenados = sorted(contagem.items(), key=lambda kv: (-kv[1], kv[0]))
    return CorpusFacetVariable(
        name=nome,
        values=[
            CorpusFacetValue(
                value=rotulo, label=_variavel_do_rotulo(rotulo, colunas)[1], n_texts=n
            )
            for rotulo, n in ordenados[:_MAX_VALORES_POR_VARIAVEL]
        ],
        truncated=len(ordenados) > _MAX_VALORES_POR_VARIAVEL,
    )


# As facetas do filtro da aba "Corpus", memoizadas no modelo. Ficam fora da
# invalidação por refino: elas cruzam variável de contexto com texto, e
# refinar tópicos não mexe em nenhum dos dois.
def extract_corpus_facets(session: JobSession) -> CorpusFacetsResult:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    cached = getattr(modelo, "_facetas_corpus", None)
    if cached is not None:
        return cached
    mapa = _get_mapa_de_textos(session, modelo)
    metadata_por_doc = _metadados_docs(modelo, len(modelo.topicos_lista))
    colunas = _colunas_de_metadados(modelo)
    contagens = _contar_facetas(mapa, metadata_por_doc, colunas)
    facetas = CorpusFacetsResult(
        variables=[
            _faceta_da_variavel(nome, contagem, colunas)
            for nome, contagem in sorted(contagens.items())
        ],
        max_docs=max((sum(1 for b in blocos if b[1] is not None) for blocos in mapa), default=0),
    )
    modelo._facetas_corpus = facetas
    return facetas


# Textos por página que o front adota na primeira abertura, pelas faixas de
# tamanho médio. A média de ocorrências por texto inicial é a mesma que o
# relatório da Etapa 03 imprime.
def _pagina_sugerida(session: JobSession) -> int:
    media = _media_de_ocorrencias(session)
    for teto, tamanho in _FAIXAS_POR_PAGINA:
        if media <= teto:
            return tamanho
    return _MENOR_PAGINA


# Ocorrências do vocabulário por texto inicial, em média. Cai nas contagens
# por documento quando o corpus não foi segmentado — ali texto e documento
# são a mesma coisa e a matriz por texto original nem é produzida.
def _media_de_ocorrencias(session: JobSession) -> float:
    orch = getattr(session, "orchestrator", None)
    ctx = orch.context if orch is not None else None
    if ctx is None:
        return 0.0
    contagens = ctx.get("count_tokens_textos_df_original")
    if contagens is None:
        contagens = ctx.get("count_tokens_processado")
    n_textos = int(session.n_textos or 0)
    if contagens is None or n_textos <= 0:
        return 0.0
    return float(contagens.sum()) / n_textos


# Uma página da aba "Corpus": os textos da janela, na ordem natural do
# corpus, cada um aberto nos seus documentos.
def extract_corpus_texts(
    session: JobSession,
    search: str | None = None,
    offset: int = 0,
    limit: int = 10,
    topics: Sequence[int] | None = None,
    min_docs: int | None = None,
    max_docs: int | None = None,
    diversity: str | None = None,
    meta: Sequence[str] | None = None,
) -> CorpusTextsResult:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    reader = _get_corpus_reader(session, modelo)
    mapa = _get_mapa_de_textos(session, modelo)
    descartados = _get_descartados(session, modelo, modelo.df_documentos)
    busca = _search_lower(search)
    filtro = _montar_filtro(modelo, topics, min_docs, max_docs, diversity, meta)
    metadata_por_doc = _metadados_docs(modelo, len(reader))
    ids = resolve_ids(
        modelo,
        ("corpus", busca, filtro.chave),
        range(len(mapa)),
        _matcher_da_consulta(mapa, reader, descartados, busca, filtro, metadata_por_doc),
    )
    neutro = SpanContext(search_lower=busca)
    cache_ctx: dict = {}
    return CorpusTextsResult(
        items=[
            _montar_texto(
                n, mapa[n], session, reader, descartados, neutro, cache_ctx, metadata_por_doc
            )
            for n in slice_window(ids, offset, limit)
        ],
        total=len(ids),
        offset=offset,
        suggested_page_size=_pagina_sugerida(session),
        bytes_per_text=bytes_por_unidade(session, modelo, len(mapa)),
    )
