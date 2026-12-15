from __future__ import annotations
import re
from collections import Counter
from collections.abc import Mapping
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any
from iatexto._logging import get_logger
from iatexto.config import IATextoConfig
from iatexto.orchestrator import Stage
from iatexto.steps.load.normalize import COLUNA_TEXTO
from iatexto.steps.preprocess.clean_regex import preprocessar_corpus_bruto
from iatexto.steps.preprocess.report import print_relatorio
from iatexto.steps.preprocess.segment import segmentar_janelas
from iatexto.steps.preprocess.tokenize import processar_texto as _do_processar_texto

if TYPE_CHECKING:
    import pandas as pd

# Orquestradores do pacote ``preprocess``: SegmentStage + PreprocessStage.
#
# São dois para que a segmentação rode na própria tela, sem o custo de
# lematização + stemming:
#
# - :class:`SegmentStage`   — substep 2a (segmentação) + resolução de
#                              línguas + validação ISO 639-1.
# - :class:`PreprocessStage` — substeps 2b/2c/2d/2e (clean regex,
#                              stopwords, tokenize, relatório).
#
# Cada stage tem sua função pura (``segment_corpus``, ``preprocess_corpus``)
# que recebe um ``*Input`` tipado e devolve um ``*Output`` tipado. O
# DAG do orchestrator instancia os dois e roda em sequência.
#
# ``preprocess`` não importa nada dos outros steps — o orchestrator é a única
# peça que sabe a topologia entre steps.


log = get_logger(__name__)


# ====================================================================== #
# SegmentStage — substep 2a + resolução de línguas                       #
# ====================================================================== #


@dataclass(frozen=True)
class SegmentInput:
    textos: pd.Series
    raw_df: pd.DataFrame
    output_folder: str
    config: IATextoConfig


@dataclass(frozen=True)
class SegmentOutput:
    df_segmentado: pd.DataFrame
    foi_segmentado: bool
    metadados_ids: Any  # pd.Series[int] na prática
    bruto: Any  # pd.Series[str]
    # Língua por linha do raw_df (quando coluna_lingua está setada),
    # ou None em corpus monolíngue. Validado contra ISO 639-1 — valores
    # fora do padrão viram 'xx' (multilíngue do spaCy).
    lista_linguas_textos_df: Any
    # Línguas únicas presentes (ordem preservada). Em monolíngue, vem
    # da string ``linguas`` do config; em multilíngue vem dos valores
    # distintos da coluna.
    linguas_utilizadas: list[str]
    # Língua de cada SEGMENTO (alinhada a ``df_segmentado``), já resolvido
    # o join ``lista_linguas_textos_df[metadados_ids[i]]``. Existe para que
    # a marcação inline saiba o idioma do documento que está marcando sem
    # refazer esse join — é o que permite escolher o mapper certo por
    # documento. Vazia em corpus monolíngue.
    lingua_por_segmento: list[str]
    # Dict-flag de config que substeps consultam. Replicado nos dois
    # stages: cada stage que tem a key escreve
    # seu próprio snapshot em disco. PreprocessStage abaixo emite a
    # versão pós-tokenize que pode ter sofrido auto-heal.
    kwargs_processar_texto: dict
    # Unidades intermediárias: quantos parágrafos sobraram do split,
    # antes da janela deslizante. 0 quando não houve segmentação por
    # parágrafo. A Etapa 02 mostra este número ao lado do controle de
    # parágrafos e ``len(df_segmentado)`` ao lado do de janela.
    n_paragrafos: int
    # Contagem do ajuste de sentenças da janela (``ContagemSentencas`` como
    # dict): sentenças, curtas, longas, excluídas e ocorrências. Vazia sem
    # janela deslizante.
    contagem_sentencas: dict
    # Distribuições em ocorrências (``{"n": quantos}``) para o histograma
    # da Etapa 02: ``documentos`` sempre; ``sentencas`` (antes do ajuste) e
    # ``maior_sentenca_por_texto`` só com a janela.
    distribuicao_segmentacao: dict
    # Quanto a limpeza da Etapa 02 tirou do corpus, por tipo (``links``,
    # ``hashtags``, ``references``, ``emails``, ``emojis``), sobre os textos
    # originais (S1). Só os tipos ligados aparecem.
    contagem_limpeza: dict
    # Trechos que a segmentação excluiu (``segment.COLUNAS_TRECHOS``):
    # índice do texto, trecho, ocorrências e motivo.
    trechos_excluidos: pd.DataFrame


# Mesma _State mutável usada antes; agora só os atributos relevantes
# pro segmento estão populados ao final. Mantemos a mesma classe
# (sem renomear) pra preservar a API que os substeps esperam.
class _SegmentState:
    def __init__(
        self,
        *,
        config: IATextoConfig,
        raw_df,
        textos_df,
        output_folder: str,
    ) -> None:
        self.config = config
        self.df = raw_df
        self.textos_df = textos_df
        self.output_folder = output_folder
        self.kwargs_processar_texto = config.preprocess.model_dump_preprocess_only()
        self.iatexto = self  # self-shim pra substeps que leem ``self.iatexto.X``
        # Outputs do segment
        self.df_segmentado = None
        self.foi_segmentado = None
        self.metadados_ids = None
        self.bruto = None
        self.linguas_utilizadas = None
        self.lista_linguas_textos_df = None
        self.n_paragrafos = 0
        self.contagem_sentencas = {}
        self.distribuicao_segmentacao = {}
        self.contagem_limpeza = {}
        self.trechos_excluidos = None


# Resolve os idiomas antes da segmentação (substep 2a precisa de
# ``lista_linguas_textos_df`` em corpus multilíngue, onde cada linha usa o
# sentencizer da sua língua). Com ``coluna_lingua`` válida, valida cada
# valor contra ISO 639-1 (não-conformes viram 'xx') e deriva as línguas
# únicas; senão, deriva da string ``linguas`` do config.
def _resolver_linguas(state) -> None:
    coluna_lingua = state.kwargs_processar_texto["coluna_lingua"]
    if coluna_lingua is not None and coluna_lingua in state.df.columns:
        valores_validados = [codigo_da_lingua(valor) for valor in state.df[coluna_lingua]]
        _avisar_linguas_invalidas(state.df[coluna_lingua], valores_validados)
        state.lista_linguas_textos_df = valores_validados
        seen = set()
        state.linguas_utilizadas = [
            lg for lg in valores_validados if not (lg in seen or seen.add(lg))
        ]
    else:
        if coluna_lingua is not None:
            log.warning("Coluna '%s' não encontrada no DataFrame.", coluna_lingua)
        state.lista_linguas_textos_df = None
        state.linguas_utilizadas = [
            lingua.strip().lower()
            for lingua in re.split(r"[,\s;|.]+", state.kwargs_processar_texto["linguas"])
            if lingua.strip()
        ]
    if not state.linguas_utilizadas:
        log.warning(
            "Nenhum idioma foi definido: as stopwords do idioma não são "
            "carregadas e a lematização/stemização fica inativa. O corpus "
            "segue só com as transformações independentes de idioma."
        )
    if len(state.linguas_utilizadas) > 1 and not state.lista_linguas_textos_df:
        log.warning(
            "Mais de uma língua foi informada, mas é preciso especificar "
            "a língua de cada texto em coluna_lingua."
        )


# Código ISO 639-1 de um valor da coluna de idioma, ou ``xx``. Aceita a
# etiqueta de idioma com região ou escrita (``pt-BR``, ``en_US``,
# ``zh-Hans``): a primeira parte dela é, por definição, o código do idioma.
# Só esse formato: tirar as duas primeiras letras de qualquer valor erraria
# ("português" daria ``po``, "inglês" daria ``in``).
def codigo_da_lingua(valor) -> str:
    casou = _ETIQUETA_DE_LINGUA.fullmatch(str(valor).strip().lower())
    return casou.group(1) if casou else "xx"


_ETIQUETA_DE_LINGUA = re.compile(r"([a-z]{2})(?:[-_][a-z0-9]+)*")


# Um aviso só para os valores fora do padrão, com quantas linhas cada um
# ocupa. Antes saía um aviso por linha.
def _avisar_linguas_invalidas(valores, codigos) -> None:
    invalidos = Counter(
        str(valor).strip()
        for valor, codigo in zip(valores, codigos, strict=True)
        if codigo == "xx" and str(valor).strip().lower() != "xx"
    )
    if invalidos:
        log.warning(
            "Valores de idioma fora do padrão ISO 639-1 (duas letras), tratados como 'xx': %s.",
            ", ".join(f"{valor!r} ({n})" for valor, n in invalidos.most_common(20)),
        )


# Língua de cada segmento, resolvendo o join texto→segmento uma vez só.
def _lingua_por_segmento(state) -> list[str]:
    if not state.lista_linguas_textos_df or state.metadados_ids is None:
        return []
    return [state.lista_linguas_textos_df[idx] for idx in state.metadados_ids]


def segment_corpus(input: SegmentInput) -> SegmentOutput:
    state = _SegmentState(
        config=input.config,
        raw_df=input.raw_df,
        textos_df=input.textos,
        output_folder=input.output_folder,
    )
    _resolver_linguas(state)
    segmentar_janelas(state)

    return SegmentOutput(
        df_segmentado=state.df_segmentado,
        foi_segmentado=state.foi_segmentado,
        metadados_ids=state.metadados_ids,
        bruto=state.bruto,
        lista_linguas_textos_df=state.lista_linguas_textos_df,
        linguas_utilizadas=state.linguas_utilizadas,
        kwargs_processar_texto=state.kwargs_processar_texto,
        lingua_por_segmento=_lingua_por_segmento(state),
        n_paragrafos=int(state.n_paragrafos or 0),
        contagem_sentencas=dict(state.contagem_sentencas or {}),
        distribuicao_segmentacao=dict(state.distribuicao_segmentacao or {}),
        contagem_limpeza=dict(state.contagem_limpeza or {}),
        trechos_excluidos=state.trechos_excluidos,
    )


class SegmentStage(Stage):
    inputs = {"textos", "raw_df", "output_folder", "config"}
    outputs = {
        "df_segmentado",
        "foi_segmentado",
        "metadados_ids",
        "bruto",
        "lista_linguas_textos_df",
        "linguas_utilizadas",
        "kwargs_processar_texto",
        "lingua_por_segmento",
        "n_paragrafos",
        "contagem_sentencas",
        "distribuicao_segmentacao",
        "contagem_limpeza",
        "trechos_excluidos",
    }
    # O registro de trechos excluídos só é lido sob demanda (CSV, pacote).
    transient_outputs = frozenset({"trechos_excluidos"})
    # ``bruto`` É a coluna ``Texto`` de ``df_segmentado`` — o substep 2a
    # atribui uma à outra. Persistir as duas gravava o corpus segmentado
    # em dobro. ``metadados_ids`` fica de fora desta lista de propósito:
    # no modo com janelas ele é uma lista posicional, e reconstruí-lo
    # como coluna do DataFrame trocaria acesso posicional por acesso por
    # rótulo em ``tokenize``.
    derived_outputs = frozenset({"bruto"})

    def derived_loaders(self, get):
        return {"bruto": lambda: get("df_segmentado")[COLUNA_TEXTO]}

    def run(self, ctx) -> Mapping[str, Any]:
        result = segment_corpus(
            SegmentInput(
                textos=ctx["textos"],
                raw_df=ctx["raw_df"],
                output_folder=ctx["output_folder"],
                config=ctx["config"],
            )
        )
        return {
            "df_segmentado": result.df_segmentado,
            "foi_segmentado": result.foi_segmentado,
            "metadados_ids": result.metadados_ids,
            "bruto": result.bruto,
            "lista_linguas_textos_df": result.lista_linguas_textos_df,
            "linguas_utilizadas": result.linguas_utilizadas,
            "kwargs_processar_texto": result.kwargs_processar_texto,
            "lingua_por_segmento": result.lingua_por_segmento,
            "n_paragrafos": result.n_paragrafos,
            "contagem_sentencas": result.contagem_sentencas,
            "distribuicao_segmentacao": result.distribuicao_segmentacao,
            "contagem_limpeza": result.contagem_limpeza,
            "trechos_excluidos": result.trechos_excluidos,
        }


# ====================================================================== #
# PreprocessStage — substeps 2b/2c/2d/2e (sem segmentação)               #
# ====================================================================== #


@dataclass(frozen=True)
class PreprocessInput:
    textos: pd.Series
    raw_df: pd.DataFrame  # ainda lido por step2d em alguns paths
    output_folder: str
    config: IATextoConfig
    # Vindo do SegmentStage:
    df_segmentado: pd.DataFrame
    foi_segmentado: bool
    metadados_ids: Any
    bruto: Any
    lista_linguas_textos_df: Any
    linguas_utilizadas: list[str]
    kwargs_processar_texto: dict


@dataclass(frozen=True)
class PreprocessOutput:
    processado: pd.Series
    tokens_mapper: dict[str, str]
    dict_formas_associadas: dict[str, dict[str, int]]
    # Idiomas de origem de cada token — vazio em corpus monolíngue.
    # A Etapa 04 usa para distinguir as duas linhas que a mesma forma
    # de superfície gera quando dois idiomas a processam diferente.
    linguas_por_token: dict[str, list[str]]
    # Formas que ocorrem em mais de um idioma e recebem TOKENS EFETIVOS
    # diferentes neles (lema + stem, não só lema). Por default não são
    # reduzidas em idioma algum; as escolhas do usuário na Etapa 03
    # sobrescrevem forma a forma. ``{forma: {lingua: token}}``; vazio em
    # corpus monolíngue.
    formas_divergentes: dict[str, dict[str, str]]
    # Um mapper forma→token por idioma. O ``tokens_mapper`` global é uma
    # projeção com perda deles (funde por "vazio vence"); a marcação usa
    # estes, roteando pelo idioma do documento. Vazio em monolíngue.
    tokens_mapper_por_lingua: dict[str, dict[str, str]]
    # A UNIÃO das listas de todos os idiomas da execução, não o conjunto
    # aplicado a um texto: em corpus multilíngue a remoção é por idioma
    # (``corpus.stopwords_por_lingua``), então este número superestima — pt
    # (599) + fr (691) dá ~1.090 aqui, enquanto um texto português viu 599.
    # Em corpus de um idioma só os dois coincidem. Quem precisar do número
    # comparável a um texto deve usar ``stopwords_reconhecidas``, que é
    # contado por idioma.
    stopwords_efetivas: Any
    stopwords_reconhecidas: Any
    corpus_relatorio: str
    textos_df_original_processado: Any
    # ``kwargs_processar_texto`` é replicado: preprocess pode
    # ter atualizado o dict (smooth_idf auto-heal etc.); pickamos o
    # snapshot final.
    kwargs_processar_texto: dict


class _PreprocessState:
    def __init__(self, *, segment_input: PreprocessInput) -> None:
        self.config = segment_input.config
        self.df = segment_input.raw_df
        self.textos_df = segment_input.textos
        self.output_folder = segment_input.output_folder
        # Deriva do config atual, nunca herda do contexto.
        # O valor de ``kwargs_processar_texto`` no contexto pode estar stale
        # (config anterior) quando preprocess é re-executado sem reinvalidar
        # o segment — derivar aqui garante que o pré-processador usa as
        # configurações vigentes (lematização, stemização, etc.).
        self.kwargs_processar_texto = segment_input.config.preprocess.model_dump_preprocess_only()
        self.iatexto = self
        # Vindo do segment — pré-populado (substeps esperam encontrar):
        self.df_segmentado = segment_input.df_segmentado
        self.foi_segmentado = segment_input.foi_segmentado
        self.metadados_ids = segment_input.metadados_ids
        self.bruto = segment_input.bruto
        self.lista_linguas_textos_df = segment_input.lista_linguas_textos_df
        self.linguas_utilizadas = segment_input.linguas_utilizadas
        # Outputs do preprocess (escritos pelos substeps abaixo).
        self.processado = None
        self.textos_df_original_processado = None
        self.pre_processador_texto = None
        self.stopwords = None
        self.stopwords_por_lingua = {}
        self.stopwords_adicionadas = None
        self.stopwords_removidas = None
        self.stopwords_personalizadas = None
        self.stopwords_reconhecidas = None
        self.tokens_mapper = {}
        self.tokens_mapper_por_lingua = {}
        self.dict_formas_associadas = {}
        self.linguas_por_token = {}
        self.formas_divergentes = {}
        self.relatorio = None


def preprocess_corpus(input: PreprocessInput) -> PreprocessOutput:
    state = _PreprocessState(segment_input=input)

    # Injeta customizações de stopwords do usuário ANTES do pipeline.
    pre_cfg = input.config.preprocess
    if pre_cfg.stopwords_adicionadas:
        state.stopwords_adicionadas = ", ".join(pre_cfg.stopwords_adicionadas)
    if pre_cfg.stopwords_removidas:
        state.stopwords_removidas = ", ".join(pre_cfg.stopwords_removidas)

    # Substeps em sequência. Cada um muta ``state`` in-place.
    preprocessar_corpus_bruto(state)
    _do_processar_texto(state)
    print_relatorio(state)

    return PreprocessOutput(
        processado=state.processado,
        tokens_mapper=state.tokens_mapper,
        dict_formas_associadas=state.dict_formas_associadas,
        linguas_por_token=state.linguas_por_token,
        formas_divergentes=state.formas_divergentes,
        tokens_mapper_por_lingua=state.tokens_mapper_por_lingua,
        stopwords_efetivas=state.stopwords,
        stopwords_reconhecidas=state.stopwords_reconhecidas or [],
        corpus_relatorio=state.relatorio,
        textos_df_original_processado=state.textos_df_original_processado,
        kwargs_processar_texto=state.kwargs_processar_texto,
    )


class PreprocessStage(Stage):
    inputs = {
        "textos",
        "raw_df",
        "output_folder",
        "config",
        # Vindo do SegmentStage:
        "df_segmentado",
        "foi_segmentado",
        "metadados_ids",
        "bruto",
        "lista_linguas_textos_df",
        "linguas_utilizadas",
        "kwargs_processar_texto",
    }
    # ``formas_divergentes`` e ``stopwords_efetivas`` ficam só no
    # ``PreprocessOutput``: descrevem a execução (os testes as conferem),
    # mas nenhuma etapa nem tela as relê, e publicá-las gravava dois
    # artefatos sem leitor.
    outputs = {
        "processado",
        "tokens_mapper",
        "dict_formas_associadas",
        "linguas_por_token",
        "tokens_mapper_por_lingua",
        "stopwords_reconhecidas",
        "corpus_relatorio",
        "textos_df_original_processado",
        # Replicado do SegmentStage — versão pós-tokenize que pode
        # ter sofrido auto-heal de algum kwarg.
        "kwargs_processar_texto",
    }

    def run(self, ctx) -> Mapping[str, Any]:
        result = preprocess_corpus(
            PreprocessInput(
                textos=ctx["textos"],
                raw_df=ctx["raw_df"],
                output_folder=ctx["output_folder"],
                config=ctx["config"],
                df_segmentado=ctx["df_segmentado"],
                foi_segmentado=ctx["foi_segmentado"],
                metadados_ids=ctx["metadados_ids"],
                bruto=ctx["bruto"],
                lista_linguas_textos_df=ctx["lista_linguas_textos_df"],
                linguas_utilizadas=ctx["linguas_utilizadas"],
                kwargs_processar_texto=ctx["kwargs_processar_texto"],
            )
        )
        return {
            "processado": result.processado,
            "tokens_mapper": result.tokens_mapper,
            "dict_formas_associadas": result.dict_formas_associadas,
            "linguas_por_token": result.linguas_por_token,
            "tokens_mapper_por_lingua": result.tokens_mapper_por_lingua,
            "stopwords_reconhecidas": result.stopwords_reconhecidas,
            "corpus_relatorio": result.corpus_relatorio,
            "textos_df_original_processado": result.textos_df_original_processado,
            "kwargs_processar_texto": result.kwargs_processar_texto,
        }


__all__ = [
    "PreprocessInput",
    "PreprocessOutput",
    "PreprocessStage",
    "SegmentInput",
    "SegmentOutput",
    "SegmentStage",
    "preprocess_corpus",
    "segment_corpus",
]
