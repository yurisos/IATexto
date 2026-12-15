from __future__ import annotations
from typing import TYPE_CHECKING
from iatexto._logging import get_logger
from iatexto.api.internal.coherence import (
    CURVAS,
    _aproveitamento,
    _modelo_refinado,
    caminho_na_saida,
    externos_das_fontes,
    ler_curva,
    medir_ou_reaproveitar,
    modelo_editavel,
    preparar_listas,
    rotulo_da_fonte,
)
from iatexto.api.internal.workspace import _atomic_write_json
from iatexto.api.schemas import CoherenceCurvePoint, CoherenceCurveState
from iatexto.i18n import coded_message
from iatexto.steps.model.utils.coherence import janela_efetiva

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

# Curva por N: a coerência e a diversidade de cada vocabulário ao longo do
# número de termos avaliados (Lau e Baldwin, 2016, mostram que o N muda a
# concordância das métricas com o julgamento humano).
#
# Persistência própria, separada da matriz (``CURVAS``), para que limpar
# uma não apague a outra. Mesmas regras de ciclo de vida: o escopo
# ``initial`` congela no primeiro refinamento, o ``final`` é descartado a
# cada refinamento, re-executar a modelagem apaga os dois, e excluir um
# conjunto externo tira os pontos dele.
#
# Um ponto é uma fonte sob uma métrica num N, e a chave é o N EFETIVO: a
# regra de N igual para todos os tópicos de uma medição continua
# (``listas_de_topicos`` rebaixa ao menor vocabulário), e pedir um N cujo
# efetivo já foi medido não duplica — devolve o ponto que existe, com um
# aviso; pedir um N já medido devolve a curva como está. Um N que a curva
# ainda não tem, mas que a matriz do escopo já mediu, é reaproveitado (ver
# ``medir_ou_reaproveitar``).
#
# Escores de janelas diferentes não se comparam, então cada janela tem os
# seus pontos: ``janela`` e ``pontos`` são os da última medida, e as outras
# ficam em ``outras_janelas``. Medir com outra janela troca as duas de
# lugar (``na_janela``), sem apagar nada; a tela mostra a janela escolhida.
#
# A curva mostra agregados, mas o ponto guarda o detalhe por tópico para
# que a matriz o reaproveite.

log = get_logger(__name__)


# Grava a curva. Best-effort, como a matriz.
def _gravar(session: JobSession, scope: str, estado: CoherenceCurveState) -> None:
    path = caminho_na_saida(session, CURVAS[scope])
    if path is None:
        return
    try:
        _atomic_write_json(path, estado.model_dump(mode="json", exclude={"aviso"}), indent=None)
    except OSError as exc:
        log.warning("Coherence curve persist failed: %s", exc)


# A curva com ``janela`` no lugar da última medida: os pontos dela saem de
# ``outras_janelas`` e os da janela que estava entram lá.
def na_janela(estado: CoherenceCurveState, janela: int) -> CoherenceCurveState:
    if estado.janela == janela:
        return estado
    outras = dict(estado.outras_janelas)
    if estado.pontos:
        outras[estado.janela] = estado.pontos
    pontos = outras.pop(janela, [])
    return estado.model_copy(update={"janela": janela, "pontos": pontos, "outras_janelas": outras})


# Fontes com pontos em qualquer janela, para as referências dos externos.
def _fontes(estado: CoherenceCurveState) -> list[str]:
    guardadas = [p.fonte for lista in estado.outras_janelas.values() for p in lista]
    return [p.fonte for p in estado.pontos] + guardadas


# Estado da curva de um escopo, com a leitura do modelo atual. Com
# ``janela``, os pontos dessa janela vêm em ``pontos`` (a planilha).
def read_curve(
    session: JobSession, scope: str = "initial", janela: int | None = None
) -> CoherenceCurveState:
    estado = ler_curva(session, scope)
    if janela is not None:
        estado = na_janela(estado, janela)
    modelo = session.modelo
    if modelo is not None:
        estado.current_refined = _modelo_refinado(modelo)
    return estado


# Ponto já medido com a mesma chave (fonte, métrica, N efetivo).
def _ponto_existente(
    estado: CoherenceCurveState, fonte: str, metrica: str, n_efetivo: int
) -> CoherenceCurvePoint | None:
    return next(
        (
            p
            for p in estado.pontos
            if (p.fonte, p.metrica, p.n_efetivo) == (fonte, metrica, n_efetivo)
        ),
        None,
    )


# Mede um ponto e devolve a curva atualizada. Quando o N efetivo daquela
# fonte e métrica já está na curva, devolve a curva sem medir, com o aviso
# se o N pedido foi rebaixado até ele.
def run_curve_point(
    session: JobSession,
    fonte: str,
    metrica: str,
    top_n: int,
    janela: int = 0,
    scope: str = "initial",
) -> CoherenceCurveState:
    modelo = modelo_editavel(session, scope)
    listas = preparar_listas(session, modelo, fonte, top_n)
    estado = ler_curva(session, scope)
    if estado.janela != janela:
        estado = na_janela(estado, janela)
        _gravar(session, scope, estado)
    n_efetivo = listas.top_n_efetivo
    if _ponto_existente(estado, fonte, metrica, n_efetivo):
        resposta = read_curve(session, scope)
        if n_efetivo != top_n:
            resposta.aviso = coded_message(
                "coherenceCurveSameN",
                source=rotulo_da_fonte(session, fonte),
                requested=top_n,
                effective=n_efetivo,
            )
        return resposta
    medicao = medir_ou_reaproveitar(session, scope, listas, fonte, metrica, janela, detalhe=False)
    td, irbo = medicao.diversidade()
    ponto = CoherenceCurvePoint(
        fonte=fonte,
        metrica=metrica,
        n_pedido=top_n,
        n_efetivo=n_efetivo,
        score=round(medicao.score, 4),
        td=td,
        irbo=irbo,
        janela_efetiva=janela_efetiva(metrica, janela or None),
        n_topics=medicao.n_topics,
        refined=scope != "initial" and _modelo_refinado(modelo),
        duration_s=round(medicao.duracao, 2),
        ran_at=medicao.ran_at,
        warnings=medicao.avisos,
        per_topic=medicao.pontuacoes,
        reaproveitada_de=medicao.origem,
    )
    chave = (fonte, metrica, n_efetivo)
    estado.pontos = [p for p in estado.pontos if (p.fonte, p.metrica, p.n_efetivo) != chave]
    estado.pontos.append(ponto)
    estado.pontos.sort(key=lambda p: (p.fonte, p.metrica, p.n_efetivo))
    estado.externos = externos_das_fontes(session, _fontes(estado), estado.externos)
    estado.aproveitamento = _aproveitamento(modelo)
    estado.n_documentos = len(listas.processado)
    _gravar(session, scope, estado)
    return read_curve(session, scope)


# Limpa a curva de uma janela, ou só a coluna de um N efetivo dela (o × da
# tabela). Sem ``janela``, ou quando não sobra ponto em janela nenhuma, o
# arquivo inteiro sai. Congelada não se mexe.
def clear_curve(
    session: JobSession, scope: str = "initial", n: int | None = None, janela: int | None = None
) -> CoherenceCurveState:
    modelo_editavel(session, scope)
    lido = ler_curva(session, scope)
    estado = lido if janela is None else na_janela(lido, janela)
    estado.pontos = [] if n is None else [p for p in estado.pontos if p.n_efetivo != n]
    estado = na_janela(estado, lido.janela)
    if (janela is None and n is None) or not _fontes(estado):
        path = caminho_na_saida(session, CURVAS[scope])
        if path is not None:
            path.unlink(missing_ok=True)
        return read_curve(session, scope)
    estado.externos = externos_das_fontes(session, _fontes(estado), estado.externos)
    _gravar(session, scope, estado)
    return read_curve(session, scope)


# Tira os pontos de uma fonte das duas curvas, em todas as janelas. Passa
# por cima do congelamento, como a matriz: o conjunto saiu do projeto.
def remove_curve_source(session: JobSession, fonte: str) -> None:
    for scope in CURVAS:
        estado = ler_curva(session, scope)
        if fonte not in _fontes(estado):
            continue
        estado.pontos = [p for p in estado.pontos if p.fonte != fonte]
        estado.outras_janelas = {
            janela: restantes
            for janela, lista in estado.outras_janelas.items()
            if (restantes := [p for p in lista if p.fonte != fonte])
        }
        estado.externos = [ref for ref in estado.externos if f"ext:{ref.id}" != fonte]
        _gravar(session, scope, estado)


__all__ = ["clear_curve", "read_curve", "remove_curve_source", "run_curve_point"]
