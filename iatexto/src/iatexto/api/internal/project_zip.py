from __future__ import annotations
import io
import json
import shutil
import uuid
import zipfile
from datetime import UTC, datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any
from iatexto import __version__ as iatexto_version
from iatexto._logging import get_logger
from iatexto.api.internal import external_sets, masks, refine_journal
from iatexto.api.internal.coherence import ARQUIVOS_DE_COERENCIA
from iatexto.api.internal.network_layouts import (
    LAYOUTS_DIRNAME,
    arquivos_de_layout,
    escopo_valido,
)
from iatexto.api.internal.workspace import (
    ARTIFACTS_DIRNAME,
    CACHE_DIRNAME,
    CORPUS_DIRNAME,
    LEMMA_DICT_DIRNAME,
    LEMMA_DICT_FILENAME,
    META_FILENAME,
    STATE_FILENAME,
    Workspace,
    folder_size_bytes,
    pasta_do_usuario,
)
from iatexto.api.schemas import FrontendState, strip_local_paths
from iatexto.i18n import coded, tr

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

# Pacote de projeto (.zip) — o artefato para levar uma análise de uma
# máquina a outra e continuar trabalhando nela.
#
# Não confundir com o pacote de ``package_zip.py``: aquele é o pacote de
# *resultados*, para quem vai ler (viewer standalone, relatório,
# tabelas). Este é o projeto em si, para quem vai continuar analisando.
#
# É deliberadamente o formato "leve": carrega apenas o que não pode ser
# recalculado — o corpus original, a configuração do wizard, o
# dicionário de lemas do usuário, as avaliações de coerência já rodadas,
# os conjuntos de tópicos externos importados, o diário de refino e a
# disposição das redes. Os ``artifacts/`` ficam
# de fora, e é por isso
# que um projeto de 660 MB vira um zip de dezenas de MB: eles são
# reconstruídos por um ``/run`` na máquina de destino, com a mesma
# semente (``state.embed.randomSeed``, default 42) que os gerou.
#
# O que a reconstrução NÃO reproduz sozinha é o refino da Etapa 07 —
# daí o diário, reaplicado automaticamente no fim do primeiro run (ver
# ``refine_journal`` e o rabo de ``execute_run``).
#
# Formato do pacote:
#   manifest.json          versão do formato + do IATexto + procedência
#   meta.json              nome do projeto e datas da origem
#   state.json             configuração completa do wizard
#   corpus/<arquivo>       o upload original, exatamente como recebido
#   lemma_dict/user_dict.json   dicionário de lemas, quando houver
#   coerencia/*.json       snapshots de avaliação de coerência (matriz e curva)
#   refine_journal.json    o log ordenado do refino, quando houver
#   masks.json             máscaras de rótulos, quando houver
#   layouts/*.json         posições dos nós das redes, quando houver
#   topicos_externos/*.json   conjuntos de tópicos externos, quando houver
#
# O zip guarda o trabalho do analista na raiz (``masks.json``,
# ``layouts/``...) mesmo que no disco ele more em ``usuario/``: o formato
# do pacote não acompanha a arrumação das pastas.
#
# As máscaras viajam junto porque são trabalho do analista, não do
# modelo: traduzir ou recategorizar quarenta tópicos custa caro, e quem
# recebe o pacote recebe a análise inteira, não só o modelo.
#
# Os layouts valem do outro lado porque a reconstrução usa a mesma
# semente: as redes voltam com os mesmos nós e a impressão digital de
# cada layout bate. Se não bater, o layout só fica sem uso.

log = get_logger(__name__)

FORMAT_VERSION = 1
PACKAGE_KIND = "project-light"
MANIFEST_FILENAME = "manifest.json"
COERENCIA_DIRNAME = "coerencia"

# Onde os snapshots de coerência aguardam até o primeiro run terminar.
#
# Eles moram em ``retratos/``, que a reconstrução apaga ao rodar o
# stage ``model`` (os retratos morrem com o modelo). Gravados lá no
# import, sumiriam no primeiro run; ficam nesta área de espera e são
# movidos quando ele termina.
STAGING_DIRNAME = "_import"

# Teto de bytes descomprimidos aceitos num import. Um pacote leve real
# fica na casa das dezenas de MB; a folga é grande, mas finita, para que
# um zip malicioso não encha o disco do usuário.
MAX_UNCOMPRESSED_BYTES = 2 * 1024**3


class ProjectPackageError(RuntimeError):
    pass


# --------------------------------------------------------------------- #
# Export                                                                #
# --------------------------------------------------------------------- #


# Snapshots de coerência do projeto, em ``retratos/``.
def _coherence_files(folder) -> list[Path]:
    candidatos = (folder.retratos_dir / nome for nome in ARQUIVOS_DE_COERENCIA)
    return [p for p in candidatos if p.is_file()]


# Manifesto do pacote — procedência e versões, para que o import possa
# decidir o que fazer e o usuário saiba de onde o arquivo veio.
def _build_manifest(session: JobSession, conteudo: list[str]) -> dict[str, Any]:
    return {
        "format_version": FORMAT_VERSION,
        "kind": PACKAGE_KIND,
        "iatexto_version": iatexto_version,
        "exported_at": datetime.now(UTC).isoformat(),
        "source_job_id": session.job_id,
        "name": session.name,
        "completed_stages": list(session.completed_stages),
        "contents": conteudo,
        "note": (
            "Pacote leve: sem os artefatos do pipeline. Ao importar, o "
            "projeto precisa ser reconstruído (um /run completo) — o "
            "diário de refino, se houver, é reaplicado ao final."
        ),
    }


# ``state.json`` como vai no pacote: sem os caminhos locais do corpus,
# que expõem as pastas do usuário (``strip_local_paths``).
def _exportable_state_file(caminho: Path) -> str:
    estado = json.loads(caminho.read_text(encoding="utf-8"))
    return json.dumps(strip_local_paths(estado), ensure_ascii=False, indent=2)


# Empacota o projeto no formato leve e devolve os bytes do zip.
#
# Levanta ``ProjectPackageError`` quando não há corpus: sem o arquivo
# original o pacote não teria como ser reconstruído do outro lado, e um
# zip só com configuração seria uma armadilha silenciosa.
def build_project_zip(session: JobSession) -> bytes:
    folder = getattr(session, "folder", None)
    if folder is None:
        raise coded(ProjectPackageError, "projectNoFolder")
    corpus = folder.find_corpus_file()
    if corpus is None:
        raise coded(ProjectPackageError, "projectNoCorpus")

    conteudo: list[str] = []
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.write(corpus, f"{CORPUS_DIRNAME}/{corpus.name}")
        conteudo.append(f"{CORPUS_DIRNAME}/{corpus.name}")
        if folder.state_path.is_file():
            zf.writestr(STATE_FILENAME, _exportable_state_file(folder.state_path))
            conteudo.append(STATE_FILENAME)
        for origem, destino in (
            (folder.meta_path, META_FILENAME),
            (refine_journal.caminho_na_pasta(folder.root), refine_journal.JOURNAL_FILENAME),
            (pasta_do_usuario(folder.root) / masks.MASKS_FILENAME, masks.MASKS_FILENAME),
        ):
            if origem.is_file():
                zf.write(origem, destino)
                conteudo.append(destino)
        lemma = folder.find_lemma_dict()
        if lemma is not None:
            destino = f"{LEMMA_DICT_DIRNAME}/{LEMMA_DICT_FILENAME}"
            zf.write(lemma, destino)
            conteudo.append(destino)
        for snapshot in _coherence_files(folder):
            destino = f"{COERENCIA_DIRNAME}/{snapshot.name}"
            zf.write(snapshot, destino)
            conteudo.append(destino)
        for layout in arquivos_de_layout(folder.root):
            destino = f"{LAYOUTS_DIRNAME}/{layout.name}"
            zf.write(layout, destino)
            conteudo.append(destino)
        for conjunto in external_sets.arquivos(folder.root):
            destino = f"{external_sets.DIRNAME}/{conjunto.name}"
            zf.write(conjunto, destino)
            conteudo.append(destino)
        zf.writestr(
            MANIFEST_FILENAME,
            json.dumps(_build_manifest(session, conteudo), ensure_ascii=False, indent=2),
        )
    log.info("job %s: pacote de projeto montado (%s arquivos)", session.job_id, len(conteudo))
    return buffer.getvalue()


# --------------------------------------------------------------------- #
# Import                                                                #
# --------------------------------------------------------------------- #


# Decide onde, dentro da pasta do projeto novo, cada membro do zip
# aterrissa. Retorna None para tudo que não reconhecemos.
#
# Whitelist explícita em vez de ``extractall``: o destino é sempre
# construído aqui a partir do nome-base, então nenhum caminho vindo do
# arquivo pode escapar da pasta do projeto.
def _destino_do_membro(nome: str, raiz: Path) -> Path | None:
    partes = [p for p in nome.replace("\\", "/").split("/") if p not in ("", ".", "..")]
    if not partes:
        return None
    usuario = pasta_do_usuario(raiz)
    if len(partes) == 1:
        if partes[0] in (STATE_FILENAME, META_FILENAME):
            return raiz / partes[0]
        if partes[0] in (refine_journal.JOURNAL_FILENAME, masks.MASKS_FILENAME):
            return usuario / partes[0]
        return None
    if partes[0] == CORPUS_DIRNAME and len(partes) == 2:
        return raiz / CORPUS_DIRNAME / partes[1]
    if partes[0] == LEMMA_DICT_DIRNAME and len(partes) == 2:
        return usuario / LEMMA_DICT_DIRNAME / LEMMA_DICT_FILENAME
    if partes[0] == COERENCIA_DIRNAME and partes[1] in ARQUIVOS_DE_COERENCIA:
        return raiz / STAGING_DIRNAME / COERENCIA_DIRNAME / partes[1]
    if (
        partes[0] == LAYOUTS_DIRNAME
        and len(partes) == 2
        and partes[1].endswith(".json")
        and escopo_valido(partes[1][: -len(".json")])
    ):
        return usuario / LAYOUTS_DIRNAME / partes[1]
    if (
        partes[0] == external_sets.DIRNAME
        and len(partes) == 2
        and external_sets.arquivo_valido(partes[1])
    ):
        return usuario / external_sets.DIRNAME / partes[1]
    return None


# Valida o manifesto antes de tocar no disco. Um zip qualquer (ou o
# pacote de *resultados*, que é o erro fácil de cometer) para aqui.
def _ler_manifesto(zf: zipfile.ZipFile) -> dict[str, Any]:
    try:
        bruto = zf.read(MANIFEST_FILENAME)
    except KeyError:
        raise coded(ProjectPackageError, "importNoManifest") from None
    try:
        manifesto = json.loads(bruto)
    except json.JSONDecodeError as exc:
        raise coded(ProjectPackageError, "importManifestUnreadable", error=exc) from exc
    if manifesto.get("kind") != PACKAGE_KIND:
        raise coded(ProjectPackageError, "importIsResultsPackage")
    if int(manifesto.get("format_version", 0)) > FORMAT_VERSION:
        raise coded(ProjectPackageError, "importTooNew")
    return manifesto


# Chave de ``vizConfigs`` que avisa o front de que o próximo modelo pronto
# é a reconstrução do importado, não um modelo novo.
MARCA_RECONSTRUCAO = "_reconstrucao"


# Marca as configurações de visualização para sobreviverem à reconstrução.
#
# O front zera ``vizConfigs`` quando o modelo fica pronto, porque um modelo
# novo renumera tópicos e desmente as configs. Mas a reconstrução do import
# é o MESMO modelo (mesma semente, refino reaplicado pelo diário); sem a
# marca, o projeto importado perdia a config das redes, e com ela os
# layouts salvos, que dependem de a rede ter os mesmos nós.
def _marcar_reconstrucao(raiz: Path) -> None:
    caminho = raiz / STATE_FILENAME
    with caminho.open(encoding="utf-8") as f:
        state = json.load(f)
    viz = state.get("vizConfigs")
    if not isinstance(viz, dict) or not viz:
        return
    viz[MARCA_RECONSTRUCAO] = True
    caminho.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")


# Confere que o pacote trouxe uma configuração de wizard válida.
#
# Direto do arquivo, sem passar por ``Workspace.open_project``: aquele
# caminho exige ``meta.json``, e o ``meta.json`` do pacote é justamente o
# que vai ser reescrito logo em seguida.
def _validar_state(raiz: Path) -> None:
    caminho = raiz / STATE_FILENAME
    if not caminho.is_file():
        raise coded(ProjectPackageError, "importNoState")
    try:
        with caminho.open(encoding="utf-8") as f:
            FrontendState.model_validate(json.load(f))
    except Exception as exc:
        raise coded(ProjectPackageError, "importStateInvalid", error=exc) from exc


# Reescreve ``meta.json`` para a identidade do projeto novo.
#
# ``completed_stages`` volta a zero: o pacote leve não traz artefatos, e
# o ``_load_from_disk`` do store confia nesta lista antes de varrer o
# disco — deixá-la como veio da origem faria o app achar que o modelo
# está pronto e quebrar todo endpoint de resultado. O nome ganha " (2)",
# " (3)"… se outro projeto já o usa (importar o mesmo pacote duas vezes).
def _reescrever_meta(
    workspace: Workspace,
    raiz: Path,
    job_id: str,
    manifesto: dict[str, Any],
    lang: str | None = None,
) -> str:
    caminho = raiz / META_FILENAME
    meta: dict[str, Any] = {}
    if caminho.is_file():
        try:
            with caminho.open(encoding="utf-8") as f:
                meta = json.load(f)
        except (json.JSONDecodeError, OSError):
            meta = {}
    agora = datetime.now(UTC).isoformat()
    base = str(meta.get("name") or manifesto.get("name") or tr(lang, "exports:importedProject"))
    nome = workspace.free_name(base, lambda n: f"{base} ({n})", exceto=job_id)
    meta.update(
        {
            "job_id": job_id,
            "name": nome,
            "created_at": agora,
            "updated_at": agora,
            "last_accessed": agora,
            "imported_at": agora,
            "imported_from": manifesto.get("source_job_id"),
            "completed_stages": [],
            "schema_version": 1,
            # ``meta.json`` viaja dentro do pacote (é como o nome
            # sobrevive), mas ``topic_stats`` e ``size_bytes`` que vieram
            # nele descrevem a ORIGEM — um modelo que não existe aqui até
            # a reconstrução, e uma pasta que aqui não tem artefatos.
            # Carregá-los seria mostrar um projeto pronto que não está.
            "topic_stats": None,
            "size_bytes": folder_size_bytes(raiz),
            # As datas de análise e abertura também são da origem: aqui
            # nada foi analisado nem aberto ainda.
            "analyzed_at": None,
            "opened_at": None,
        }
    )
    caminho.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    return nome


# Extrai os membros reconhecidos, respeitando o teto de tamanho.
def _extrair(zf: zipfile.ZipFile, raiz: Path) -> int:
    total = 0
    escritos = 0
    for info in zf.infolist():
        if info.is_dir():
            continue
        destino = _destino_do_membro(info.filename, raiz)
        if destino is None:
            continue
        total += info.file_size
        if total > MAX_UNCOMPRESSED_BYTES:
            raise coded(ProjectPackageError, "importTooLarge")
        destino.parent.mkdir(parents=True, exist_ok=True)
        with zf.open(info) as origem, destino.open("wb") as saida:
            shutil.copyfileobj(origem, saida)
        escritos += 1
    return escritos


# Importa um pacote de projeto e devolve o job_id novo.
#
# O projeto sempre nasce com identidade própria em vez de reusar o
# ``source_job_id``: reusar colidiria se o pacote voltasse para a
# máquina de origem, transformando o import numa sobrescrita silenciosa.
def import_project_zip(
    workspace: Workspace, dados: bytes, lang: str | None = None
) -> dict[str, Any]:
    try:
        zf = zipfile.ZipFile(io.BytesIO(dados))
    except zipfile.BadZipFile as exc:
        raise coded(ProjectPackageError, "importInvalidZip", error=exc) from exc

    with zf:
        manifesto = _ler_manifesto(zf)
        job_id = uuid.uuid4().hex
        raiz = workspace.project_path(job_id)
        raiz.mkdir(parents=True, exist_ok=False)
        try:
            _extrair(zf, raiz)
            _validar_state(raiz)
            _marcar_reconstrucao(raiz)
            nome = _reescrever_meta(workspace, raiz, job_id, manifesto, lang)
        except Exception:
            shutil.rmtree(raiz, ignore_errors=True)
            raise

    for sub in (CORPUS_DIRNAME, ARTIFACTS_DIRNAME, CACHE_DIRNAME):
        (raiz / sub).mkdir(parents=True, exist_ok=True)
    refine_journal.ensure_pending(raiz)
    log.info("projeto importado como %s (origem %s)", job_id, manifesto.get("source_job_id"))
    return {
        "job_id": job_id,
        "name": nome,
        "source_job_id": manifesto.get("source_job_id"),
        "iatexto_version": manifesto.get("iatexto_version"),
        "n_refine_entries": len(refine_journal.read_raw(raiz).get("entries") or []),
    }


# --------------------------------------------------------------------- #
# Pós-reconstrução                                                      #
# --------------------------------------------------------------------- #


# Move os snapshots de coerência da área de espera para ``retratos/``,
# agora que o primeiro run (que apaga os retratos) terminou.
def restore_staged_coherence(session: JobSession) -> int:
    folder = getattr(session, "folder", None)
    if folder is None:
        return 0
    staging = folder.root / STAGING_DIRNAME / COERENCIA_DIRNAME
    if not staging.is_dir():
        return 0
    destino_raiz = folder.retratos_dir
    destino_raiz.mkdir(parents=True, exist_ok=True)
    movidos = 0
    for arquivo in staging.iterdir():
        if not arquivo.is_file():
            continue
        try:
            shutil.move(str(arquivo), str(destino_raiz / arquivo.name))
            movidos += 1
        except OSError as exc:
            log.warning("Falha ao restaurar %s para %s: %s", arquivo.name, destino_raiz, exc)
    shutil.rmtree(folder.root / STAGING_DIRNAME, ignore_errors=True)
    return movidos


__all__ = [
    "FORMAT_VERSION",
    "PACKAGE_KIND",
    "ProjectPackageError",
    "build_project_zip",
    "import_project_zip",
    "restore_staged_coherence",
]
