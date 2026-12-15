from __future__ import annotations
import contextlib
import json
import os
import re
import shutil
import threading
import time
import unicodedata
import uuid
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from iatexto._artifacts import read_manifest, write_manifest
from iatexto._logging import get_logger
from iatexto.api.internal.project_log import LOGS_DIRNAME
from iatexto.api.schemas import FrontendState

# Workspace persistente para projetos IATexto.
#
# O ``InMemoryJobStore`` original mantinha tudo sob
# ``tempfile.gettempdir()`` e apagava o diretório na eviction por TTL.
# Isso é aceitável para um run exploratório de 30 minutos, mas perde o
# trabalho do usuário assim que ele fecha a aba. A abstração de
# workspace abaixo dá a cada projeto uma pasta estável sob o home do
# usuário (ou um local configurado) para que upload, configuração e
# artefatos do pipeline sobrevivam entre sessões e até entre restarts
# de backend.
#
# Layout — uma pasta por projeto, chaveada por job_id (uuid hex). Cada
# pasta é um domínio, e o domínio diz o que acontece com ela:
#
#     <workspace_root>/
#     └── <job_id>/
#         ├── meta.json        identidade e resumo para a tela de projetos
#         ├── state.json       configuração do wizard (FrontendState)
#         ├── corpus/          ENTRADA: o upload, exatamente como recebido
#         ├── usuario/         TRABALHO DO ANALISTA: nunca apagado pelo app
#         │   ├── lemma_dict/user_dict.json   dicionário de lemas
#         │   ├── masks.json                  máscaras de rótulos (masks)
#         │   ├── refine_journal.json         diário do refino (refine_journal)
#         │   ├── layouts/                    vista das redes (network_layouts)
#         │   └── topicos_externos/           conjuntos importados (external_sets)
#         ├── artifacts/<etapa>/   PIPELINE: manifest + uma chave por arquivo,
#         │                        apagado da etapa invalidada em diante
#         ├── cache/           DERIVADO: recomputável; apagar custa só CPU
#         ├── retratos/        RETRATOS DO MODELO: o que o descreve num
#         │                    instante (tópicos iniciais, dendrograma
#         │                    pré-fusão, coerência medida). Não se recalcula
#         │                    depois do refino; morre com o modelo.
#         └── logs/eventos.jsonl   registro do projeto (project_log)
#
# O pacote leve (``project_zip``) leva corpus, configuração, ``usuario/``
# e a coerência de ``retratos/``; ``artifacts/`` e ``cache/`` são
# reconstruídos do outro lado. O "liberar espaço" apaga ``artifacts/``,
# ``cache/`` e ``retratos/``.
#
# Ordem de resolução para a raiz do workspace:
#     1. variável de ambiente ``IATEXTO_WORKSPACE`` (caminho absoluto)
#     2. ``$XDG_DATA_HOME/iatexto/projects/`` se XDG_DATA_HOME está setado
#     3. ``~/.iatexto/projects/`` (default)
#
# Este módulo é puramente sobre a estrutura de diretórios — os modelos
# pydantic que são serializados em ``meta.json``/``state.json`` vivem
# em :mod:`iatexto.api.schemas` para manter os formatos de rede e disco
# em sincronia.


log = get_logger(__name__)

META_FILENAME = "meta.json"
STATE_FILENAME = "state.json"
CORPUS_DIRNAME = "corpus"
# Tudo o que o analista criou e o app não sabe refazer: dicionário de
# lemas, máscaras, diário do refino, vista das redes e tópicos externos.
# Os módulos donos de cada arquivo resolvem o caminho por
# :func:`pasta_do_usuario`.
USUARIO_DIRNAME = "usuario"
# Dicionário de lemas do usuário — o overlay de correções da Etapa 03, no
# formato ``{lingua: {forma: lema}}``. Fica na pasta do projeto, e não num
# diretório global, porque o vocabulário que justifica correções próprias
# costuma ser do corpus específico.
LEMMA_DICT_DIRNAME = "lemma_dict"
LEMMA_DICT_FILENAME = "user_dict.json"
# Artefatos por stage, no formato manifest + arquivo por chave do
# Context. Escrito pelo ``Orchestrator.persist_completed``.
ARTIFACTS_DIRNAME = "artifacts"
# Caches derivados que o pipeline grava fora do sistema de manifests
# (projeções UMAP, fit da AFC, tabelas de χ², escores, textos do corpus).
# É o que o Context chama de ``output_folder``. Tudo aqui é recomputável:
# apagar a pasta custa tempo de CPU, nunca informação.
CACHE_DIRNAME = "cache"
# Retratos do modelo: gravados num instante (fim da modelagem, fusão,
# medição de coerência) e impossíveis de refazer depois que o refino
# muda o modelo. Por isso não moram em ``cache/``. Morrem com o modelo:
# a invalidação do stage ``model`` apaga a pasta inteira.
RETRATOS_DIRNAME = "retratos"

# Subdiretórios que cada projeto recebe na criação.
_STANDARD_SUBDIRS = (CORPUS_DIRNAME, ARTIFACTS_DIRNAME, CACHE_DIRNAME)

# Arquivos que já moraram na raiz do projeto e hoje vivem em
# ``usuario/`` (``migrate_layout``).
_LEGACY_NA_RAIZ_DO_USUARIO = (
    "masks.json",
    "refine_journal.json",
    "layouts",
    "topicos_externos",
    LEMMA_DICT_DIRNAME,
)
# Retratos que já moraram em ``cache/``, e arquivos de lá que nada mais
# lê (``migrate_layout`` move os primeiros e apaga os segundos).
_LEGACY_RETRATOS_NO_CACHE = (
    "topicos_iniciais.json",
    "dendrograma_pre_fusao_dados.json",
    "dendrograma_pre_fusao_chd_dados.json",
    "coerencia_topicos.json",
    "coerencia_topicos_final.json",
    "coerencia_curva.json",
    "coerencia_curva_final.json",
)
_LEGACY_MORTOS_NO_CACHE = (
    "relatorio_stopwords.txt",
    "vocabularios_iniciais.json",
    "dendrograma_pre_fusao.json",
)
# Chaves que as etapas deixaram de gravar, por etapa. O restore já as
# ignora; a migração apaga o arquivo e a entrada do manifesto para
# devolver o disco agora, e não só na próxima execução da etapa
# (``redutor_umap`` sozinho pesa centenas de MB).
_LEGACY_CHAVES_APOSENTADAS = {
    "load": ("output_folder",),
    "preprocess": ("stopwords_efetivas", "formas_divergentes"),
    "embed": ("redutor_umap",),
    "model": ("topicos_lista", "topicos_info", "topicos_iatexto", "topicos_chi2", "modelo_relatorio"),
}

# Layout anterior: três pastas que o código nunca chegou a usar, e a
# ``output_folder`` uma pasta por execução aninhada dentro de
# ``corpus/``. ``migrate_layout`` abaixo converte projetos gravados
# assim; estes nomes existem só para ela reconhecê-los.
_LEGACY_EMPTY_DIRNAMES = ("pipeline", "modelo", "exports")
_LEGACY_OUTPUT_PREFIX = "IATexto - "


# --------------------------------------------------------------------- #
# Resolução de path                                                     #
# --------------------------------------------------------------------- #


# Pasta do trabalho do analista dentro da pasta de um projeto.
def pasta_do_usuario(raiz: Path) -> Path:
    return Path(raiz) / USUARIO_DIRNAME


# Soma o tamanho de toda pasta de projeto — o que o card na tela de
# projetos mostra em vez do id (que não dizia nada ao usuário).
#
# Chamada só nos pontos em que o disco muda de tamanho (upload de
# corpus, cada stage persistido, refino, import, duplicação) e uma vez
# por projeto a cada execução do app (``store._tamanho_conferido``) —
# nunca a cada GET, para que listar projetos não pague um ``os.walk``
# por item a cada poll. Tolerante a arquivo sumindo no meio da
# varredura (outro processo escrevendo): ignora e segue.
def folder_size_bytes(root: Path) -> int:
    total = 0
    try:
        for dirpath, _dirnames, filenames in os.walk(root):
            for nome in filenames:
                try:
                    total += (Path(dirpath) / nome).stat().st_size
                except OSError:
                    continue
    except OSError:
        pass
    return total


# Onde armazenar projetos quando nenhum path explícito está configurado.
# Honra ``IATEXTO_WORKSPACE`` e ``XDG_DATA_HOME`` para que deployments
# empacotados e desenvolvimento local coexistam limpamente. Sempre
# cria o diretório se não existe.
def default_workspace_root() -> Path:
    explicit = os.environ.get("IATEXTO_WORKSPACE", "").strip()
    if explicit:
        path = Path(explicit).expanduser().resolve()
    elif xdg := os.environ.get("XDG_DATA_HOME"):
        path = Path(xdg).expanduser().resolve() / "iatexto" / "projects"
    else:
        path = Path.home() / ".iatexto" / "projects"
    path.mkdir(parents=True, exist_ok=True)
    return path


# --------------------------------------------------------------------- #
# Migração do layout anterior                                           #
# --------------------------------------------------------------------- #


# Índice ``N`` de uma pasta de execução ``<nome>_<N>``, ou -1 se o nome
# não segue o padrão. Ordena as execuções para que a última vença.
def _indice_da_execucao(caminho: Path) -> int:
    sufixo = caminho.name.rpartition("_")[2]
    return int(sufixo) if sufixo.isdigit() else -1


# Move os caches da execução mais recente para ``cache/`` e apaga a
# árvore anterior inteira, execuções órfãs incluídas.
#
# Preservar só a última execução é o que o próprio pipeline já assume:
# ``output_folder`` sempre apontou para uma pasta só, e as anteriores
# ficaram para trás sem que nada voltasse a lê-las. Um arquivo que já
# exista no destino vence — o novo layout é a verdade.
def _migrar_caches_de_execucao(root: Path) -> bool:
    corpus = root / CORPUS_DIRNAME
    if not corpus.is_dir():
        return False
    mudou = False
    for legado in sorted(corpus.glob(f"{_LEGACY_OUTPUT_PREFIX}*")):
        if not legado.is_dir():
            continue
        execucoes = sorted(
            (d for d in legado.iterdir() if d.is_dir()),
            key=_indice_da_execucao,
        )
        if execucoes:
            destino = root / CACHE_DIRNAME
            destino.mkdir(parents=True, exist_ok=True)
            for arquivo in execucoes[-1].iterdir():
                if arquivo.is_file() and not (destino / arquivo.name).exists():
                    with contextlib.suppress(OSError):
                        shutil.move(str(arquivo), str(destino / arquivo.name))
        shutil.rmtree(legado, ignore_errors=True)
        mudou = True
    return mudou


# Remove as três pastas que o layout anterior criava e nenhum código
# chegou a usar. Só apaga se estiverem vazias — um projeto que por
# algum motivo tenha conteúdo lá mantém tudo, e a pasta some do
# caminho normal de criação de qualquer forma.
def _remover_pastas_mortas(root: Path) -> bool:
    mudou = False
    for nome in _LEGACY_EMPTY_DIRNAMES:
        caminho = root / nome
        if not caminho.is_dir():
            continue
        try:
            if any(caminho.iterdir()):
                log.warning("pasta legada %s não está vazia; preservada", caminho)
                continue
            caminho.rmdir()
            mudou = True
        except OSError as exc:
            log.warning("não foi possível remover %s: %s", caminho, exc)
    return mudou


# Move cada item de ``nomes`` de ``origem`` para ``destino``. Um item que
# já exista no destino vence (o layout atual é a verdade) e o da origem
# fica onde está, com aviso: é trabalho do usuário, não se apaga.
def _mover_itens(origem: Path, destino: Path, nomes: Iterable[str]) -> bool:
    mudou = False
    for nome in nomes:
        de = origem / nome
        if not de.exists():
            continue
        para = destino / nome
        if para.exists():
            log.warning("%s já existe em %s; o antigo ficou em %s", nome, destino, origem)
            continue
        try:
            destino.mkdir(parents=True, exist_ok=True)
            shutil.move(str(de), str(para))
            mudou = True
        except OSError as exc:
            log.warning("não foi possível mover %s para %s: %s", de, destino, exc)
    return mudou


# Tira dos manifestos as chaves aposentadas e apaga os arquivos delas.
def _remover_chaves_aposentadas(root: Path) -> bool:
    mudou = False
    for etapa, chaves in _LEGACY_CHAVES_APOSENTADAS.items():
        pasta = root / ARTIFACTS_DIRNAME / etapa
        manifesto = read_manifest(pasta)
        if manifesto is None:
            continue
        removidas = [chave for chave in chaves if chave in manifesto.keys]
        if not removidas:
            continue
        for chave in removidas:
            entrada = manifesto.keys.pop(chave)
            with contextlib.suppress(OSError):
                (pasta / entrada["file"]).unlink(missing_ok=True)
        write_manifest(pasta, manifesto)
        mudou = True
    return mudou


# Apaga de ``cache/`` os arquivos que nada mais lê.
def _remover_mortos_do_cache(root: Path) -> bool:
    mudou = False
    for nome in _LEGACY_MORTOS_NO_CACHE:
        caminho = root / CACHE_DIRNAME / nome
        if caminho.is_file():
            with contextlib.suppress(OSError):
                caminho.unlink()
                mudou = True
    return mudou


# Converte um projeto do layout anterior para o atual, in-place.
#
# Idempotente: num projeto já migrado não há nada para mover nem
# remover, e a função devolve False sem tocar no disco. Chamada por
# ``open_project``, que é por onde todo acesso a projeto passa.
#
# Chaves que as etapas deixaram de gravar (``redutor_umap``, as cópias
# avulsas de tópicos do modelo, o ``output_folder``...) saem do manifesto
# e do disco: o restore já não as lê.
def migrate_layout(root: Path) -> bool:
    mudou = _migrar_caches_de_execucao(root)
    mudou = _remover_pastas_mortas(root) or mudou
    mudou = _mover_itens(root, pasta_do_usuario(root), _LEGACY_NA_RAIZ_DO_USUARIO) or mudou
    mudou = (
        _mover_itens(root / CACHE_DIRNAME, root / RETRATOS_DIRNAME, _LEGACY_RETRATOS_NO_CACHE)
        or mudou
    )
    mudou = _remover_mortos_do_cache(root) or mudou
    mudou = _remover_chaves_aposentadas(root) or mudou
    for sub in _STANDARD_SUBDIRS:
        (root / sub).mkdir(parents=True, exist_ok=True)
    if mudou:
        log.info("projeto em %s migrado para o layout de pastas atual", root)
    return mudou


# --------------------------------------------------------------------- #
# Ciclo de vida da pasta do projeto                                     #
# --------------------------------------------------------------------- #


# Visão read-only do layout em disco de um projeto.
#
# Fornece properties de path para cada local conhecido mais os
# metadados lidos de ``meta.json``. Construa via
# :meth:`Workspace.open_project` ou :meth:`Workspace.create_project`
# em vez de diretamente — esses garantem que o diretório existe.
@dataclass(frozen=True)
class ProjectFolder:
    job_id: str
    root: Path

    @property
    def meta_path(self) -> Path:
        return self.root / META_FILENAME

    @property
    def state_path(self) -> Path:
        return self.root / STATE_FILENAME

    @property
    def corpus_dir(self) -> Path:
        return self.root / CORPUS_DIRNAME

    @property
    def artifacts_dir(self) -> Path:
        return self.root / ARTIFACTS_DIRNAME

    @property
    def cache_dir(self) -> Path:
        return self.root / CACHE_DIRNAME

    @property
    def retratos_dir(self) -> Path:
        return self.root / RETRATOS_DIRNAME

    @property
    def usuario_dir(self) -> Path:
        return pasta_do_usuario(self.root)

    @property
    def lemma_dict_path(self) -> Path:
        return self.usuario_dir / LEMMA_DICT_DIRNAME / LEMMA_DICT_FILENAME

    # Caminho do dicionário de lemas do usuário, ou None se não houver.
    def find_lemma_dict(self) -> Path | None:
        caminho = self.lemma_dict_path
        return caminho if caminho.is_file() else None

    # Retorna o caminho do corpus enviado, ou None se nenhum
    # arquivo aterrissou ainda. Aceitamos qualquer extensão dentro
    # de ``corpus/`` e retornamos o primeiro match — projetos só
    # têm um corpus por design.
    def find_corpus_file(self) -> Path | None:
        if not self.corpus_dir.exists():
            return None
        for entry in sorted(self.corpus_dir.iterdir()):
            if entry.is_file():
                return entry
        return None


# Handle de nível alto sobre o store persistente de projetos.
#
# Testes passam uma ``root`` temporária para conter efeitos de
# filesystem; código de produção usa :func:`default_workspace_root`.
class Workspace:
    def __init__(self, root: Path | None = None) -> None:
        self.root = (root or default_workspace_root()).resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    # ------------------------------------------------------------------ #
    # Membership                                                         #
    # ------------------------------------------------------------------ #

    # Resolve a pasta para um dado job id sem criá-la.
    def project_path(self, job_id: str) -> Path:
        return self.root / job_id

    # Percorre a raiz e retorna job_ids de cada projeto persistido,
    # ordenados por ``created_at`` do ``meta.json`` descendente.
    # Pastas sem um ``meta.json`` válido são silenciosamente puladas.
    def list_project_ids(self) -> list[str]:
        candidates = []
        for entry in self.root.iterdir():
            if not entry.is_dir():
                continue
            meta_path = entry / META_FILENAME
            if not meta_path.exists():
                continue
            try:
                created_at = _read_meta_field(meta_path, "created_at", "")
            except Exception:
                continue
            candidates.append((entry.name, created_at))
        candidates.sort(key=lambda t: t[1], reverse=True)
        return [job_id for job_id, _ in candidates]

    # Nomes dos projetos em disco, arquivados inclusive, menos o de ``exceto``.
    def project_names(self, exceto: str | None = None) -> list[str]:
        nomes = []
        for job_id in self.list_project_ids():
            if job_id == exceto:
                continue
            try:
                nomes.append(_read_meta_field(self.project_path(job_id) / META_FILENAME, "name", job_id))
            except Exception:
                continue
        return nomes

    # Se outro projeto já usa ``nome``, comparado por :func:`chave_de_nome`.
    def name_taken(self, nome: str, exceto: str | None = None) -> bool:
        chave = chave_de_nome(nome)
        return any(chave_de_nome(n) == chave for n in self.project_names(exceto))

    # Primeiro nome livre da sequência ``primeiro``, ``seguinte(2)``,
    # ``seguinte(3)``… Usado onde o app escolhe o nome (duplicar, importar).
    def free_name(
        self, primeiro: str, seguinte: Callable[[int], str], exceto: str | None = None
    ) -> str:
        usados = {chave_de_nome(n) for n in self.project_names(exceto)}
        nome, n = primeiro, 2
        while chave_de_nome(nome) in usados:
            nome = seguinte(n)
            n += 1
        return nome

    # Aloca uma pasta de projeto nova + escreve metadados iniciais.
    #
    # Levanta ``FileExistsError`` se a pasta já existe — os call
    # sites devem gerar um novo job_id em vez de sobrescrever.
    def create_project(
        self,
        *,
        job_id: str,
        name: str,
        state: FrontendState,
    ) -> ProjectFolder:
        folder_root = self.project_path(job_id)
        folder_root.mkdir(parents=True, exist_ok=False)
        for sub in _STANDARD_SUBDIRS:
            (folder_root / sub).mkdir(parents=True, exist_ok=True)

        now = _utcnow_iso()
        meta = {
            "job_id": job_id,
            "name": name,
            "slug": _slugify(name),
            "created_at": now,
            "updated_at": now,
            "last_accessed": now,
            "completed_stages": [],
            "schema_version": 1,
        }
        _atomic_write_json(folder_root / META_FILENAME, meta)
        # Espelha ``write_state`` e descarta ``refine`` (memória de UI
        # local do wizard — ver o comentário lá para detalhes).
        # Qualquer payload ``refine`` não-default da chamada de create
        # é silenciosamente ignorado em disco; o campo ainda parseia
        # na entrada por retrocompat.
        _atomic_write_json(
            folder_root / STATE_FILENAME,
            state.model_dump(mode="json", by_alias=True, exclude={"refine"}),
        )
        log.info("project %s created at %s", job_id, folder_root)
        return ProjectFolder(job_id=job_id, root=folder_root)

    # Copia uma pasta de projeto inteira — corpus, state, artefatos do
    # pipeline, modelo, diário de refino — sob um job_id novo.
    #
    # Ao contrário de ``create_project`` (pasta vazia) ou do import de
    # pacote (corpus + config, sem artefatos), a duplicação é uma cópia
    # bit-a-bit: o ponto é continuar de onde o original parou, então o
    # modelo treinado precisa vir junto. ``meta.json`` é reescrito para a
    # identidade nova (job_id, nome, datas); ``completed_stages`` e
    # ``topic_stats`` são preservados porque os artefatos que os
    # justificam também foram copiados. O registro de eventos (``logs/``)
    # fica para trás: o histórico é do original, a cópia começa limpa.
    def duplicate_project(self, origem: ProjectFolder, *, job_id: str, name: str) -> ProjectFolder:
        destino_root = self.project_path(job_id)
        shutil.copytree(origem.root, destino_root, ignore=_ignorar_logs_na_raiz(origem.root))

        meta: dict[str, Any] = {}
        meta_path = destino_root / META_FILENAME
        if meta_path.is_file():
            try:
                with meta_path.open(encoding="utf-8") as f:
                    meta = json.load(f)
            except (json.JSONDecodeError, OSError):
                meta = {}
        now = _utcnow_iso()
        meta.update(
            {
                "job_id": job_id,
                "name": name,
                "slug": _slugify(name),
                "created_at": now,
                "updated_at": now,
                "last_accessed": now,
                # A cópia não é um projeto "importado" — está na mesma
                # máquina, com os mesmos artefatos válidos. Limpa
                # qualquer marca que a origem tivesse.
                "imported_at": None,
            }
        )
        meta.pop("imported_from", None)
        # ``analyzed_at`` fica: a cópia traz a mesma análise. Ninguém abriu
        # a cópia ainda.
        meta.pop("opened_at", None)
        meta["size_bytes"] = folder_size_bytes(destino_root)
        _atomic_write_json(meta_path, meta)
        log.info("project %s duplicated from %s at %s", job_id, origem.job_id, destino_root)
        return ProjectFolder(job_id=job_id, root=destino_root)

    # Retorna um handle para um projeto existente, ou None se ausente.
    #
    # NÃO toca ``last_accessed`` — isso é responsabilidade do
    # JobStore, já que múltiplos hits em memória por request não
    # devem todos reescrever meta.json.
    def open_project(self, job_id: str) -> ProjectFolder | None:
        folder_root = self.project_path(job_id)
        if not folder_root.exists():
            return None
        if not (folder_root / META_FILENAME).exists():
            log.warning("Project folder %s exists but has no meta.json", job_id)
            return None
        migrate_layout(folder_root)
        return ProjectFolder(job_id=job_id, root=folder_root)

    # Remove recursivamente uma pasta de projeto. Retorna True se
    # uma pasta foi removida, False se o id era desconhecido. Falha de
    # disco (arquivo em uso no Windows) PROPAGA o ``OSError``: devolver
    # False fazia a rota responder 404, o front tirava o projeto da lista
    # como "já removido" e a pasta seguia em disco, com o nome ocupado.
    def delete_project(self, job_id: str) -> bool:
        folder_root = self.project_path(job_id)
        if not folder_root.exists():
            return False
        try:
            shutil.rmtree(folder_root, onexc=_liberar_somente_leitura)
        except OSError as exc:
            log.error("Failed to delete project %s: %s", job_id, exc)
            raise
        log.info("project %s deleted from disk", job_id)
        return True

    # ------------------------------------------------------------------ #
    # Mutações por projeto                                               #
    # ------------------------------------------------------------------ #

    # Substitui ``state.json``. Escrita atômica para que um crash
    # no meio do flush nunca deixe um arquivo escrito pela metade.
    #
    # ``state.refine`` é memória de UI local do wizard (posições de
    # sliders da Etapa 07) — nunca afeta comportamento do backend,
    # então é removido do dump persistido, inclusive quando o
    # ``state.json`` lido ainda o contém.
    def write_state(self, folder: ProjectFolder, state: FrontendState) -> None:
        _atomic_write_json(
            folder.state_path,
            state.model_dump(mode="json", by_alias=True, exclude={"refine"}),
        )
        self.touch_meta(folder, mark_updated=True)

    # Reidrata o estado do wizard a partir de ``state.json``.
    # Retorna ``None`` se o arquivo está ausente ou falha
    # validação.
    def read_state(self, folder: ProjectFolder) -> FrontendState | None:
        if not folder.state_path.exists():
            return None
        try:
            with folder.state_path.open(encoding="utf-8") as f:
                raw = json.load(f)
            return FrontendState.model_validate(raw)
        except Exception as exc:
            log.warning("Failed to read state for project %s: %s", folder.job_id, exc)
            return None

    # Read-modify-write em ``meta.json`` com as chaves fornecidas.
    #
    # Sempre incrementa ``updated_at``. Aceita ``completed_stages``,
    # ``name``, ``last_accessed``, etc. Retorna o documento mesclado.
    def write_meta(self, folder: ProjectFolder, **patch: Any) -> dict[str, Any]:
        with lock_do_arquivo(folder.meta_path):
            meta: dict[str, Any] = {}
            if folder.meta_path.exists():
                with folder.meta_path.open(encoding="utf-8") as f:
                    meta = json.load(f)
            meta.update(patch)
            meta["updated_at"] = _utcnow_iso()
            _atomic_write_json(folder.meta_path, meta)
            return meta

    # Recalcula e persiste o tamanho da pasta do projeto. Retorna o valor
    # novo para o caller cachear em memória (``session.size_bytes``) sem
    # precisar reler o disco.
    def refresh_size(self, folder: ProjectFolder) -> int:
        tamanho = folder_size_bytes(folder.root)
        self.write_meta(folder, size_bytes=tamanho)
        return tamanho

    # Retorna ``meta.json`` como dict, ou um dict vazio se ausente ou corrompido.
    def read_meta(self, folder: ProjectFolder) -> dict[str, Any]:
        if not folder.meta_path.exists():
            return {}
        try:
            with folder.meta_path.open(encoding="utf-8") as f:
                data: dict[str, Any] = json.load(f)
            return data
        except (json.JSONDecodeError, OSError):
            return {}

    # Atualiza ``last_accessed`` (e opcionalmente ``updated_at``).
    #
    # Leve o suficiente para chamar em cada hit de API que lê o
    # projeto — é assim que dirigimos o indicador "modificado há
    # 5min" na lista de projetos.
    def touch_meta(
        self,
        folder: ProjectFolder,
        *,
        mark_updated: bool = False,
        name: str | None = None,
    ) -> None:
        with lock_do_arquivo(folder.meta_path):
            meta: dict[str, Any] | None = None
            if folder.meta_path.exists():
                try:
                    with folder.meta_path.open(encoding="utf-8") as f:
                        meta = json.load(f)
                except (json.JSONDecodeError, OSError):
                    # Arquivo corrompido (escrita parcial de versão anterior) —
                    # descarta e reconstrói a partir do mínimo disponível.
                    meta = None
            if meta is None:
                # Não define name aqui — apenas o create_project ou write_meta
                # explícito deve fixar o nome. Usar job_id como fallback
                # "trancava" o UUID como nome permanente toda vez que meta.json
                # sumia por crash ou migração de versão.
                meta = {"job_id": folder.job_id, "schema_version": 1}
            # Restaura o name caso esteja ausente e o caller o conhece.
            if name is not None and name != folder.job_id:
                meta.setdefault("name", name)
            elif "name" not in meta:
                meta["name"] = folder.job_id
            now = _utcnow_iso()
            meta["last_accessed"] = now
            if mark_updated:
                meta["updated_at"] = now
            _atomic_write_json(folder.meta_path, meta)

    # Grava o dicionário de lemas do usuário no formato
    # ``{lingua: {forma: lema}}``. Um arquivo por projeto, com uma seção por
    # idioma: o corpus multilíngue precisa corrigir "genes" em português sem
    # afetar o francês, e um dicionário único não daria como expressar isso.
    # Idioma vazio de entradas é removido, para o arquivo não guardar seções
    # mortas de idiomas que saíram do corpus.
    def save_lemma_dict(self, folder: ProjectFolder, por_lingua: dict[str, dict[str, str]]) -> Path:
        destino = folder.lemma_dict_path
        destino.parent.mkdir(parents=True, exist_ok=True)
        limpo = {lingua: mapa for lingua, mapa in por_lingua.items() if mapa}
        destino.write_text(
            json.dumps(limpo, ensure_ascii=False, indent=1, sort_keys=True), encoding="utf-8"
        )
        return destino

    # Apaga o dicionário do usuário, se houver.
    def delete_lemma_dict(self, folder: ProjectFolder) -> None:
        caminho = folder.find_lemma_dict()
        if caminho is not None:
            caminho.unlink()

    # Apaga o arquivo de corpus enviado, deixando ``corpus/`` vazia. O
    # projeto volta a não ter corpus: ``find_corpus_file`` passa a dar None.
    def delete_uploaded_corpus(self, folder: ProjectFolder) -> None:
        if not folder.corpus_dir.exists():
            return
        for entry in folder.corpus_dir.iterdir():
            if entry.is_file():
                entry.unlink()

    # Faz stream do corpus enviado para ``corpus/input.<ext>``.
    #
    # Limpa qualquer arquivo de corpus anterior primeiro — projetos
    # são 1:1 com um upload, e re-enviar é o sinal do usuário de
    # começar do zero.
    def save_uploaded_corpus(
        self,
        folder: ProjectFolder,
        source_bytes_iter: Iterable[bytes],
        suffix: str,
    ) -> Path:
        if folder.corpus_dir.exists():
            for entry in folder.corpus_dir.iterdir():
                if entry.is_file():
                    entry.unlink()
        else:
            folder.corpus_dir.mkdir(parents=True, exist_ok=True)
        target = folder.corpus_dir / f"input{suffix}"
        with target.open("wb") as out:
            for chunk in source_bytes_iter:
                out.write(chunk)
        return target


# --------------------------------------------------------------------- #
# Helpers                                                               #
# --------------------------------------------------------------------- #


# Filtro do ``copytree`` que pula só a pasta ``logs/`` da raiz do projeto
# (uma subpasta homônima em outro nível é copiada normalmente).
def _ignorar_logs_na_raiz(raiz: Path):
    def _ignorar(pasta: str, nomes: list[str]) -> set[str]:
        return {LOGS_DIRNAME} & set(nomes) if Path(pasta) == raiz else set()

    return _ignorar


# Timestamp ISO-8601 com timezone — bate com o formato de wire.
def _utcnow_iso() -> str:
    return datetime.now(UTC).isoformat()


# Um lock reentrante por arquivo de destino, compartilhado por todo o
# processo. ``Workspace`` é instanciado ad-hoc (``Workspace(root=...)``) em
# vários pontos, então um lock de instância não serializaria nada: a chave
# é o caminho, não o objeto. Serve a dois propósitos — impedir que duas
# threads gravem o mesmo arquivo ao mesmo tempo (no Windows isso vira
# sharing violation, ``Errno 13``) e fechar a janela de lost update entre
# o ``json.load`` e o ``os.replace`` de um read-modify-write.
_locks_por_arquivo: dict[str, threading.RLock] = {}
_guarda_dos_locks = threading.Lock()


# Lock do arquivo ``path``, criado sob demanda. Um por projeto por arquivo:
# o dicionário cresce com a quantidade de projetos abertos, nunca com o
# número de escritas.
def lock_do_arquivo(path: Path) -> threading.RLock:
    chave = os.path.normcase(os.path.abspath(str(path)))
    with _guarda_dos_locks:
        lock = _locks_por_arquivo.get(chave)
        if lock is None:
            lock = threading.RLock()
            _locks_por_arquivo[chave] = lock
        return lock


# Escreve JSON via tempfile + rename para que leitores nunca
# vejam um arquivo escrito pela metade. Usa utf-8 +
# ensure_ascii=False para que labels em português não fiquem
# escapadas como \uXXXX. O nome do temporário é único por escrita: um
# nome fixo fazia duas threads gravando o mesmo ``meta.json`` colidirem
# no ``open`` do tmp (``Errno 13`` no Windows).
#
# ``os.replace`` no Windows pode falhar com PermissionError transitório
# quando outro processo (OneDrive, antivírus, indexador) tem o destino
# aberto por uma fração de segundo — não é um conflito real de dados,
# só timing. Poucas tentativas com backoff curto resolvem sem mascarar
# uma falha persistente (ex.: arquivo travado por edição manual).
#
# ``indent=None`` grava compacto, para arquivos que ninguém lê à mão.
def _atomic_write_json(path: Path, payload: object, *, indent: int | None = 2) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    separadores = None if indent is not None else (",", ":")
    with lock_do_arquivo(path):
        _limpar_temporarios_orfaos(path)
        tmp = path.with_name(f"{path.name}.{uuid.uuid4().hex}.tmp")
        try:
            with tmp.open("w", encoding="utf-8") as f:
                json.dump(
                    payload,
                    f,
                    ensure_ascii=False,
                    indent=indent,
                    separators=separadores,
                    default=str,
                )
            for attempt in range(5):
                try:
                    os.replace(str(tmp), str(path))
                    break
                except PermissionError:
                    if attempt == 4:
                        raise
                    time.sleep(0.05 * (attempt + 1))
        except BaseException:
            # Falha entre a escrita e o replace deixava ``.tmp`` órfãos
            # acumulando no disco. Remove best-effort e re-levanta — o
            # caller decide o que fazer com a falha real.
            with contextlib.suppress(OSError):
                tmp.unlink()
            raise


# Recolhe temporários de escritas que morreram sem passar pelo ``except``
# acima — só um kill do processo (ou queda de energia) chega nesse estado,
# já que o nome é único por escrita. A idade mínima evita disputar
# com uma escrita concorrente de outro processo sobre a mesma pasta.
def _limpar_temporarios_orfaos(path: Path, *, idade_minima_s: float = 3600.0) -> None:
    agora = time.time()
    legado = path.with_name(f"{path.name}.tmp")
    for candidato in [*path.parent.glob(f"{path.name}.*.tmp"), legado]:
        with contextlib.suppress(OSError):
            if candidato.exists() and agora - candidato.stat().st_mtime > idade_minima_s:
                candidato.unlink()


def _read_meta_field(meta_path: Path, field: str, default: str) -> str:
    with meta_path.open(encoding="utf-8") as f:
        meta = json.load(f)
    value = meta.get(field, default)
    return str(value) if value is not None else default


# Tratador de erro do ``rmtree``: no Windows, arquivo somente-leitura não
# sai sem antes perder o atributo. Tira o atributo e tenta de novo uma vez;
# qualquer outra falha (arquivo aberto por outro programa) sobe.
def _liberar_somente_leitura(funcao: Callable[[str], Any], caminho: str, exc: BaseException) -> None:
    if not isinstance(exc, PermissionError) or os.access(caminho, os.W_OK):
        raise exc
    os.chmod(caminho, 0o700)
    funcao(caminho)


# Chave de comparação de nomes de projeto: "Projeto A" e "projeto  a" são o
# mesmo nome. Sem isso, a tela de projetos mostra dois cards indistinguíveis.
def chave_de_nome(nome: str) -> str:
    return " ".join(nome.split()).casefold()


# Slug amigável ao filesystem. Usado para nomes de export
# legíveis; a pasta real do projeto é chaveada por job_id, não por
# slug, para evitar colisões quando dois projetos compartilham
# nome.
def _slugify(name: str) -> str:
    norm = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", norm).strip("-").lower()
    return slug or "projeto"


__all__ = [
    "META_FILENAME",
    "STATE_FILENAME",
    "ProjectFolder",
    "Workspace",
    "chave_de_nome",
    "default_workspace_root",
    "folder_size_bytes",
]
