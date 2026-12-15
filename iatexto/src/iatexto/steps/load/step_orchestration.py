from __future__ import annotations
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Any
from iatexto._logging import get_logger
from iatexto.orchestrator import Stage, StageError
from iatexto.steps.load.load_dataframe import load_dataframe
from iatexto.steps.load.normalize import (
    COLUNA_TEXTO,
    coluna_da_binaria,
    normalize_dataframe,
)
from iatexto.steps.load.report import build_load_report
from iatexto.steps.load.setup_folder import setup_output_folder

if TYPE_CHECKING:
    import pandas as pd

# Stage de carregamento: a função pura ``load_corpus`` orquestra os 4
# substeps (``step1a..step1d``) em sequência, e ``LoadStage`` é o shim que
# a expõe ao DAG (contrato ``inputs``/``outputs`` + ``run(ctx)``). Fora do
# DAG, prefira ``load_corpus`` diretamente.

log = get_logger(__name__)


# Inputs do stage: o caminho do corpus (formato resolvido pelo
# dispatcher de ``utils.loaders`` — csv/xlsx/json/txt-Iramuteq/docx) e,
# opcionalmente, a coluna que o usuário marcou como corpus no wizard.
# ``coluna_texto=None`` deixa a detecção automática decidir.
@dataclass(frozen=True)
class LoadInput:
    input_path: Path
    coluna_texto: str | None = None
    # Todas as colunas marcadas como texto; com duas ou mais, os textos
    # são empilhados (uma célula, um texto).
    colunas_texto: tuple[str, ...] = ()
    # Códigos ``-*`` do IRaMuTeQ excluídos na Etapa 01.
    codigos_excluidos: tuple[str, ...] = ()
    # Nome da fonte dos blocos sem ``-*``; None usa o padrão.
    nome_sem_codigo: str | None = None
    # Pasta onde os caches derivados do pipeline serão gravados. Quando
    # None, ``load_corpus`` deriva uma pasta por execução ao lado do
    # arquivo de entrada — o comportamento de quem roda o pipeline em
    # cima de um CSV solto. O servidor passa a pasta ``cache/`` do
    # projeto, que é estável entre execuções.
    output_folder: str | None = None


# Saídas do stage. ``output_folder`` é criada em disco como efeito
# colateral antes do retorno; ``raw_df`` tem índice resetado e inclui a
# coluna ``Texto``, que também sai isolada em ``textos`` (o restante em
# ``metadados``). ``input_filename`` é o basename sem extensão.
#
# ``coluna_texto_origem`` / ``coluna_texto_motivo`` registram QUAL coluna
# virou corpus e por quê; ``n_textos_descartados`` conta as linhas sem
# texto que ficaram de fora. Os três existem para que a Etapa 01 possa
# mostrar a decisão em vez de o usuário ter que adivinhá-la. Com várias
# fontes de texto, ``colunas_texto_origem`` as lista na ordem da planilha e
# ``descartados_por_fonte`` conta as células vazias de cada uma.
#
# ``colunas_metadados`` e ``n_textos`` são projeções baratas de
# ``raw_df``, publicadas para que ``GET /api/jobs`` possa montar o resumo
# de cada projeto sem tocar nos DataFrames — num Context restaurado do
# disco, ler ``raw_df`` dispararia uma leitura de parquet por projeto
# listado.
@dataclass(frozen=True)
class LoadOutput:
    raw_df: pd.DataFrame
    textos: pd.Series
    metadados: pd.DataFrame
    output_folder: str
    input_filename: str
    coluna_texto_origem: str
    coluna_texto_motivo: str
    n_textos_descartados: int
    colunas_metadados: list[str]
    n_textos: int
    colunas_texto_origem: list[str]
    descartados_por_fonte: dict[str, int]
    codigos_texto: list[str]


# Resolve a pasta de saída, criando-a em disco. O caminho explícito do
# caller vence; sem ele, cai na pasta por execução ao lado da entrada.
def _resolver_output_folder(spec: LoadInput, nome_arquivo: str) -> str:
    if spec.output_folder is not None:
        destino = Path(spec.output_folder)
        destino.mkdir(parents=True, exist_ok=True)
        return str(destino)
    return setup_output_folder(spec.input_path.parent, nome_arquivo)


# Colunas de contexto do arquivo, sem as binárias de origem que o
# empilhamento criou: a Etapa 01 lista as fontes pelas próprias linhas de
# papel texto, e uma binária com o nome da fonte viraria uma segunda linha.
def _colunas_de_contexto(norm) -> list[str]:
    fontes = norm.colunas_origem
    binarias = {coluna_da_binaria(f) for f in fontes} if len(fontes) >= 2 else set()
    return [str(c) for c in norm.metadados.columns if str(c) not in binarias]


# Orquestra os substeps (cria pasta → lê → normaliza → relatório) e devolve
# as saídas tipadas. O relatório de diagnóstico vai para o log em nível
# INFO.
def load_corpus(spec: LoadInput) -> LoadOutput:
    if not spec.input_path.exists():
        raise StageError(f"Input file not found: {spec.input_path}")
    nome_arquivo = spec.input_path.stem
    output_folder = _resolver_output_folder(spec, nome_arquivo)
    raw_df = load_dataframe(spec.input_path)
    norm = normalize_dataframe(
        raw_df,
        spec.coluna_texto,
        list(spec.colunas_texto),
        list(spec.codigos_excluidos),
        spec.nome_sem_codigo,
    )
    relatorio = build_load_report(
        nome_arquivo=nome_arquivo,
        output_folder=output_folder,
        df=norm.df,
        textos=norm.textos,
        coluna_origem=norm.coluna_origem,
        motivo=norm.motivo,
        n_descartados=norm.n_descartados,
    )
    log.debug("Relatório de carregamento:\n%s", relatorio)
    return LoadOutput(
        raw_df=norm.df,
        textos=norm.textos,
        metadados=norm.metadados,
        output_folder=output_folder,
        input_filename=nome_arquivo,
        coluna_texto_origem=norm.coluna_origem,
        coluna_texto_motivo=norm.motivo,
        n_textos_descartados=norm.n_descartados,
        colunas_metadados=_colunas_de_contexto(norm),
        n_textos=len(norm.textos),
        colunas_texto_origem=list(norm.colunas_origem),
        descartados_por_fonte=dict(norm.descartados_por_fonte),
        codigos_texto=list(norm.codigos),
    )


# Adapter do DAG: lê ``input_path`` + ``config`` do contexto e publica as
# saídas de ``load_corpus`` como dict. ``config`` entra como input porque
# a escolha da coluna de corpus vive em ``cfg.load.coluna_texto``; o
# Orchestrator sempre a coloca no Context, inclusive ao restaurar do
# disco.
class LoadStage(Stage):
    inputs = {"input_path", "config"}
    outputs = {
        "raw_df",
        "textos",
        "metadados",
        "output_folder",
        "input_filename",
        "coluna_texto_origem",
        "coluna_texto_motivo",
        "n_textos_descartados",
        "colunas_metadados",
        "n_textos",
        "metadados_rotulos",
        "colunas_texto_origem",
        "descartados_por_fonte",
        "codigos_texto",
    }
    # ``textos`` é a coluna de corpus de ``raw_df``, nada mais — persistir
    # as duas gravava o corpus inteiro duas vezes. ``metadados`` parece
    # simétrica mas não é: a API a filtra e renomeia depois do load
    # (``_apply_metadata_variable_filter``), enquanto ``raw_df`` mantém
    # todas as colunas de propósito. Derivá-la ressuscitaria as variáveis
    # que o usuário tirou no wizard.
    derived_outputs = frozenset({"textos"})
    # ``output_folder`` é a pasta de cache do projeto, um caminho
    # absoluto. Gravado, ele apontava para a origem num projeto duplicado
    # e para uma pasta que já não existia num projeto movido; o restore o
    # semeia a partir da pasta do projeto.
    session_outputs = frozenset({"output_folder"})

    # ``textos`` sai de ``raw_df`` pelo mesmo caminho de
    # ``normalize_dataframe``.
    def derived_loaders(self, get):
        return {"textos": lambda: get("raw_df")[COLUNA_TEXTO]}

    # Roda o stage a partir do contexto e devolve as saídas como mapping.
    def run(self, ctx) -> Mapping[str, Any]:
        config = ctx.get("config")
        load_cfg = getattr(config, "load", None)
        result = load_corpus(
            LoadInput(
                input_path=Path(ctx["input_path"]),
                coluna_texto=getattr(load_cfg, "coluna_texto", None),
                colunas_texto=tuple(getattr(load_cfg, "colunas_texto", None) or ()),
                codigos_excluidos=tuple(getattr(load_cfg, "codigos_excluidos", None) or ()),
                nome_sem_codigo=getattr(load_cfg, "nome_sem_codigo", None),
                output_folder=ctx.get("output_folder"),
            )
        )
        return {
            "raw_df": result.raw_df,
            "textos": result.textos,
            "metadados": result.metadados,
            "output_folder": result.output_folder,
            "input_filename": result.input_filename,
            "coluna_texto_origem": result.coluna_texto_origem,
            "coluna_texto_motivo": result.coluna_texto_motivo,
            "n_textos_descartados": result.n_textos_descartados,
            "colunas_metadados": result.colunas_metadados,
            "n_textos": result.n_textos,
            # Mapa curto → original dos rótulos de metadado. Nasce vazio:
            # quem o preenche é a camada de API, depois de aplicar as
            # variáveis do wizard sobre ``metadados``. Declarado como
            # saída do stage para persistir e restaurar junto com o
            # DataFrame que ele descreve.
            "metadados_rotulos": {},
            "colunas_texto_origem": result.colunas_texto_origem,
            "descartados_por_fonte": result.descartados_por_fonte,
            "codigos_texto": result.codigos_texto,
        }


__all__ = ["LoadInput", "LoadOutput", "LoadStage", "load_corpus"]
