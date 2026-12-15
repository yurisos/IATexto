from __future__ import annotations
import threading
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import TYPE_CHECKING, Any, Literal
import pyarrow.parquet as pq
from iatexto._artifacts import has_stage_artifacts, read_manifest
from iatexto._logging import get_logger
from iatexto.api.internal.workspace import ProjectFolder, Workspace, folder_size_bytes
from iatexto.api.schemas import FrontendState
from iatexto.i18n import coded, tr
from iatexto.orchestrator import STAGE_ORDER
from iatexto.steps.model.utils.cluster import pasta_cache_hdbscan

if TYPE_CHECKING:
    from iatexto.orchestrator import Context, Orchestrator

# Job store baseado em disco para a API do IATexto.
#
# Um "job" representa um único projeto de pesquisa: configuração +
# corpus enviado + saídas do pipeline. A persistência é fornecida pela
# :class:`~iatexto.api._workspace.Workspace` (uma pasta por projeto,
# chaveada por job_id sob ``~/.iatexto/projects/``). O store sobreposto
# adiciona:
#
# - Um cache em memória de instâncias ``IATexto`` materializadas, para
#   que as execuções do pipeline reutilizem modelos fitados, embeddings,
#   etc.
# - Um helper read-modify-write para ``meta.json``/``state.json`` em
#   cada mutação, para que o workspace esteja sempre consistente.
# - Eviction por TTL que descarta o cache em memória (libera RAM) **sem**
#   tocar nos artefatos em disco. O usuário reabre o projeto depois e
#   lazy-loadamos tudo o que conseguirmos do disco.
# - Listagem que expõe cada projeto em disco, mesmo se nenhuma sessão
#   em memória ainda foi construída (ex.: logo após restart do backend).
#
# Modelo de concorrência: ``RLock`` por sessão para o estado mutável em
# memória; um lock separado de membership protege o dict de cache. I/O
# de disco é escopado a escritas atômicas (``os.replace``) para que
# leituras concorrentes nunca vejam um arquivo escrito pela metade.


log = get_logger(__name__)

JobStatus = Literal["created", "running", "complete", "error"]
"""Estado discreto de um job. Transições:

    created → running       (pipeline inicia)
    running → complete      (último stage teve sucesso)
    running → error         (qualquer stage levantou exceção)
    error   → running       (chamador refez após corrigir config)
    complete → running      (chamador escolheu re-executar)

O store não força essas transições — os chamadores forçam.
"""


# Número de linhas de um DataFrame de stage gravado em parquet, lido só
# dos metadados do arquivo, sem carregar as colunas. None quando a chave
# não está no manifesto ou não foi gravada como parquet.
def _linhas_do_parquet(pasta_stage: Path, chave: str) -> int | None:
    manifesto = read_manifest(pasta_stage)
    entrada = manifesto.keys.get(chave) if manifesto is not None else None
    if not entrada or entrada.get("serializer") != "parquet":
        return None
    try:
        return int(pq.read_metadata(pasta_stage / entrada["file"]).num_rows)
    except (OSError, ValueError):
        return None


# Aponta o clusterizador do modelo para a pasta de cache viva: o caminho
# que ele guarda e a pasta da árvore do HDBSCAN, derivada desse caminho.
def _realinhar_clusterizador(clusterizador: Any, output_folder: str) -> None:
    if clusterizador is None or getattr(clusterizador, "output_folder", None) == output_folder:
        return
    clusterizador.output_folder = output_folder
    hdbscan = getattr(clusterizador, "hdbscan", None)
    if hdbscan is not None and getattr(hdbscan, "memory", None):
        hdbscan.memory = pasta_cache_hdbscan(output_folder)


# --------------------------------------------------------------------- #
# Session                                                               #
# --------------------------------------------------------------------- #


# Uma sessão de pesquisa com sua âncora em disco.
#
# As partes mutáveis (``ctx``, ``status``, ``error``...) são
# protegidas por ``lock``. A referência ``folder`` aponta para o
# layout canônico em disco — tudo que deve sobreviver a um restart
# de backend tem que ser escrito lá.
@dataclass
class JobSession:
    job_id: str
    name: str
    state: FrontendState
    folder: ProjectFolder

    # Estado do pipeline (apenas em memória — cache em RAM).
    ctx: Context | None = None
    """Contexto compartilhado entre stages, quando usado fora do Orchestrator."""

    orchestrator: Orchestrator | None = None
    """Instância :class:`Orchestrator` por sessão. Construída no
    primeiro ``execute_load`` a partir do corpus em disco; reusada
    entre requisições HTTP para que stages completados não sejam
    reexecutados na próxima chamada de ``/run``. Resetada para
    ``None`` quando a config muda (ex.: PATCH /state) ou em
    reupload de corpus."""

    completed_stages: list[str] = field(default_factory=list)
    """Stages do pipeline que terminaram com sucesso. Espelhados em
    ``meta.json["completed_stages"]`` para que reaberturas saibam o
    que foi feito."""

    estado_executado: dict[str, Any] = field(default_factory=dict)
    """Retrato do ``state`` no instante em que cada stage rodou, por
    stage, espelhado em ``meta.json["estado_executado"]``. Um stage
    presente aqui e ausente de ``completed_stages`` está defasado: seus
    artefatos seguem em disco até o próximo ``/run``, e devolver os
    parâmetros ao retrato o torna válido de novo. Ver
    ``api.internal.defasagem``."""

    status: JobStatus = "created"
    current_stage: str | None = None
    error: dict[str, Any] | None = None

    progresso: dict[str, Any] | None = None
    """Fase em curso do run, como o stage a relatou (``stage``, ``phase``,
    ``done``, ``total`` e os instantes de início do run e da fase). Só em
    memória; ``None`` fora de um run."""

    interrompido: dict[str, Any] | None = None
    """Onde o último run parou a pedido do usuário (``stage``, ``phase``).
    Limpo no início do run seguinte."""

    parada: threading.Event = field(default_factory=threading.Event, repr=False)
    """Pedido de interrupção do run em curso. Os relatos de progresso o
    conferem; ver ``iatexto.progresso``."""

    # Bookkeeping (espelhado para meta.json).
    created_at: datetime = field(default_factory=lambda: datetime.now(UTC))
    last_accessed: datetime = field(default_factory=lambda: datetime.now(UTC))

    analyzed_at: datetime | None = None
    """Última vez que uma etapa terminou ou o refino gravou uma operação.
    É a data "Analisado" da tela de projetos; ``last_accessed`` muda em
    toda requisição e não serve para isso."""

    opened_at: datetime | None = None
    """Última vez que o usuário entrou no projeto (``POST /opened``). Só
    essa rota grava o campo."""

    imported_at: datetime | None = None
    """Quando o projeto entrou por ``POST /jobs/import``. ``None`` para
    projetos criados aqui. Enquanto o pipeline não for reconstruído, é o
    que distingue "importado, falta rodar" de "novo, falta configurar" —
    os dois têm corpus em disco e ``completed_stages`` vazio."""

    size_bytes: int | None = None
    """Tamanho total da pasta do projeto, cacheado em
    ``meta.json["size_bytes"]``. Recalculado nos pontos em que o disco
    muda de tamanho (upload de corpus, cada stage persistido, refino,
    import, duplicação) — nunca por request de leitura, para que listar
    projetos não pague um ``os.walk`` por item a cada poll."""

    topic_stats: dict[str, Any] | None = None
    """Resumo do modelo vivo — ``{n_documents, n_classified,
    classified_pct, n_topics}`` — cacheado em
    ``meta.json["topic_stats"]``. Espelha :func:`extract_topics`, mas lido
    do disco em vez de recalculado: computar isso por projeto na lista
    exigiria materializar cada modelo (o pickle sozinho passa de 100 MB
    em alguns projetos). Atualizado sempre que a composição de tópicos
    muda (fim do stage ``model``, cada operação de refino) e limpo
    quando ``model`` é invalidado — ver ``_persist_topic_stats`` e
    ``_invalidate_from`` em ``tasks.py``."""

    archived: bool = False
    """Projeto posto de lado pelo usuário — some da grade padrão da tela
    de projetos, mas continua em disco e funcional. Puro bookkeeping de
    UI: nenhuma rota de pipeline olha para este campo."""

    lock: threading.RLock = field(default_factory=threading.RLock, repr=False)

    modelo_lock: threading.RLock = field(default_factory=threading.RLock, repr=False)
    """Exclusão mútua sobre o modelo vivo: as operações que o mutam
    (refino, máscaras, fonte dos rótulos) e a gravação dele em disco.
    Separada de ``lock``, que guarda só status e é segurada por instantes:
    esta fica presa durante um refit ou um dump inteiro. Sem ela, duas
    gravações em segundo plano escreviam no mesmo ``.joblib.tmp`` e o
    artefato podia sair com as duas versões misturadas."""

    # ------------------------------------------------------------------ #
    # Propriedades de compatibilidade                                    #
    # ------------------------------------------------------------------ #

    # Raiz do projeto em disco.
    @property
    def work_dir(self) -> Path:
        return self.folder.root

    # Lookup lazy do caminho do corpus enviado.
    #
    # Evita armazenar como estado porque reuploads mudam o caminho.
    @property
    def corpus_path(self) -> Path | None:
        return self.folder.find_corpus_file()

    # Dicionário de lemas do usuário, quando enviado. Lido da pasta como o
    # corpus, e não guardado no state: o wizard nunca manda caminhos.
    @property
    def lemma_dict_path(self) -> Path | None:
        return self.folder.find_lemma_dict()

    # Marca a sessão como recentemente usada em memória. A
    # eviction acontece por ``last_accessed``.
    def touch(self) -> None:
        with self.lock:
            self.last_accessed = datetime.now(UTC)

    def expires_at(self, ttl: timedelta) -> datetime:
        return self.last_accessed + ttl

    def has_results(self) -> bool:
        return "model" in self.completed_stages

    # ------------------------------------------------------------------ #
    # Views read-only sobre o estado do pipeline                          #
    # ------------------------------------------------------------------ #
    #
    # Estes wrappers expõem as instâncias que vivem em
    # ``orchestrator.context`` como atributos da sessão (``session.bow``,
    # ``session.modelo``, etc.).

    def _ctx_get(self, key: str) -> Any:
        orch = self.orchestrator
        if orch is None:
            return None
        # ``context.get`` devolve None para chave ausente (stage não
        # rodou) — esse é o caminho "não tem dado" legítimo. Uma
        # EXCEÇÃO aqui é outra coisa: o loader lazy disparou e o
        # artifact em disco está faltando/corrompido. Engolir isso e
        # devolver None (comportamento antigo) mascarava corrupção como
        # "etapa não rodou" — o usuário via um 409 enganoso em vez do
        # erro real. Propagamos como RuntimeError acionável; as rotas
        # já mapeiam RuntimeError para 4xx com a mensagem.
        try:
            return orch.context.get(key)
        except Exception as exc:
            log.exception("Context read failed for key %r in job %s", key, self.job_id)
            raise coded(RuntimeError, "pipelineDataCorrupt", key=key, error=exc) from exc

    # O pacote ``vectorize`` (Etapa 04) publica primitivos no Context. Os endpoints da API leem as chaves
    # individuais via as propriedades abaixo em vez de ``session.bow.X``.

    @property
    def vocabulary(self) -> Any:
        return self._ctx_get("vocabulary")

    @property
    def stats_vocabulario_df(self) -> Any:
        return self._ctx_get("stats_vocabulario_df")

    @property
    def stopwords_reconhecidas(self) -> Any:
        # Lista [(palavra, contagem), ...] em ordem desc — alimenta
        # a tabela df_stopwords da Etapa 04.
        return self._ctx_get("stopwords_reconhecidas")

    @property
    def tamanho_vocabulario_original(self) -> Any:
        return self._ctx_get("tamanho_vocabulario_original")

    # A instância de modelo carrega um ``output_folder`` gravado dentro
    # do próprio joblib, e o χ², a AFC e a clusterização escrevem seus
    # caches por ele. Esse caminho envelhece — projeto duplicado o traz
    # apontando para a pasta do projeto de origem, projeto do layout
    # anterior o traz apontando para uma pasta que já não existe —,
    # então realinhamos com a pasta viva a cada acesso. Comparação de
    # string: sem custo quando já confere, que é o caso normal. O
    # clusterizador guarda o mesmo caminho e, no HDBSCAN, a pasta de cache
    # da árvore derivada dele: realinhados juntos, nenhum caminho de outra
    # máquina ou de outro projeto sobra na instância.
    @property
    def modelo(self) -> Any:
        modelo = self._ctx_get("_modelo_instance")
        atual = self.output_folder
        if modelo is None or not atual:
            return modelo
        if getattr(modelo, "output_folder", None) != atual:
            modelo.output_folder = atual
        _realinhar_clusterizador(getattr(modelo, "clusterizacao", None), atual)
        return modelo

    @property
    def embeddings(self) -> Any:
        return self._ctx_get("_embeddings_instance")

    # Total de documentos que entram no HDBSCAN — usado pelo frontend
    # para o teto (25%) e o valor inicial (1%) do slider de
    # ``min_cluster_size``.
    #
    # É a contagem de ``vectorize/df_documentos``: a retenção de
    # documentos válidos acontece no vectorize, e embed e model recebem
    # exatamente esse conjunto (``verificar_alinhamento`` falha alto se
    # divergir). Lida dos metadados do parquet, o que a deixa disponível
    # desde a Etapa 04 e barata para o GET /jobs, que a consulta a cada
    # poll.
    @property
    def n_docs(self) -> int | None:
        return _linhas_do_parquet(self.folder.artifacts_dir / "vectorize", "df_documentos")

    # Documentos da Etapa 02 (segmentos), antes da retenção da Etapa 03. É o
    # N do mínimo automático da CHD. Mesma leitura barata de ``n_docs``.
    @property
    def n_segmentos(self) -> int | None:
        return _linhas_do_parquet(self.folder.artifacts_dir / "segment", "df_segmentado")

    # ``df_segmentado`` são os SEGMENTOS (Etapas 02 e 03). Resultados do
    # modelo leem ``modelo.df_documentos``, que tem ``Tópico``; esta
    # ``df_documentos`` é a versão do vectorize, sem as colunas do modelo.

    @property
    def df_segmentado(self) -> Any:
        return self._ctx_get("df_segmentado")

    @property
    def df_documentos(self) -> Any:
        return self._ctx_get("df_documentos")

    # Segmentos que a Etapa 03 excluiu por não terem vocabulário válido.
    @property
    def n_segmentos_excluidos(self) -> Any:
        return self._ctx_get("n_segmentos_excluidos")

    # Idioma de cada documento, alinhado a ``df_documentos``. Vazio em
    # corpus monolíngue.
    @property
    def lingua_por_documento(self) -> Any:
        return self._ctx_get("lingua_por_documento")

    @property
    def foi_segmentado(self) -> Any:
        return self._ctx_get("foi_segmentado")

    @property
    def linguas_utilizadas(self) -> Any:
        return self._ctx_get("linguas_utilizadas")

    # Parágrafos identificados no split, antes da janela deslizante.
    # ``None`` em projetos gerados antes desta chave existir.
    @property
    def n_paragrafos(self) -> Any:
        return self._ctx_get("n_paragrafos")

    # Contagem do ajuste de sentenças da janela (sentenças, curtas, longas,
    # excluídas, ocorrências). ``None`` em projetos anteriores à chave.
    @property
    def contagem_sentencas(self) -> Any:
        return self._ctx_get("contagem_sentencas")

    # O que a limpeza da Etapa 02 tirou do corpus, por tipo (S1).
    @property
    def contagem_limpeza(self) -> Any:
        return self._ctx_get("contagem_limpeza")

    # Distribuições em ocorrências para o histograma da Etapa 02.
    @property
    def distribuicao_segmentacao(self) -> Any:
        return self._ctx_get("distribuicao_segmentacao")

    # Trechos que a segmentação excluiu (Etapa 02), um por linha.
    @property
    def trechos_excluidos(self) -> Any:
        return self._ctx_get("trechos_excluidos")

    @property
    def dict_formas_associadas(self) -> Any:
        return self._ctx_get("dict_formas_associadas")

    # Idiomas de origem de cada token processado. Vazio em monolíngue.
    @property
    def linguas_por_token(self) -> Any:
        return self._ctx_get("linguas_por_token")

    # Saídas do segment que o cálculo de empates de lema consome. Ficam
    # disponíveis assim que a segmentação roda, antes do pré-processamento.
    @property
    def bruto(self) -> Any:
        return self._ctx_get("bruto")

    @property
    def metadados_ids(self) -> Any:
        return self._ctx_get("metadados_ids")

    @property
    def lista_linguas_textos_df(self) -> Any:
        return self._ctx_get("lista_linguas_textos_df")

    # Mapper forma→token do corpus inteiro. Em multilíngue é uma projeção com
    # perda dos mappers por idioma ("vazio vence"); quem precisa da verdade
    # por idioma usa ``tokens_mapper_por_lingua``.
    @property
    def tokens_mapper(self) -> Any:
        return self._ctx_get("tokens_mapper")

    # Roteamento por idioma da marcação inline: um mapper forma→token por
    # idioma, usado com ``lingua_por_documento``. Vazio em monolíngue.
    @property
    def tokens_mapper_por_lingua(self) -> Any:
        return self._ctx_get("tokens_mapper_por_lingua")

    # O retrato grava o caminho absoluto do dicionário de lemas do
    # usuário, que envelhece como o ``output_folder``: num projeto
    # duplicado aponta para o da origem, num projeto cuja pasta mudou de
    # layout aponta para um arquivo que já não existe. Quem reconstrói o
    # pré-processador a partir do retrato recebe o caminho vivo; um
    # retrato executado sem dicionário continua sem.
    @property
    def kwargs_processar_texto(self) -> Any:
        kwargs = self._ctx_get("kwargs_processar_texto")
        if not kwargs or not kwargs.get("lematizacao_dict_usuario"):
            return kwargs
        atual = self.lemma_dict_path if getattr(self, "folder", None) is not None else None
        return {**kwargs, "lematizacao_dict_usuario": str(atual) if atual else None}

    @property
    def df(self) -> Any:
        return self._ctx_get("raw_df")

    @property
    def metadados(self) -> Any:
        return self._ctx_get("metadados")

    # Mapa curto → original dos rótulos encurtados em ``metadados``.
    # ``{"colunas": {...}, "valores": {coluna: {...}}}``, só com o que
    # mudou. Quem precisa do valor íntegro (o export da base
    # classificada, o valor completo no frontend) reconstrói por aqui.
    @property
    def metadados_rotulos(self) -> Any:
        return self._ctx_get("metadados_rotulos")

    @property
    def textos_df(self) -> Any:
        return self._ctx_get("textos")

    # Procedência da coluna de corpus, publicada pelo LoadStage: nome
    # ORIGINAL da coluna, por que ela foi escolhida e quantas linhas
    # ficaram de fora por não terem texto. A Etapa 01 mostra os três.
    @property
    def coluna_texto_origem(self) -> Any:
        return self._ctx_get("coluna_texto_origem")

    @property
    def coluna_texto_motivo(self) -> Any:
        return self._ctx_get("coluna_texto_motivo")

    @property
    def n_textos_descartados(self) -> Any:
        return self._ctx_get("n_textos_descartados")

    # Fontes de texto na ordem da planilha (uma só sem empilhamento) e as
    # células vazias de cada uma.
    @property
    def colunas_texto_origem(self) -> Any:
        return self._ctx_get("colunas_texto_origem")

    @property
    def descartados_por_fonte(self) -> Any:
        return self._ctx_get("descartados_por_fonte")

    # Todos os códigos ``-*`` de um corpus do IRaMuTeQ, ativos e excluídos.
    @property
    def codigos_texto(self) -> Any:
        return self._ctx_get("codigos_texto")

    # Projeções baratas de ``raw_df`` publicadas pelo LoadStage. O resumo
    # de projeto (``GET /api/jobs``) lê estas em vez das colunas do
    # DataFrame: num Context restaurado do disco, tocar ``raw_df`` custa
    # uma leitura de parquet por projeto listado.
    @property
    def colunas_metadados(self) -> Any:
        return self._ctx_get("colunas_metadados")

    @property
    def n_textos(self) -> Any:
        return self._ctx_get("n_textos")

    # Colunas de ``metadados_df`` tipadas "descritiva": ficam no frame
    # (linha de metadados do documento, filtro do leitor, export) mas χ²
    # e AFC as descartam.
    @property
    def metadados_descritivas(self) -> Any:
        return self._ctx_get("metadados_descritivas")

    # Séries paralelas extraídas de metadados_df
    # quando o usuário marca uma variável com papel não-categórico.
    # Cada série tem ``len(raw_df)`` linhas; consumidores que precisam
    # de lookup por segmento aplicam o índice via ``metadados_ids``.
    @property
    def temporal_series(self) -> Any:
        return self._ctx_get("temporal_series")

    @property
    def linguistica_series(self) -> Any:
        return self._ctx_get("linguistica_series")

    @property
    def topico_manual_series(self) -> Any:
        return self._ctx_get("topico_manual_series")

    # Pasta ``cache/`` do projeto. O contexto a publica no load, mas ela é
    # da PASTA do projeto, não do pipeline: sem orquestrador (backend
    # reiniciado, PATCH que o descartou) ou depois da purga de uma
    # invalidação que começa no load, o contexto não a tem — e a limpeza de
    # caches que dependia dela era pulada em silêncio, deixando escores e
    # vetores de um modelo anterior para trás.
    @property
    def output_folder(self) -> Any:
        pasta = self._ctx_get("output_folder")
        if pasta:
            return pasta
        folder = getattr(self, "folder", None)
        return str(folder.cache_dir) if folder is not None else None

    # Pasta ``retratos/`` do projeto: o que descreve o modelo num instante
    # (tópicos iniciais, dendrograma pré-fusão, coerência medida). É da
    # pasta do projeto, como ``output_folder``, mas não é cache: não se
    # recalcula depois do refino.
    @property
    def retratos_folder(self) -> str | None:
        folder = getattr(self, "folder", None)
        return str(folder.retratos_dir) if folder is not None else None

    @property
    def input_filename(self) -> Any:
        return self._ctx_get("input_filename")

    @property
    def config(self) -> Any:
        orch = self.orchestrator
        return orch.config if orch is not None else None

    @property
    def nome_modelo(self) -> Any:
        orch = self.orchestrator
        return orch.nome_modelo if orch is not None else None


# --------------------------------------------------------------------- #
# Store                                                                 #
# --------------------------------------------------------------------- #


# Registro de jobs baseado em disco com cache em memória + eviction por TTL.
#
# Apesar do nome (mantido por compatibilidade de API), isto é
# híbrido: metadados de projeto, estado e corpus vivem em disco para
# sempre; as instâncias IATexto fitadas e o estado do pipeline são
# cacheadas em RAM e descartadas por TTL.
#
# Args:
#     ttl_seconds: por quanto tempo uma sessão fica em memória após
#         o último acesso. Default 2 horas. Após a eviction, o
#         próximo ``get`` reidrata do disco (corpus + state, mas o
#         usuário precisa reexecutar o pipeline se nenhum artefato
#         ainda foi salvo).
#     idle_release_seconds: depois de quanto tempo sem acesso uma sessão
#         devolve ao disco as chaves pesadas do Context. Default 10
#         minutos. Não é eviction: a sessão continua viva e completa; o
#         que sai da RAM são os artefatos grandes, que o próximo acesso
#         relê do disco sob demanda. É o que permite o TTL ser longo sem
#         que um projeto esquecido aberto segure centenas de MB.
#     idle_release_min_bytes: tamanho mínimo, em disco, para uma chave
#         ser candidata à devolução. Default 1 MiB — abaixo disso a
#         releitura custa mais atenção do que a RAM economizada.
#     cleanup_interval: período do sweeper para eviction por TTL.
#     max_sessions: quantas sessões podem ficar residentes ao mesmo
#         tempo. O TTL sozinho não põe teto nenhum: um modelo fitado
#         de 45 mil documentos ocupa ~440 MB de RSS, medidos, e três
#         projetos abertos dentro da mesma meia hora somavam 1,3 GB
#         sem que nada os despejasse antes do prazo. Default 1 — abrir
#         outro projeto descarta o anterior da RAM na hora (a menos que
#         esteja com pipeline em execução: sessões ``running`` nunca são
#         candidatas, não importa o teto). O próximo ``get`` no projeto
#         descartado reidrata do disco — lazy, sem reprocessar nada — o
#         mesmo caminho que a eviction por TTL já usava.
#     workspace: instância opcional de ``Workspace``. Default é uma
#         apoiada em ``default_workspace_root()``. Os testes passam
#         um workspace tmp para conter os efeitos de filesystem.
#     autostart_cleanup: lança a thread de eviction proativamente.
#         Os testes passam ``False`` e chamam ``run_cleanup_once()``
#         manualmente.
class InMemoryJobStore:
    def __init__(
        self,
        *,
        ttl_seconds: float = 2 * 60 * 60,
        idle_release_seconds: float = 10 * 60,
        idle_release_min_bytes: int = 1024 * 1024,
        cleanup_interval: float = 5 * 60,
        max_sessions: int = 1,
        workspace: Workspace | None = None,
        autostart_cleanup: bool = True,
        # Compat: testes ainda passam ``work_root=tmp_path`` da API
        # antiga. Tratamos como a raiz do workspace se nenhum
        # ``workspace`` foi fornecido.
        work_root: Path | None = None,
    ) -> None:
        if workspace is None:
            workspace = Workspace(root=work_root)
        self._workspace = workspace
        self._sessions: dict[str, JobSession] = {}
        self._membership_lock = threading.RLock()
        self._ttl = timedelta(seconds=ttl_seconds)
        self._idle_release = timedelta(seconds=idle_release_seconds)
        self._idle_release_min_bytes = int(idle_release_min_bytes)
        self._cleanup_interval = cleanup_interval
        self._max_sessions = max(1, int(max_sessions))
        self._tamanhos_conferidos: set[str] = set()

        self._stop = threading.Event()
        self._cleanup_thread: threading.Thread | None = None
        if autostart_cleanup:
            self._start_cleanup_thread()

    @property
    def workspace(self) -> Workspace:
        return self._workspace

    @property
    def ttl(self) -> timedelta:
        return self._ttl

    @property
    def max_sessions(self) -> int:
        return self._max_sessions

    # Derruba as sessões menos usadas até caber em ``max_sessions``.
    #
    # Só descarta o cache em RAM — o disco fica intacto e o próximo
    # ``get`` reidrata, igual à eviction por TTL.
    #
    # Duas sessões nunca são candidatas: a que acabou de entrar
    # (``protegido``) e qualquer uma com o pipeline em execução —
    # derrubar essa perderia o ``Orchestrator`` no meio do caminho, e
    # os stages ainda não persistidos junto.
    #
    # Chamado sempre sob ``_membership_lock``.
    def _aplicar_teto(self, protegido: str) -> None:
        candidatos = [
            (s.last_accessed, jid)
            for jid, s in self._sessions.items()
            if jid != protegido and s.status != "running"
        ]
        excedente = len(self._sessions) - self._max_sessions
        if excedente <= 0 or not candidatos:
            return
        for _, jid in sorted(candidatos)[:excedente]:
            self._sessions.pop(jid, None)
            log.info(
                "job %s evicted from memory cache (teto de %d sessões)", jid, self._max_sessions
            )

    # ------------------------------------------------------------------ #
    # Membership                                                         #
    # ------------------------------------------------------------------ #

    # Cria um novo projeto em disco + cacheia uma sessão em memória.
    #
    # Gera um job_id UUID hex e monta a pasta do projeto sob
    # ``workspace_root/<job_id>/``.
    def create(self, name: str, state: FrontendState) -> JobSession:
        job_id = uuid.uuid4().hex
        folder = self._workspace.create_project(job_id=job_id, name=name, state=state)

        session = JobSession(job_id=job_id, name=name, state=state, folder=folder)
        with self._membership_lock:
            self._sessions[job_id] = session
            self._aplicar_teto(job_id)
        log.info("job %s created (name=%r) at %s", job_id, name, folder.root)
        return session

    # Duplica um projeto — cópia completa da pasta (corpus, config,
    # artefatos, modelo, diário) sob um job_id novo, registrada em
    # memória como uma sessão própria a partir do disco recém-copiado
    # (não da sessão em memória do original: garante que a cópia reflita
    # exatamente o que foi persistido, não um estado em RAM ainda não
    # gravado).
    def duplicate(self, origem: JobSession, lang: str | None = None) -> JobSession:
        job_id = uuid.uuid4().hex
        nome = self._nome_de_copia(origem.name, lang)
        folder = self._workspace.duplicate_project(origem.folder, job_id=job_id, name=nome)
        duplicado = self._load_from_disk(job_id)
        if duplicado is None:
            # Não deveria acontecer — acabamos de copiar a pasta — mas
            # um handle vazio é preferível a um 500 opaco se o disco
            # falhar entre a cópia e a releitura.
            duplicado = JobSession(job_id=job_id, name=nome, state=origem.state, folder=folder)
            with self._membership_lock:
                self._sessions[job_id] = duplicado
                self._aplicar_teto(job_id)
        log.info("job %s duplicated from %s", job_id, origem.job_id)
        return duplicado

    # Primeiro nome livre para a cópia: "X (cópia)", depois "X (cópia 2)",
    # "X (cópia 3)"… Duplicar duas vezes o mesmo projeto dava dois cards
    # de nome idêntico na tela de projetos.
    def _nome_de_copia(self, original: str, lang: str | None) -> str:
        return self._workspace.free_name(
            tr(lang, "exports:copyName", name=original),
            lambda n: tr(lang, "exports:copyNameN", name=original, n=n),
        )

    # Retorna a sessão, fazendo lazy-load do disco em cache miss.
    #
    # Atualiza ``last_accessed`` (tanto em memória quanto no
    # ``meta.json`` em disco) para que reaberturas empurrem o
    # deadline de eviction.
    def get(self, job_id: str) -> JobSession | None:
        with self._membership_lock:
            session = self._sessions.get(job_id)
        if session is None:
            session = self._load_from_disk(job_id)
            if session is None:
                return None
        session.touch()
        try:
            # Passa o nome da sessão para que touch_meta possa restaurá-lo
            # em meta.json caso esteja ausente (projetos criados por versões
            # antigas que não escreviam o campo name). Sob ``session.lock``
            # pelo mesmo motivo de ``write_meta`` — ``get()`` roda em toda
            # requisição da sessão, então é o ponto de maior concorrência
            # sobre ``meta.json``.
            with session.lock:
                self._workspace.touch_meta(session.folder, name=session.name)
        except OSError as exc:  # soluço de disco — loga mas segue servindo em memória
            log.warning("touch_meta failed for %s: %s", job_id, exc)
        return session

    # Cada projeto visível em disco (mais novo primeiro), com
    # estado em memória se disponível — caso contrário, uma sessão
    # stub que fará lazy-load no primeiro ``get``.
    #
    # Não pré-cacheamos stubs em ``_sessions`` para evitar inchar a
    # memória com projetos que o usuário está apenas olhando. A
    # lista de projetos do frontend só precisa da visão do
    # ``meta.json``.
    def list(self) -> list[JobSession]:
        result: list[JobSession] = []
        for job_id in self._workspace.list_project_ids():
            with self._membership_lock:
                in_memory = self._sessions.get(job_id)
            if in_memory is not None:
                result.append(in_memory)
                continue
            stub = self._build_stub(job_id)
            if stub is not None:
                result.append(stub)
        return result

    # Remove uma sessão do cache e (por padrão) apaga sua pasta
    # em disco. Passar ``delete_files=False`` apenas descarta o
    # cache em memória (usado pela eviction por TTL). Se a pasta não sai
    # do disco, a sessão volta ao cache e o ``OSError`` sobe: o projeto
    # continua existindo, e a rota diz isso em vez de "não encontrado".
    def delete(self, job_id: str, *, delete_files: bool = True) -> bool:
        with self._membership_lock:
            sessao = self._sessions.pop(job_id, None)
        if not delete_files:
            return True  # drop em memória nunca falha
        try:
            return self._workspace.delete_project(job_id)
        except OSError:
            if sessao is not None:
                with self._membership_lock:
                    self._sessions.setdefault(job_id, sessao)
            raise

    # ------------------------------------------------------------------ #
    # Persistência de state                                              #
    # ------------------------------------------------------------------ #

    # Substitui o estado do wizard em disco + em memória de uma só vez.
    def write_state(self, session: JobSession, state: FrontendState) -> None:
        with session.lock:
            session.state = state
            self._workspace.write_state(session.folder, state)

    # Encaminha para o workspace sob ``session.lock``. A serialização real
    # das escritas de ``meta.json`` mora no próprio workspace (um lock por
    # caminho de arquivo), porque nem todo escritor passa por aqui — as
    # tasks de pipeline gravam direto de uma thread de worker. O lock de
    # sessão continua para manter patch e campos em memória coerentes.
    def write_meta(self, session: JobSession, **patch: Any) -> dict[str, Any]:
        with session.lock:
            return self._workspace.write_meta(session.folder, **patch)

    # ------------------------------------------------------------------ #
    # Eviction                                                           #
    # ------------------------------------------------------------------ #

    # Duas passagens, da mais branda para a mais dura.
    #
    # Primeiro a devolução por ociosidade: sessões paradas há mais de
    # ``idle_release_seconds`` soltam as chaves pesadas do Context de
    # volta para o disco, mas continuam vivas e completas. Depois a
    # eviction por TTL, que descarta a sessão inteira da RAM. As pastas
    # em disco NÃO são tocadas em nenhuma das duas — o próximo ``get``
    # reidrata do disco.
    #
    # Devolve quantas sessões foram despejadas (a devolução por
    # ociosidade não conta: ninguém perdeu sessão).
    def run_cleanup_once(self) -> int:
        agora = datetime.now(UTC)
        self._release_idle_sessions(agora)
        deadline = agora - self._ttl
        evicted_ids: list[str] = []
        with self._membership_lock:
            for job_id, session in list(self._sessions.items()):
                if session.last_accessed < deadline:
                    evicted_ids.append(job_id)
                    self._sessions.pop(job_id, None)
        for job_id in evicted_ids:
            log.info("job %s evicted from memory cache (folder kept on disk)", job_id)
        return len(evicted_ids)

    # Devolve ao disco as chaves pesadas das sessões ociosas.
    #
    # Sessões com pipeline em execução ficam de fora: soltar uma chave
    # no meio de um stage faria o stage seguinte relê-la do disco por
    # nada, e o Context está sendo reescrito a cada passo.
    def _release_idle_sessions(self, agora: datetime) -> int:
        if self._idle_release <= timedelta(0):
            return 0
        deadline = agora - self._idle_release
        total = 0
        with self._membership_lock:
            candidatas = [
                s
                for s in self._sessions.values()
                if s.status != "running" and s.last_accessed < deadline
            ]
        for session in candidatas:
            try:
                # Sob o lock da sessão: ``release_keys`` troca o Context
                # do orquestrador, e uma requisição concorrente lendo o
                # Context no meio da troca veria um estado parcial.
                with session.lock:
                    orch = session.orchestrator
                    if orch is None or session.status == "running":
                        continue
                    soltas = orch.release_idle(self._idle_release_min_bytes)
            except Exception as exc:
                log.warning("job %s: devolução por ociosidade falhou: %s", session.job_id, exc)
                continue
            if soltas:
                total += len(soltas)
                log.info(
                    "job %s: %d chave(s) devolvida(s) ao disco por ociosidade: %s",
                    session.job_id,
                    len(soltas),
                    ", ".join(sorted(soltas)),
                )
        return total

    # Para a thread de cleanup. Idempotente.
    def shutdown(self) -> None:
        self._stop.set()
        thread = self._cleanup_thread
        if thread is not None and thread.is_alive():
            thread.join(timeout=2.0)
        self._cleanup_thread = None

    def _start_cleanup_thread(self) -> None:
        if self._cleanup_thread is not None:
            return

        def _loop() -> None:
            while not self._stop.wait(self._cleanup_interval):
                try:
                    self.run_cleanup_once()
                except Exception:
                    log.exception("Job store cleanup sweep failed; will retry.")

        self._cleanup_thread = threading.Thread(
            target=_loop, name="iatexto-jobstore-gc", daemon=True
        )
        self._cleanup_thread.start()

    # ------------------------------------------------------------------ #
    # Hidratação disco → memória                                         #
    # ------------------------------------------------------------------ #

    # Deriva ``completed_stages`` a partir dos manifests de artifact em
    # disco sem carregar nenhum dado. Usado como fallback quando
    # ``meta.json`` não tem o campo (projetos salvos sem ele ou
    # antes da correção de _persist_meta). Checa apenas a existência de
    # ``artifacts/<stage_id>/manifest.json`` — operação leve, sem IO de
    # dados. Mesmo critério do ``Orchestrator.restore_from``: só o prefixo
    # contíguo de stages conta.
    @staticmethod
    def _stages_from_artifacts(folder: ProjectFolder) -> list[str]:
        artifacts_root = folder.artifacts_dir
        etapas: list[str] = []
        for stage_id in STAGE_ORDER:
            if not has_stage_artifacts(artifacts_root / stage_id):
                break
            etapas.append(stage_id)
        return etapas

    # Tamanho da pasta que o card mostra, conferido com o disco uma vez
    # por projeto a cada execução do app. A migração de layout e os caches
    # da consulta mudam a pasta sem passar por ``refresh_size``, e o valor
    # gravado fica defasado. Só na primeira leitura: a lista é consultada
    # em polling. ``None`` (projeto ainda sem corpus) continua ``None``.
    def _tamanho_conferido(self, folder: ProjectFolder, meta: dict[str, Any]) -> int | None:
        gravado = meta.get("size_bytes")
        if gravado is None or folder.job_id in self._tamanhos_conferidos:
            return gravado
        self._tamanhos_conferidos.add(folder.job_id)
        atual = folder_size_bytes(folder.root)
        if atual == gravado:
            return gravado
        try:
            self._workspace.write_meta(folder, size_bytes=atual)
        except OSError as exc:
            log.warning("Failed to persist folder size for %s: %s", folder.job_id, exc)
        return atual

    # Constrói uma ``JobSession`` fresca a partir da pasta do projeto.
    #
    # Lê ``meta.json`` + ``state.json``. NÃO materializa a instância
    # ``IATexto`` — isso acontece lazy na primeira execução de
    # pipeline. Retorna ``None`` se a pasta está ausente ou
    # ilegível.
    def _load_from_disk(self, job_id: str) -> JobSession | None:
        folder = self._workspace.open_project(job_id)
        if folder is None:
            return None
        state = self._workspace.read_state(folder)
        if state is None:
            log.warning(
                "Project %s on disk has no readable state.json — skipping load.",
                job_id,
            )
            return None
        meta = self._workspace.read_meta(folder)
        completed_stages = list(meta.get("completed_stages", []))
        if not completed_stages:
            completed_stages = self._stages_from_artifacts(folder)
            if completed_stages:
                # Atualiza meta.json para que futuras aberturas não
                # precisem varrer os artifacts de novo.
                self._workspace.write_meta(folder, completed_stages=completed_stages)
                log.info(
                    "job %s: recovered completed_stages from artifacts: %s",
                    job_id,
                    completed_stages,
                )
        session = JobSession(
            job_id=job_id,
            name=meta.get("name", job_id),
            state=state,
            folder=folder,
            completed_stages=completed_stages,
            status="created",  # sempre created no cold-start; /run reconstrói
            created_at=_parse_iso_dt(meta.get("created_at")),
            last_accessed=_parse_iso_dt(meta.get("last_accessed")),
            analyzed_at=_parse_iso_dt_opt(meta.get("analyzed_at")),
            opened_at=_parse_iso_dt_opt(meta.get("opened_at")),
            imported_at=_parse_iso_dt_opt(meta.get("imported_at")),
            size_bytes=self._tamanho_conferido(folder, meta),
            topic_stats=meta.get("topic_stats"),
            archived=bool(meta.get("archived", False)),
            estado_executado=dict(meta.get("estado_executado") or {}),
        )
        with self._membership_lock:
            self._sessions[job_id] = session
            self._aplicar_teto(job_id)
        log.info("job %s lazy-loaded from disk", job_id)
        return session

    # Leitura leve de ``meta.json`` + ``state.json`` sem promover
    # ao cache em memória. Usado por ``list()`` para que olhar a
    # lista de projetos não mantenha o estado de cada projeto em
    # RAM.
    def _build_stub(self, job_id: str) -> JobSession | None:
        folder = self._workspace.open_project(job_id)
        if folder is None:
            return None
        state = self._workspace.read_state(folder)
        if state is None:
            return None
        meta = self._workspace.read_meta(folder)
        completed_stages = list(meta.get("completed_stages", []))
        if not completed_stages:
            completed_stages = self._stages_from_artifacts(folder)
            if completed_stages:
                self._workspace.write_meta(folder, completed_stages=completed_stages)
        return JobSession(
            job_id=job_id,
            name=meta.get("name", job_id),
            state=state,
            folder=folder,
            completed_stages=completed_stages,
            status="created",
            created_at=_parse_iso_dt(meta.get("created_at")),
            last_accessed=_parse_iso_dt(meta.get("last_accessed")),
            analyzed_at=_parse_iso_dt_opt(meta.get("analyzed_at")),
            opened_at=_parse_iso_dt_opt(meta.get("opened_at")),
            imported_at=_parse_iso_dt_opt(meta.get("imported_at")),
            size_bytes=self._tamanho_conferido(folder, meta),
            topic_stats=meta.get("topic_stats"),
            archived=bool(meta.get("archived", False)),
            estado_executado=dict(meta.get("estado_executado") or {}),
        )


# --------------------------------------------------------------------- #
# Singleton de nível de módulo                                          #
# --------------------------------------------------------------------- #

_default_store: InMemoryJobStore | None = None
_default_store_lock = threading.Lock()


# Retorna o store de nível de módulo criado lazy.
def get_default_store() -> InMemoryJobStore:
    global _default_store
    with _default_store_lock:
        if _default_store is None:
            _default_store = InMemoryJobStore()
        return _default_store


# --------------------------------------------------------------------- #
# Helpers                                                               #
# --------------------------------------------------------------------- #


# Parser de ISO-8601 indulgente. Retorna ``utcnow`` se o valor
# está ausente ou ilegível, para que sessões em cold-start ainda
# recebam timestamps razoáveis.
def _parse_iso_dt(raw: Any) -> datetime:
    if isinstance(raw, str) and raw:
        try:
            return datetime.fromisoformat(raw)
        except ValueError:
            pass
    return datetime.now(UTC)


# Variante que distingue "ausente" de "agora" — usada por campos
# opcionais como ``imported_at``, onde a ausência é a informação.
def _parse_iso_dt_opt(raw: Any) -> datetime | None:
    if isinstance(raw, str) and raw:
        try:
            return datetime.fromisoformat(raw)
        except ValueError:
            return None
    return None


__all__ = [
    "InMemoryJobStore",
    "JobSession",
    "JobStatus",
    "get_default_store",
]


# Reexporta sob o nome mais amigável esperado pelo pacote público.
JobStore = InMemoryJobStore
