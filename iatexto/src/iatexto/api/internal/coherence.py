from __future__ import annotations
import json
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from math import isfinite
from pathlib import Path
from typing import TYPE_CHECKING, Any
from iatexto._logging import get_logger
from iatexto.api.internal import external_sets
from iatexto.api.internal.workspace import _atomic_write_json
from iatexto.api.schemas import (
    CoherenceCurvePoint,
    CoherenceCurveState,
    CoherenceExternalRef,
    CoherenceRun,
    CoherenceState,
    CoherenceTopicScore,
    OrigemDaMedicao,
)
from iatexto.i18n import coded, coded_message
from iatexto.steps.model.utils.coherence import (
    FONTES,
    ROTULOS_FONTES,
    avaliar,
    diversidade_de_topicos,
    irbo_de_topicos,
    janela_efetiva,
    listas_de_topicos,
    tokenizar_corpus,
)
from iatexto.steps.model.utils.external_topics import (
    ConjuntoLido,
    ProjecaoDoConjunto,
    TopicoProjetado,
    ler_conjunto,
)
from iatexto.topic_display import numero_de_exibicao

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

# Avaliação de coerência dos tópicos sob demanda.
#
# Cada rodada preenche uma célula de uma matriz fonte x metrica que vai
# se acumulando num snapshot em ``retratos/``, ao lado de
# ``topicos_iniciais.json``. Sobrevive a reaberturas e é descartado por
# ``_invalidate_from`` quando o modelo é re-executado.
#
# A matriz inteira vale para um único par ``top_n`` + ``janela`` —
# escores medidos sobre contagens de palavras ou janelas de contexto
# diferentes não se comparam, então mexer num dos dois recomeça a
# comparação.
#
# Dois escopos, um snapshot cada, porque respondem a perguntas
# diferentes sobre modelos diferentes:
#
# - ``initial`` (Etapa 06) — o modelo como a modelagem o produziu. O
#   primeiro refinamento da Etapa 07 CONGELA a matriz: ela fica na tela
#   como foi medida, e nenhuma rodada nova entra. É que o modelo vivo
#   deixa de ser o inicial no primeiro refinamento — o refit muta o
#   modelo in-place, via ``_refit_com_topicos_manuais`` — e medir esse
#   modelo daria o escore certo do modelo errado. Quem quiser avaliar
#   outras combinações re-executa a modelagem (o modelo inicial volta e a
#   matriz recomeça) e refina de novo.
# - ``final`` (Etapa 08) — o modelo definitivo, depois do refinamento.
#   Aqui refinar DESCARTA, porque a promessa da tela é que o número na
#   frente do usuário descreve o modelo que ele tem em mãos.
#
# Além dos três vocabulários internos, uma fonte pode ser um conjunto
# de tópicos externos importado (``ext:<id>``, registro em
# ``external_sets``): é projetado no espaço do token a cada rodada e
# medido com a mesma maquinaria. O conjunto sobrevive à re-execução da
# modelagem; as rodadas dele, não. Excluir o conjunto tira as rodadas dele
# dos dois escopos.
#
# Uma medição é determinada por escopo, fonte, métrica, N efetivo e janela,
# e as métricas são determinísticas. Por isso nada se mede duas vezes: antes
# do gensim, a matriz e a curva do escopo são consultadas por essa chave
# (``medir_ou_reaproveitar``). É seguro porque tudo que muda as listas
# medidas já apaga os arquivos (re-executar a modelagem, refinar no escopo
# final, excluir um conjunto externo).
#
# ``read_coherence(session, "final")`` é o ponto de entrada para quem
# quiser levar a matriz final para outro lugar — o relatório HTML, por
# exemplo. Devolve o estado completo sem efeito colateral algum.


log = get_logger(__name__)

# Escopo -> arquivo de snapshot na pasta do projeto.
SNAPSHOTS: dict[str, str] = {
    "initial": "coerencia_topicos.json",
    "final": "coerencia_topicos_final.json",
}

# Escopo -> arquivo da curva por N (``coherence_curve``), com
# persistência própria para que mexer numa vista não apague a outra.
CURVAS: dict[str, str] = {
    "initial": "coerencia_curva.json",
    "final": "coerencia_curva_final.json",
}

# Todos os arquivos de avaliação de coerência, para o descarte e o pacote.
ARQUIVOS_DE_COERENCIA = (*SNAPSHOTS.values(), *CURVAS.values())


# Caminho de um arquivo de avaliação em ``retratos/``: a medição descreve
# o modelo de um instante e morre com ele. ``None`` em sessão sem pasta
# de projeto.
def caminho_na_saida(session: JobSession, nome: str) -> Path | None:
    pasta = session.retratos_folder
    return Path(pasta) / nome if pasta else None


# Caminho do snapshot da matriz de um escopo.
def _snapshot_path(session: JobSession, scope: str) -> Path | None:
    return caminho_na_saida(session, SNAPSHOTS[scope])


# Rodadas que ainda passam na validação, uma a uma.
#
# Recomeçar do zero por causa de uma rodada ruim apaga da tela tudo o que
# já tinha sido medido, e foi assim que um único escore não-finito (que
# pydantic grava como ``null``) fazia a matriz inteira sumir. A célula
# ruim se perde; as outras não têm culpa.
def _runs_validas(runs: list) -> list[CoherenceRun]:
    validas = []
    for bruto in runs:
        try:
            validas.append(CoherenceRun.model_validate(bruto))
        except ValueError as exc:
            log.warning("Discarding unreadable coherence run (%s).", exc)
    return validas


# Lê o snapshot do disco, tolerando ausência e corrupção — um arquivo
# ilegível vira "ainda não avaliado", não um erro na tela; um arquivo com
# rodadas ruins perde só as rodadas ruins.
def _read_snapshot(session: JobSession, scope: str) -> CoherenceState:
    path = _snapshot_path(session, scope)
    if path is None or not path.exists():
        return CoherenceState()
    try:
        bruto = json.loads(path.read_text(encoding="utf-8"))
        bruto.pop("ranking", None)
        return CoherenceState.model_validate({**bruto, "runs": []}).model_copy(
            update={"runs": _runs_validas(bruto.get("runs") or [])}
        )
    except (OSError, AttributeError, ValueError) as exc:
        log.warning("Coherence snapshot unreadable (%s); starting over.", exc)
        return CoherenceState()


# Pontos da curva que ainda passam na validação, um a um.
def _pontos_validos(brutos: list) -> list[CoherenceCurvePoint]:
    pontos = []
    for ponto in brutos or []:
        try:
            pontos.append(CoherenceCurvePoint.model_validate(ponto))
        except ValueError as exc:
            log.warning("Discarding unreadable curve point (%s).", exc)
    return pontos


# Lê a curva por N de um escopo; ausente ou ilegível vira curva vazia, e um
# ponto ilegível se perde sozinho. Mora aqui, e não em ``coherence_curve``,
# porque a matriz também a consulta para reaproveitar medições.
def ler_curva(session: JobSession, scope: str) -> CoherenceCurveState:
    path = caminho_na_saida(session, CURVAS[scope])
    if path is None or not path.exists():
        return CoherenceCurveState()
    try:
        bruto = json.loads(path.read_text(encoding="utf-8"))
        outras = {
            int(janela): _pontos_validos(lista)
            for janela, lista in (bruto.get("outras_janelas") or {}).items()
        }
        estado = CoherenceCurveState.model_validate(
            {**bruto, "pontos": [], "outras_janelas": {}, "aviso": None}
        )
        return estado.model_copy(
            update={"pontos": _pontos_validos(bruto.get("pontos")), "outras_janelas": outras}
        )
    except (OSError, AttributeError, ValueError) as exc:
        log.warning("Coherence curve unreadable (%s); starting over.", exc)
        return CoherenceCurveState()


# Pontos que a curva guarda para uma janela: os da última janela medida ou
# os guardados em ``outras_janelas``.
def pontos_na_janela(curva: CoherenceCurveState, janela: int) -> list[CoherenceCurvePoint]:
    if curva.janela == janela:
        return curva.pontos
    return curva.outras_janelas.get(janela, [])


# Grava o snapshot. Best-effort: falhar aqui não pode derrubar uma
# avaliação que já custou o seu tempo de CPU.
def _write_snapshot(session: JobSession, scope: str, state: CoherenceState) -> None:
    path = _snapshot_path(session, scope)
    if path is None:
        return
    try:
        _atomic_write_json(path, state.model_dump(mode="json"), indent=None)
    except OSError as exc:
        log.warning("Coherence snapshot persist failed: %s", exc)


# Apaga a matriz e a curva de um escopo, ou de todos quando ``scope`` é
# ``None``.
#
# Chamado com ``"final"`` pelos endpoints de refinamento (o modelo
# definitivo mudou) e sem escopo pelo ``_invalidate_from`` (a modelagem
# foi re-executada e nenhum dos dois modelos existe mais).
def discard_coherence(session: JobSession, scope: str | None = None) -> None:
    for alvo in [scope] if scope else list(SNAPSHOTS):
        _apagar(session, SNAPSHOTS[alvo])
        _apagar(session, CURVAS[alvo])


# Apaga um arquivo de avaliação da pasta de saída, se existir.
def _apagar(session: JobSession, nome: str) -> None:
    path = caminho_na_saida(session, nome)
    if path is None or not path.exists():
        return
    try:
        path.unlink()
    except OSError as exc:
        log.warning("Failed to discard %s: %s", nome, exc)


# O modelo já sofreu alguma operação da Etapa 07?
def _modelo_refinado(modelo) -> bool:
    return bool(
        getattr(modelo, "reduziu_outliers", False)
        or getattr(modelo, "fusao_realizada", False)
        or (getattr(modelo, "rotulos_topicos_excluidos", ()) or ())
    )


# Recusa qualquer escrita na matriz da Etapa 06 depois do primeiro
# refinamento. É o congelamento: o que foi medido antes descreve o
# modelo inicial e continua na tela; o que viria depois descreveria o
# modelo refinado sob o rótulo do inicial.
def _garantir_editavel(session: JobSession, scope: str) -> None:
    modelo = session.modelo
    if scope == "initial" and modelo is not None and _modelo_refinado(modelo):
        raise coded(RuntimeError, "coherenceInitialFrozen")


# Corpus processado dos DOCUMENTOS, pelo bundle do modelo — que num
# projeto reaberto é remontado do artefato do vectorize. O ``processado``
# do Context são os segmentos, antes da retenção da Etapa 03.
def _corpus_processado(modelo):
    processado = getattr(getattr(modelo, "corpus", None), "processado", None)
    if processado is None:
        raise coded(RuntimeError, "processedCorpusReopen")
    return processado


# Vocabulário de tópicos de uma fonte interna. χ² é calculado sob
# demanda — ``Chi2_IATexto`` persiste as tabelas em Parquet, então só a
# primeira rodada paga esse custo.
def _topicos_internos(modelo, fonte: str) -> dict:
    if fonte == "chi2" and getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()
    topicos = getattr(modelo, FONTES[fonte], None)
    if not topicos:
        raise coded(RuntimeError, "coherenceSourceUnavailable", source=fonte)
    return topicos


# Conjunto externo salvo, projetado agora no espaço do token do corpus.
def _projecao_externa(
    session: JobSession, modelo, ext_id: str, processado
) -> ProjecaoDoConjunto:
    dados = external_sets.ler(session.folder.root, ext_id)
    vocabulario = external_sets.vocabulario_do_corpus(processado, modelo)
    return external_sets.projetar_no_projeto(session, external_sets.topicos(dados), vocabulario)


# Vocabulário de tópicos da fonte pedida, no formato ``{n: [(token, peso)]}``,
# e a projeção quando a fonte é um conjunto externo.
def _topicos_da_fonte(
    session: JobSession, modelo, fonte: str, processado
) -> tuple[dict, ProjecaoDoConjunto | None]:
    ext_id = external_sets.id_da_fonte(fonte)
    if ext_id is None:
        return _topicos_internos(modelo, fonte), None
    projecao = _projecao_externa(session, modelo, ext_id, processado)
    return projecao.como_fonte(), projecao


# Rótulo de um tópico no detalhe da avaliação: o número seguido das
# palavras que ESTA rodada mediu.
#
# Deliberadamente diferente do rótulo automático que a prévia da etapa
# mostra — aquele vem sempre do N-TF-IDF, e usá-lo aqui esconderia
# justamente o que a tela quer expor: qual vocabulário foi avaliado e
# com que palavras. Trocar de vocabulário passa a trocar os rótulos.
#
# Sem o número do tópico: ele viaja no campo ``n`` e quem exibe a linha o
# formata na numeração do usuário — embuti-lo aqui vazaria o índice
# interno, base 0, ao lado do número já formatado.
def _rotulo_avaliado(palavras: list[str]) -> str:
    return " - ".join(palavras)


# Estado completo da seção: as rodadas acumuladas e se o modelo já foi
# refinado — é comparando ``current_refined`` com o ``refined`` de cada
# rodada que a tela sabe se os escores ainda descrevem o modelo que está
# na tela.
#
# Não há escore agregado entre métricas: as quatro têm escalas e sinais
# diferentes, e a tela compara cada coluna com o melhor dela.
def read_coherence(session: JobSession, scope: str = "initial") -> CoherenceState:
    state = _read_snapshot(session, scope)
    modelo = session.modelo
    if modelo is not None:
        state.current_refined = _modelo_refinado(modelo)
    return state


# Aviso sobre os n-gramas das listas avaliadas, quando há algum.
#
# A coerência mede coocorrência entre tokens do corpus tokenizado por
# ESPAÇO (``tokenizar_corpus``), onde um termo de duas ou mais palavras
# não existe. O gensim não reclama e não devolve NaN: ele simplesmente
# DESCARTA a palavra desconhecida e pontua o tópico com as que sobraram.
# O escore sai com cara de normal, e a rodada anuncia um ``top n`` que
# aquele tópico não teve — medido: um tópico de 3 palavras com um bigrama
# entre elas pontua 0,71 em c_v contra 1,00, por ter sido avaliado sobre 2.
#
# Daí o aviso existir mesmo quando nenhum tópico foi descartado: o problema
# aqui não é o tópico sumir da média, é ele entrar na média medido por menos
# palavras do que a tela diz.
def _avisos_de_ngramas(listas: list[list[str]], top_n_efetivo: int) -> list[dict]:
    termos = sorted({str(p) for lista in listas for p in lista if " " in str(p)})
    if not termos:
        return []
    afetados = sum(1 for lista in listas if any(" " in str(p) for p in lista))
    exemplos = ", ".join(f"'{termo}'" for termo in termos[:3])
    codigo = "coherenceNgramsMore" if len(termos) > 3 else "coherenceNgrams"
    return [
        coded_message(
            codigo, count=len(termos), examples=exemplos, affected=afetados, topN=top_n_efetivo
        )
    ]


# Tópicos que o gensim de fato conseguiu medir, com a média dos escores
# deles.
#
# Um escore não-finito escapando daqui é fatal, e não de forma óbvia:
# pydantic serializa NaN e ±inf como ``null``, o snapshot volta do disco
# sem passar na validação e ``_read_snapshot`` recomeça do zero — a
# matriz INTEIRA some da tela, inclusive as células que tinham dado
# certo. Filtrar aqui é o que garante que isso não chegue ao arquivo.
#
# A média dos finitos é a mesma coisa que o escore global do gensim
# quando nada é descartado (ele também é a média dos por-tópico), então
# recalcular não muda o número em rodada nenhuma que já funcionava.
def _topicos_medidos(
    numeros: list[int], listas: list[list[str]], por_topico: list[float]
) -> tuple[float, list[tuple[int, list[str], float]]]:
    medidos = [
        (n, palavras, valor)
        for n, palavras, valor in zip(numeros, listas, por_topico, strict=False)
        if isfinite(valor)
    ]
    if not medidos:
        raise coded(RuntimeError, "coherenceNothingMeasured")
    return sum(valor for *_, valor in medidos) / len(medidos), medidos


# As listas de uma medição, antes do gensim: o que a fonte entrega cortado
# no ``top_n`` efetivo, os números dos tópicos e os avisos até aqui.
@dataclass
class Listas:
    processado: Any
    projecao: ProjecaoDoConjunto | None
    listas: list[list[str]]
    numeros: list[int]
    top_n_efetivo: int
    avisos: list[dict]


# Uma medição completa: as listas, o escore e o detalhe por tópico. Numa
# medição reaproveitada, ``duracao`` e ``ran_at`` são os da original e
# ``origem`` diz de onde ela veio.
@dataclass
class Medicao:
    listas: Listas
    score: float
    pontuacoes: list[CoherenceTopicScore] | None
    n_topics: int
    avisos: list[dict]
    duracao: float
    ran_at: str
    origem: OrigemDaMedicao | None = None

    # Diversidade das listas medidas: TD e IRBO, que não dependem da métrica.
    def diversidade(self) -> tuple[float, float | None]:
        lt = self.listas
        return (
            round(diversidade_de_topicos(lt.listas, lt.top_n_efetivo), 4),
            _arredondado(irbo_de_topicos(lt.listas, lt.top_n_efetivo)),
        )


# Modelo vivo de uma medição, já conferido contra o congelamento.
def modelo_editavel(session: JobSession, scope: str):
    modelo = session.modelo
    if modelo is None:
        raise coded(RuntimeError, "coherenceNoModel")
    _garantir_editavel(session, scope)
    return modelo


# Listas da fonte cortadas no ``top_n`` efetivo. Barato (sem gensim): a
# curva usa isto para saber o N efetivo antes de decidir se mede.
def preparar_listas(session: JobSession, modelo, fonte: str, top_n: int) -> Listas:
    processado = _corpus_processado(modelo)
    topicos, projecao = _topicos_da_fonte(session, modelo, fonte, processado)
    exibir = int if projecao is not None else numero_de_exibicao
    listas, numeros, top_n_efetivo, avisos = listas_de_topicos(topicos, top_n, exibir)
    if projecao is not None:
        avisos[:0] = projecao.avisos
    return Listas(processado, projecao, listas, numeros, top_n_efetivo, avisos)


# Avisos de uma medição: os das listas, os de n-gramas e o de tópicos que
# ficaram sem escore. Dependem só das listas e de quantos tópicos entraram,
# então valem igual para uma medição reaproveitada.
def _avisos_da_medicao(lt: Listas, n_medidos: int) -> list[dict]:
    avisos = [*lt.avisos, *_avisos_de_ngramas(lt.listas, lt.top_n_efetivo)]
    if n_medidos < len(lt.numeros):
        avisos.append(coded_message("coherenceSomeNotMeasured", count=len(lt.numeros) - n_medidos))
    return avisos


# Mede as listas sob uma métrica.
def medir(lt: Listas, metrica: str, janela: int) -> Medicao:
    textos = tokenizar_corpus(lt.processado)
    inicio = time.perf_counter()
    _, por_topico = avaliar(textos, lt.listas, metrica, lt.top_n_efetivo, janela or None)
    duracao = time.perf_counter() - inicio
    score, medidos = _topicos_medidos(lt.numeros, lt.listas, por_topico)
    return Medicao(
        listas=lt,
        score=score,
        pontuacoes=_pontuacoes(medidos, lt.projecao),
        n_topics=len(medidos),
        avisos=_avisos_da_medicao(lt, len(medidos)),
        duracao=duracao,
        ran_at=datetime.now(UTC).isoformat(),
    )


# Medição já gravada no escopo com a chave (fonte, métrica, N efetivo,
# janela), na matriz ou na curva. ``detalhe`` exige o detalhe por tópico,
# que a célula da matriz mostra e o ponto antigo da curva não tem.
def _guardada(
    session: JobSession,
    scope: str,
    chave: tuple[str, str, int],
    janela: int,
    detalhe: bool,
) -> tuple[CoherenceRun | CoherenceCurvePoint, OrigemDaMedicao] | None:
    matriz = _read_snapshot(session, scope)
    if matriz.janela == janela:
        for run in matriz.runs:
            mesma = (run.fonte, run.metrica, run.top_n_efetivo) == chave
            if mesma and run.per_topic and _ainda_vale(run, scope):
                return run, "matriz"
    for ponto in pontos_na_janela(ler_curva(session, scope), janela):
        mesma = (ponto.fonte, ponto.metrica, ponto.n_efetivo) == chave
        completo = ponto.per_topic is not None or not detalhe
        if mesma and completo and _ainda_vale(ponto, scope):
            return ponto, "curva"
    return None


# Mede as listas, ou reaproveita a medição de mesma chave que a matriz ou a
# curva do escopo já têm. Os avisos são refeitos sobre as listas de agora.
def medir_ou_reaproveitar(
    session: JobSession,
    scope: str,
    lt: Listas,
    fonte: str,
    metrica: str,
    janela: int,
    detalhe: bool,
) -> Medicao:
    chave = (fonte, metrica, lt.top_n_efetivo)
    achada = _guardada(session, scope, chave, janela, detalhe)
    if achada is None:
        return medir(lt, metrica, janela)
    guardada, origem = achada
    return Medicao(
        listas=lt,
        score=guardada.score,
        pontuacoes=guardada.per_topic,
        n_topics=guardada.n_topics,
        avisos=_avisos_da_medicao(lt, guardada.n_topics),
        duracao=guardada.duration_s,
        ran_at=guardada.ran_at,
        origem=origem,
    )


# Medição gravada que ainda descreve o modelo do escopo. No ``initial``, uma
# com ``refined`` verdadeiro veio de antes do congelamento e a tela pede
# para refazê-la: não serve para reaproveitar.
def _ainda_vale(item: CoherenceRun | CoherenceCurvePoint, scope: str) -> bool:
    return not (scope == "initial" and item.refined)


# Célula já avaliada na matriz atual (mesmo ``top_n`` e mesma janela).
def _celula_existente(state: CoherenceState, scope: str, fonte: str, metrica: str) -> bool:
    return any(
        r.fonte == fonte and r.metrica == metrica and _ainda_vale(r, scope) for r in state.runs
    )


# Roda uma célula da matriz e devolve o estado atualizado.
#
# Trocar o ``top_n`` ou a ``janela`` zera as rodadas anteriores. Uma célula
# já avaliada volta como está, e uma medição de mesma chave que a matriz
# anterior ou a curva tenham é reaproveitada em vez de medida.
def run_coherence(
    session: JobSession,
    fonte: str,
    metrica: str,
    top_n: int,
    janela: int = 0,
    scope: str = "initial",
) -> CoherenceState:
    modelo = modelo_editavel(session, scope)
    state = _read_snapshot(session, scope)
    mesma_matriz = state.top_n == top_n and state.janela == janela
    if mesma_matriz and _celula_existente(state, scope, fonte, metrica):
        return read_coherence(session, scope)
    listas = preparar_listas(session, modelo, fonte, top_n)
    medicao = medir_ou_reaproveitar(session, scope, listas, fonte, metrica, janela, detalhe=True)
    td, irbo = medicao.diversidade()
    run = CoherenceRun(
        fonte=fonte,
        metrica=metrica,
        score=round(medicao.score, 4),
        diversity=td,
        irbo=irbo,
        top_n_efetivo=listas.top_n_efetivo,
        janela_efetiva=janela_efetiva(metrica, janela or None),
        n_topics=medicao.n_topics,
        refined=scope != "initial" and _modelo_refinado(modelo),
        duration_s=round(medicao.duracao, 2),
        ran_at=medicao.ran_at,
        warnings=medicao.avisos,
        per_topic=medicao.pontuacoes or [],
        reaproveitada_de=medicao.origem,
    )
    processado = listas.processado

    if not mesma_matriz:
        state = CoherenceState(top_n=top_n, janela=janela)
    state.runs = [r for r in state.runs if not (r.fonte == fonte and r.metrica == metrica)]
    state.runs.append(run)
    state.runs.sort(key=lambda r: (r.fonte, r.metrica))
    state.externos = _externos_das_rodadas(session, state)
    state.aproveitamento = _aproveitamento(modelo)
    state.n_documentos = len(processado)
    _write_snapshot(session, scope, state)
    return read_coherence(session, scope)


# Valor arredondado em 4 casas, ou ``None``.
def _arredondado(valor: float | None) -> float | None:
    return None if valor is None else round(valor, 4)


# Porcentagem de documentos classificados do modelo medido; ``None`` quando
# o modelo não a tem.
def _aproveitamento(modelo) -> float | None:
    valor = getattr(modelo, "docs_classificados_porcentagem", None)
    try:
        return None if valor is None else round(float(valor), 2)
    except (TypeError, ValueError):
        return None


# Detalhe por tópico de uma rodada. Numa fonte externa vêm junto o rótulo
# do arquivo e os termos originais que não entraram na medição, para a
# tela riscá-los.
def _pontuacoes(
    medidos: list[tuple[int, list[str], float]], projecao: ProjecaoDoConjunto | None
) -> list[CoherenceTopicScore]:
    externos: dict[int, TopicoProjetado] = (
        {t.n: t for t in projecao.topicos} if projecao is not None else {}
    )
    pontuacoes = []
    for n, palavras, valor in medidos:
        topico = externos.get(n)
        pontuacoes.append(
            CoherenceTopicScore(
                n=n,
                label=_rotulo_avaliado(palavras),
                score=round(valor, 4),
                rotulo_externo=topico.rotulo if topico else None,
                fora=[t.original for t in topico.termos if t.status != "ok"] if topico else [],
            )
        )
    return pontuacoes


# Conjuntos externos que aparecem nas rodadas da matriz.
def _externos_das_rodadas(session: JobSession, state: CoherenceState) -> list[CoherenceExternalRef]:
    return externos_das_fontes(session, [r.fonte for r in state.runs], state.externos)


# Referências dos conjuntos externos entre ``fontes``, com nome e
# aproveitamento lidos do registro. Um que já não se deixa ler conserva a
# referência ``anterior``.
def externos_das_fontes(
    session: JobSession, fontes: list[str], anteriores_: list[CoherenceExternalRef]
) -> list[CoherenceExternalRef]:
    anteriores = {ref.id: ref for ref in anteriores_}
    ids = sorted({i for f in fontes if (i := external_sets.id_da_fonte(f))})
    refs = []
    for ext_id in ids:
        try:
            dados = external_sets.ler(session.folder.root, ext_id)
        except KeyError:
            if ext_id in anteriores:
                refs.append(anteriores[ext_id])
            continue
        refs.append(
            CoherenceExternalRef(
                id=ext_id, nome=dados["nome"], aproveitamento=dados.get("aproveitamento")
            )
        )
    return refs


# Descarta a matriz acumulada de um escopo a pedido do usuário (a curva
# fica: tem o seu próprio "Limpar"). Congelada não se apaga: sem o modelo
# inicial vivo não há como remedi-la.
def clear_coherence(session: JobSession, scope: str = "initial") -> CoherenceState:
    _garantir_editavel(session, scope)
    _apagar(session, SNAPSHOTS[scope])
    return read_coherence(session, scope)


# Tira de um escopo as rodadas de uma fonte. Passa por cima do
# congelamento de propósito: o conjunto saiu do projeto, e a matriz
# congelada não pode apontar para o que não existe mais.
def _remover_fonte(session: JobSession, scope: str, fonte: str) -> None:
    state = _read_snapshot(session, scope)
    restantes = [r for r in state.runs if r.fonte != fonte]
    if len(restantes) == len(state.runs):
        return
    state.runs = restantes
    state.externos = [ref for ref in state.externos if external_sets.fonte_do_id(ref.id) != fonte]
    _write_snapshot(session, scope, state)


# Tabela da prévia de uma projeção, no formato de ``ExternalSetPreview``.
def _previa(
    projecao: ProjecaoDoConjunto, formato: str, arquivo: str, nome: str
) -> dict[str, Any]:
    return {
        "formato": formato,
        "arquivo": arquivo,
        "nome_sugerido": nome,
        "cobertura": round(projecao.cobertura, 4),
        "avisos": projecao.avisos,
        "topicos": [
            {
                "n": t.n,
                "rotulo": t.rotulo,
                "termos": [
                    {"original": p.original, "token": p.token, "status": p.status}
                    for p in t.termos
                ],
                "cobertura": round(t.cobertura, 4),
            }
            for t in projecao.topicos
        ],
    }


# Vocabulário do corpus do modelo vivo, para projetar.
def _vocabulario(session: JobSession) -> set[str]:
    modelo = session.modelo
    if modelo is None:
        raise coded(RuntimeError, "coherenceNoModel")
    return external_sets.vocabulario_do_corpus(_corpus_processado(modelo), modelo)


# Lê um arquivo e devolve o conjunto com a projeção, sem gravar nada.
def _ler_e_projetar(
    session: JobSession, conteudo: bytes, arquivo: str, formato: str | None
) -> tuple[ConjuntoLido, ProjecaoDoConjunto]:
    conjunto = ler_conjunto(conteudo, arquivo, formato)
    projecao = external_sets.projetar_no_projeto(session, conjunto.topicos, _vocabulario(session))
    return conjunto, projecao


# Prévia de um arquivo antes de importar: formato detectado (ou o
# corrigido), tópicos projetados, cobertura e avisos.
def preview_external(
    session: JobSession, conteudo: bytes, arquivo: str, formato: str | None = None
) -> dict[str, Any]:
    conjunto, projecao = _ler_e_projetar(session, conteudo, arquivo, formato)
    nome = external_sets.nome_sugerido(conjunto.formato, arquivo)
    return _previa(projecao, conjunto.formato, arquivo, nome)


# Importa um arquivo: lê, confere que projeta e grava o registro. Devolve
# o resumo, com a cobertura de agora.
def import_external(
    session: JobSession,
    conteudo: bytes,
    arquivo: str,
    *,
    nome: str | None,
    formato: str | None = None,
    aproveitamento: float | None = None,
) -> dict[str, Any]:
    conjunto, projecao = _ler_e_projetar(session, conteudo, arquivo, formato)
    dados = external_sets.gravar(
        session.folder.root, conjunto, nome=nome, arquivo=arquivo, aproveitamento=aproveitamento
    )
    return external_sets.resumo(dados, projecao.cobertura)


# Cobertura de agora de um conjunto salvo; ``None`` quando não há modelo
# ou pré-processador para projetar.
def _cobertura_atual(session: JobSession, dados: dict[str, Any]) -> float | None:
    try:
        topicos = external_sets.topicos(dados)
        projecao = external_sets.projetar_no_projeto(session, topicos, _vocabulario(session))
    except RuntimeError:
        return None
    return projecao.cobertura


# Resumos de todos os conjuntos do projeto.
def list_external(session: JobSession) -> list[dict[str, Any]]:
    return [
        external_sets.resumo(dados, _cobertura_atual(session, dados))
        for dados in external_sets.listar(session.folder.root)
    ]


# Prévia de um conjunto salvo, com a projeção recalculada agora (o
# "Gerenciar" da tela).
def get_external(session: JobSession, ext_id: str) -> dict[str, Any]:
    dados = external_sets.ler(session.folder.root, ext_id)
    topicos = external_sets.topicos(dados)
    projecao = external_sets.projetar_no_projeto(session, topicos, _vocabulario(session))
    return {
        **_previa(projecao, dados["formato"], dados.get("arquivo") or "", dados["nome"]),
        "conjunto": external_sets.resumo(dados, projecao.cobertura),
    }


# Apaga um conjunto e as rodadas dele nos dois escopos. Devolve o registro
# apagado, para o evento do projeto levar o nome.
def delete_external(session: JobSession, ext_id: str) -> dict[str, Any]:
    dados = external_sets.apagar(session.folder.root, ext_id)
    for scope in SNAPSHOTS:
        _remover_fonte(session, scope, external_sets.fonte_do_id(ext_id))
    return dados


# Nome de exibição de uma fonte em texto para quem lê: o rótulo com a
# origem dos internos, o nome do conjunto dos externos.
def rotulo_da_fonte(session: JobSession, fonte: str) -> str:
    if fonte in ROTULOS_FONTES:
        return ROTULOS_FONTES[fonte]
    return source_name(session, fonte)


# Nome de exibição de uma fonte para o registro do projeto: o do conjunto
# quando é externo, o identificador quando é interno.
def source_name(session: JobSession, fonte: str) -> str:
    ext_id = external_sets.id_da_fonte(fonte)
    if ext_id is None:
        return fonte
    try:
        return external_sets.ler(session.folder.root, ext_id)["nome"]
    except KeyError:
        return fonte


__all__ = [
    "ARQUIVOS_DE_COERENCIA",
    "CURVAS",
    "SNAPSHOTS",
    "Listas",
    "Medicao",
    "caminho_na_saida",
    "clear_coherence",
    "delete_external",
    "discard_coherence",
    "externos_das_fontes",
    "get_external",
    "import_external",
    "ler_curva",
    "list_external",
    "medir",
    "medir_ou_reaproveitar",
    "modelo_editavel",
    "pontos_na_janela",
    "preparar_listas",
    "preview_external",
    "read_coherence",
    "rotulo_da_fonte",
    "run_coherence",
    "source_name",
]
