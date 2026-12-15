from __future__ import annotations
import json
import threading
from datetime import UTC, datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any
from iatexto._logging import get_logger
from iatexto.api.internal.workspace import _atomic_write_json, pasta_do_usuario
from iatexto.i18n import error_detail

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

# Diário de refinamento — o log ordenado das operações da Etapa 07
# aplicadas sobre o modelo de tópicos.
#
# As operações que refinam o modelo (redução de outliers, fusão,
# exclusão de tópicos e rótulos) mutam a instância BERTopic in-place e
# só sobrevivem dentro de ``artifacts/model/_modelo_instance.joblib``.
# Elas NÃO são configuração: não estão em ``state.json`` (o
# ``write_state`` do workspace descarta a seção ``refine``, que é
# memória de UI), e o ``RefineState`` da API é derivado do modelo vivo.
#
# Consequência: reprocessar o pipeline a partir do corpus + state
# devolve o modelo *inicial*, sem nada do refino. O diário fecha essa
# lacuna gravando cada operação na ordem em que foi aplicada, para que
# ela possa ser reexecutada sobre um modelo recém-reconstruído.
#
# A ordem importa, e é por isso que isto é uma lista e não um dict de
# parâmetros: rótulos pré-fusão são aplicados antes de fundir, e a
# redução de outliers pode vir antes ou depois da fusão (o próprio
# ``RefineState`` carrega a flag ``outliers_reduced_before_fusion``).
#
# Formato — ``refine_journal.json`` na raiz da pasta do projeto:
#
#     {
#       "schema_version": 1,
#       "pending_replay": false,
#       "entries": [ {"op": ..., "params": {...}, "at": "..."} ],
#       "last_replay": {"applied": 3, "total": 3, "error": null}
#     }
#
# ``pending_replay`` é deliberadamente restrito ao import de projeto:
# reexecutar o refino automaticamente depois de um ``/run`` comum seria
# errado, já que mudar parâmetros de tópicos renumera os tópicos e os
# rótulos gravados deixariam de corresponder. Por isso um re-run normal
# limpa o diário (ver ``_invalidate_from`` em ``tasks.py``).

log = get_logger(__name__)

JOURNAL_FILENAME = "refine_journal.json"
SCHEMA_VERSION = 1

# Operações aceitas no diário, na grafia usada pelos endpoints de
# ``routers/refine.py``.
OPS = (
    "outliers",
    "restore_outliers",
    "fusion",
    "fusion_manual",
    "restore_fusion",
    "labels",
    "exclude",
    "restore_excluded",
    "labels_pre_fusion",
)

# Operações que gravam o conjunto inteiro, e não uma mudança: a última de
# uma sequência seguida já reproduz o estado final sozinha.
OPS_DE_CONJUNTO = ("labels", "labels_pre_fusion")

# job_ids em replay neste instante. Durante o replay as mesmas funções
# ``apply_refine_*`` rodam, mas ``record`` precisa ficar em silêncio —
# senão cada reexecução duplicaria o diário que a originou.
_replaying: set[str] = set()
_replay_lock = threading.Lock()


# Documento vazio — a forma que ``read`` devolve quando não há arquivo.
def _empty() -> dict[str, Any]:
    return {"schema_version": SCHEMA_VERSION, "pending_replay": False, "entries": []}


# Caminho do diário, ou None em sessões de teste sem pasta em disco.
def _journal_path(session: JobSession) -> Path | None:
    folder = getattr(session, "folder", None)
    return caminho_na_pasta(folder.root) if folder is not None else None


# Caminho do diário dentro da pasta de um projeto.
def caminho_na_pasta(raiz: Path) -> Path:
    return pasta_do_usuario(raiz) / JOURNAL_FILENAME


# Lê o diário de um caminho, tolerando ausência e corrupção — um arquivo
# ilegível vira "nenhum refino registrado", não um erro na tela.
def _read_path(caminho: Path | None) -> dict[str, Any]:
    if caminho is None or not caminho.is_file():
        return _empty()
    try:
        with caminho.open(encoding="utf-8") as f:
            doc = json.load(f)
    except (json.JSONDecodeError, OSError) as exc:
        log.warning("Diário de refino ilegível em %s: %s", caminho, exc)
        return _empty()
    if not isinstance(doc, dict) or not isinstance(doc.get("entries"), list):
        return _empty()
    doc.setdefault("schema_version", SCHEMA_VERSION)
    doc.setdefault("pending_replay", False)
    return doc


# Diário de uma sessão.
def read(session: JobSession) -> dict[str, Any]:
    return _read_path(_journal_path(session))


# Diário de uma pasta de projeto — usado pelo importador, que trabalha
# antes de existir sessão.
def read_raw(raiz: Path) -> dict[str, Any]:
    return _read_path(caminho_na_pasta(raiz))


# As operações do diário em ordem, reduzidas ao que o painel lateral da
# Etapa 07 escreve numa linha: a operação e os números que a descrevem.
#
# Rótulos viajam como CONTAGEM, não como dicionário: toda resposta de
# refino carrega este resumo, e o texto dos rótulos ninguém lê ali.
# Tópicos excluídos também viajam como contagem, e esse é o motivo de
# verdade: a numeração da época da exclusão não é a de agora — o refit
# renumera — e "excluídos 3 e 7" leria como os tópicos 3 e 7 de hoje.
def summary(session: JobSession) -> list[dict[str, Any]]:
    return [_resumo_da_entrada(entrada) for entrada in read(session)["entries"]]


# Uma entrada resumida. Chave ausente no ``params`` vira ``None``: um
# diário gravado por outra versão pode não ter todos os campos, e o
# painel prefere uma linha sem número a nenhuma linha.
def _resumo_da_entrada(entrada: dict[str, Any]) -> dict[str, Any]:
    params = entrada.get("params") or {}
    op = str(entrada.get("op") or "")
    contagem = None
    if op == "exclude":
        contagem = len(params.get("topics") or [])
    elif op == "fusion_manual":
        contagem = len(params.get("groups") or [])
    elif op in ("labels", "labels_pre_fusion"):
        contagem = sum(1 for v in (params.get("labels") or {}).values() if str(v).strip())
    return {
        "op": op,
        "at": str(entrada.get("at") or ""),
        "count": contagem,
        "distance": params.get("distancia_corte"),
        "n_topics": params.get("n_topicos"),
        "min_similarity": params.get("min_similaridade"),
    }


# Escrita best-effort — o diário é auxiliar, e falhar ao gravá-lo nunca
# pode derrubar a operação de refino que o usuário acabou de pedir.
# Atômica: o diário é o que o import reaplica, e um arquivo truncado por
# um fechamento no meio da escrita seria lido como "nenhum refino".
def _write_doc(caminho: Path | None, doc: dict[str, Any]) -> None:
    if caminho is None:
        return
    try:
        _atomic_write_json(caminho, doc)
    except OSError as exc:
        log.warning("Falha ao gravar o diário de refino em %s: %s", caminho, exc)


# Registra uma operação aplicada. No-op durante o replay e para
# operações desconhecidas. Uma operação de conjunto logo depois de outra
# igual substitui a anterior: renomear dez tópicos em sequência na Etapa 08
# deixa uma linha no diário, não dez.
def record(session: JobSession, op: str, **params: Any) -> None:
    if op not in OPS:
        return
    with _replay_lock:
        if session.job_id in _replaying:
            return
    doc = read(session)
    entradas = doc["entries"]
    anterior = entradas[-1] if entradas else None
    if op in OPS_DE_CONJUNTO and isinstance(anterior, dict) and anterior.get("op") == op:
        entradas.pop()
    entradas.append({"op": op, "params": params, "at": datetime.now(UTC).isoformat()})
    doc.pop("last_replay", None)
    _write_doc(_journal_path(session), doc)
    from iatexto.api.internal.tasks import registrar_analise

    registrar_analise(session)


# Diz se o diário desta sessão está sendo reexecutado agora. Quem grava
# fora do modelo (as máscaras) consulta isto para não sobrescrever o
# estado final que veio no pacote com um passo intermediário.
def replaying(session: JobSession) -> bool:
    with _replay_lock:
        return session.job_id in _replaying


# Descarta as operações registradas mantendo o arquivo previsível.
#
# Chamado quando o stage ``model`` é invalidado: o refino descrevia um
# modelo que deixou de existir, e os números de tópico gravados não
# valem mais para o modelo que vier a seguir.
#
# Exceção: um diário marcado para replay não descreve modelo nenhum
# desta máquina — é a instrução que veio no pacote e ainda espera a
# primeira reconstrução. Apagá-lo aqui perderia o refino da origem
# silenciosamente, e é fácil cair nesse caso: basta o pacote vir de uma
# versão com um campo a mais no ``state``, que a hidratação completa com
# o default e o PATCH seguinte conta como mudança.
def clear_entries(session: JobSession) -> None:
    caminho = _journal_path(session)
    if caminho is None or not caminho.is_file():
        return
    if _read_path(caminho).get("pending_replay"):
        return
    _write_doc(caminho, _empty())


# Marca (ou desmarca) o diário para replay automático no fim do próximo
# ``execute_run``. Só o import de projeto liga isto. Aceita a raiz da
# pasta do projeto porque o importador trabalha antes de existir sessão.
def mark_pending_replay(alvo: JobSession | Path, pending: bool = True) -> None:
    caminho = caminho_na_pasta(alvo) if isinstance(alvo, Path) else _journal_path(alvo)
    if caminho is None or not caminho.is_file():
        return
    doc = _read_path(caminho)
    doc["pending_replay"] = bool(pending)
    _write_doc(caminho, doc)


# Cria (ou atualiza) o diário de uma pasta recém-importada já marcado
# para replay, preservando as entradas que vieram no pacote.
#
# Diferente de ``mark_pending_replay``, escreve mesmo quando o arquivo
# não existe: um projeto importado sem nenhum refino ainda precisa da
# marca, porque é ela que dispara a devolução dos snapshots de coerência
# no fim do primeiro run.
def ensure_pending(raiz: Path) -> None:
    caminho = caminho_na_pasta(raiz)
    doc = _read_path(caminho)
    doc["pending_replay"] = True
    _write_doc(caminho, doc)


# Chaves de dict vindas de JSON são string; as funções de refino
# esperam o número do tópico como int.
def _int_keys(mapa: Any) -> dict[int, str]:
    if not isinstance(mapa, dict):
        return {}
    saida: dict[int, str] = {}
    for chave, valor in mapa.items():
        try:
            saida[int(chave)] = str(valor)
        except (TypeError, ValueError):
            continue
    return saida


# Aplica uma entrada chamando a mesma função que o endpoint
# correspondente usa. Import lazy porque ``results`` é pesado e
# importá-lo no topo criaria ciclo com ``store``.
def _apply(session: JobSession, op: str, params: dict[str, Any]) -> None:
    from iatexto.api.internal import results

    if op == "outliers":
        results.apply_refine_outliers(session, float(params["min_similaridade"]))
    elif op == "restore_outliers":
        results.apply_refine_outliers_restore(session)
    elif op == "fusion":
        results.apply_refine_fusion(
            session,
            params.get("distancia_corte"),
            params.get("n_topicos"),
            labels_pre_fusao=_int_keys(params.get("labels_pre_fusao")),
        )
    elif op == "fusion_manual":
        results.apply_refine_fusion_manual(
            session,
            [
                ([int(t) for t in g.get("topics") or []], str(g.get("label") or ""))
                for g in params.get("groups") or []
            ],
            labels_pre_fusao=_int_keys(params.get("labels_pre_fusao")),
        )
    elif op == "restore_fusion":
        results.apply_refine_fusion_restore(session)
    elif op == "labels":
        results.apply_refine_labels(session, _int_keys(params.get("labels")))
    elif op == "exclude":
        results.apply_refine_exclude(session, [int(t) for t in params.get("topics") or []])
    elif op == "restore_excluded":
        results.apply_refine_restore_excluded(session)
    elif op == "labels_pre_fusion":
        results.apply_refine_labels_pre_fusion(session, _int_keys(params.get("labels")))


# Percorre as entradas aplicando cada uma; para na primeira falha.
#
# As operações se compõem — uma fusão que não aconteceu deixa os rótulos
# seguintes apontando para números de tópico inexistentes —, então
# seguir em frente produziria um modelo pior do que parar e avisar.
def _run_entries(session: JobSession, entries: list[Any]) -> dict[str, Any]:
    resultado: dict[str, Any] = {"applied": 0, "total": len(entries), "error": None}
    for entry in entries:
        op = entry.get("op") if isinstance(entry, dict) else None
        if op not in OPS:
            continue
        try:
            _apply(session, op, entry.get("params") or {})
        except Exception as exc:
            resultado["error"] = f"{op}: {exc}"
            resultado["error_detail"] = error_detail(exc)
            log.warning(
                "job %s: replay do diário de refino parou em %r: %s", session.job_id, op, exc
            )
            break
        resultado["applied"] += 1
    return resultado


# Reexecuta o diário inteiro sobre o modelo vivo, na ordem gravada.
#
# Retorna o resumo ``{"applied", "total", "error"}``, que fica gravado no
# diário e sobe para o ``JobInfo`` — é assim que a UI conta ao usuário
# que a reconstrução recuperou o refino, ou onde ela parou.
def replay(session: JobSession) -> dict[str, Any]:
    doc = read(session)
    entries = doc.get("entries") or []
    with _replay_lock:
        _replaying.add(session.job_id)
    try:
        resultado = _run_entries(session, entries)
    finally:
        with _replay_lock:
            _replaying.discard(session.job_id)
    doc["pending_replay"] = False
    doc["last_replay"] = resultado
    _write_doc(_journal_path(session), doc)
    log.info(
        "job %s: diário de refino reaplicado (%s/%s)",
        session.job_id,
        resultado["applied"],
        resultado["total"],
    )
    return resultado


__all__ = [
    "JOURNAL_FILENAME",
    "OPS",
    "caminho_na_pasta",
    "clear_entries",
    "ensure_pending",
    "mark_pending_replay",
    "read",
    "read_raw",
    "record",
    "replay",
    "replaying",
    "summary",
]
