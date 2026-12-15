from __future__ import annotations
import hashlib
import re
from collections import Counter
from collections.abc import Iterable
from typing import Any
from iatexto._logging import get_logger
from iatexto.steps.load.normalize import coluna_da_binaria, coluna_normalizada

# Encurtamento canônico dos rótulos de metadado.
#
# O rótulo que aparece em toda a Etapa 08 é o nome da dummy que
# ``chi2.dummies_esparsas`` gera, ``"{coluna}: {valor}"`` — na tabela de
# variáveis associadas, no plano da AC, na rede tripartite, na linha de
# metadados dos textos característicos e no hover do UMAP. Valores
# categóricos longos tornam todas essas superfícies ilegíveis de uma vez.
#
# Cortar na renderização não resolve: se duas modalidades distintas
# colidirem no mesmo rótulo, ``get_dummies`` FUNDE as duas colunas e soma
# as contagens — o χ² e a AC passariam a analisar uma categoria que não
# existe. Por isso o corte acontece aqui, sobre o valor, antes das
# dummies, e a injetividade é garantida por construção.
#
# A estratégia é escalonada, do mais legível ao mais opaco:
#
#   1. corte cabeça+cauda, que preserva o fim do valor — é o que
#      distingue "Universidade Federal do Rio Grande do Sul" de
#      "Universidade Federal do Rio Grande do Norte";
#   2. em colisão, alarga a cauda do grupo colidente (mais informação
#      real, não opaca);
#   3. só então sufixo de hash determinístico (``~a3f0``);
#   4. em último caso, mantém o valor original inteiro. Rótulo feio é
#      aceitável; rótulo errado não.
#
# O mapa curto → original volta junto para que o export da base
# classificada continue gravando valores originais e o frontend consiga
# mostrar o valor completo sob demanda.

log = get_logger(__name__)

LIMITE_ROTULO = 40
# Caudas tentadas em ordem: quanto maior, mais do fim do valor sobrevive.
_CAUDAS = (12, 18, 24)
_DIGITOS_HASH = (4, 8)
_RETICENCIA = "…"
_SEPARADOR_HASH = "~"
_ESPACOS = re.compile(r"\s+")


# Normaliza um valor para virar rótulo: sem espaço nas pontas e sem
# quebra de linha no meio (uma quebra estoura o balão de hover, que é
# HTML de uma linha só).
def normalizar(valor: str) -> str:
    return _ESPACOS.sub(" ", valor).strip()


# Recua o corte da cabeça até o último espaço, para não partir palavra.
# Fatia sem espaço nenhum (palavra gigante) volta inteira.
def _recuar_ate_espaco(fatia: str) -> str:
    corte = fatia.rstrip()
    espaco = corte.rfind(" ")
    return corte[:espaco].rstrip() if espaco > 0 else corte


# Avança o início da cauda até o próximo espaço, pelo mesmo motivo.
def _avancar_ate_espaco(fatia: str) -> str:
    corte = fatia.lstrip()
    espaco = corte.find(" ")
    return corte[espaco + 1 :].lstrip() if 0 <= espaco < len(corte) - 1 else corte


# Corte cabeça+cauda dentro de ``limite`` caracteres, reticência inclusa.
def _cortar(texto: str, limite: int, cauda: int) -> str:
    if len(texto) <= limite:
        return texto
    tamanho_cabeca = limite - 1 - cauda
    if tamanho_cabeca <= 0:
        return _recuar_ate_espaco(texto[: limite - 1]) + _RETICENCIA
    cabeca = _recuar_ate_espaco(texto[:tamanho_cabeca])
    fim = _avancar_ate_espaco(texto[len(texto) - cauda :])
    return f"{cabeca}{_RETICENCIA}{fim}"


# Sufixo determinístico derivado do valor completo — estável entre
# execuções e entre projetos, ao contrário de um ordinal.
def _hash_curto(texto: str, digitos: int) -> str:
    return hashlib.blake2s(texto.encode("utf-8"), digest_size=8).hexdigest()[:digitos]


# Uma rodada de corte sobre os valores ainda sem rótulo. Devolve os que
# continuam colidindo — entre si ou com um rótulo já ocupado.
def _rodada(
    pendentes: list[str],
    curtos: dict[str, str],
    ocupados: set[str],
    limite: int,
    cauda: int,
) -> list[str]:
    candidatos = {valor: _cortar(normalizar(valor), limite, cauda) for valor in pendentes}
    frequencia = Counter(candidatos.values())
    restantes: list[str] = []
    for valor, candidato in candidatos.items():
        if frequencia[candidato] == 1 and candidato not in ocupados:
            curtos[valor] = candidato
            ocupados.add(candidato)
        else:
            restantes.append(valor)
    return restantes


# Desempate final por hash, alargando o dígito antes de desistir. Sem
# rótulo livre, devolve o valor original: nunca funde duas modalidades.
def _com_hash(valor: str, limite: int, ocupados: set[str]) -> str:
    normalizado = normalizar(valor)
    for digitos in _DIGITOS_HASH:
        base = _cortar(normalizado, limite - digitos - 1, _CAUDAS[0])
        candidato = f"{base}{_SEPARADOR_HASH}{_hash_curto(normalizado, digitos)}"
        if candidato not in ocupados:
            return candidato
    log.warning("Rótulo de metadado sem forma curta única; mantendo valor original: %r", valor)
    return valor


# Strings únicas de uma coluna, na ordem de aparição. Só texto entra:
# encurtar número ou data mudaria o dtype da coluna e o comportamento de
# quem testa ``== 0`` ou ``nunique()`` lá na frente.
def _unicos_texto(valores: Iterable[Any]) -> list[str]:
    vistos: dict[str, None] = {}
    for valor in valores:
        if isinstance(valor, str):
            vistos.setdefault(valor, None)
    return list(vistos)


# Mapa original → curto para um conjunto de valores, injetivo por
# construção. Valores dentro do limite passam intactos e não entram no
# mapa; eles ocupam o rótulo deles, então um corte nunca cai em cima.
def encurtar_valores(valores: Iterable[Any], limite: int = LIMITE_ROTULO) -> dict[str, str]:
    unicos = _unicos_texto(valores)
    ocupados = {valor.strip() for valor in unicos if len(valor) <= limite}
    curtos: dict[str, str] = {}
    pendentes = [valor for valor in unicos if len(valor) > limite]
    for cauda in _CAUDAS:
        if not pendentes:
            break
        pendentes = _rodada(pendentes, curtos, ocupados, limite, cauda)
    for valor in pendentes:
        candidato = _com_hash(valor, limite, ocupados)
        curtos[valor] = candidato
        ocupados.add(candidato)
    return {original: curto for original, curto in curtos.items() if curto != original}


# Aplica o encurtamento a um ``metadados_df`` inteiro — valores de cada
# coluna e, depois, os próprios nomes de coluna (que também entram no
# rótulo composto).
#
# Devolve ``(df, rotulos)``, com ``rotulos`` carregando só o que mudou:
# ``{"colunas": {curto: original}, "valores": {coluna: {curto: original}}}``.
def encurtar_metadados(df: Any, limite: int = LIMITE_ROTULO) -> tuple[Any, dict]:
    resultado = df
    valores: dict[str, dict[str, str]] = {}
    for coluna in list(df.columns):
        mapa = encurtar_valores(df[coluna].tolist(), limite)
        if not mapa:
            continue
        if resultado is df:
            resultado = df.copy()
        resultado[coluna] = resultado[coluna].map(
            lambda v, _m=mapa: _m.get(v, v) if isinstance(v, str) else v
        )
        valores[str(coluna)] = {curto: original for original, curto in mapa.items()}

    colunas = encurtar_valores([str(c) for c in df.columns], limite)
    if colunas:
        resultado = resultado.rename(columns=colunas)
        valores = {colunas.get(nome, nome): mapa for nome, mapa in valores.items()}

    if colunas or valores:
        log.info(
            "encurtamento de rótulos de metadado: %d coluna(s) e %d valor(es) encurtados "
            "(teto de %d caracteres)",
            len(colunas),
            sum(len(m) for m in valores.values()),
            limite,
        )
    return resultado, {
        "colunas": {curto: original for original, curto in colunas.items()},
        "valores": valores,
    }


# Desfaz o encurtamento nas colunas de metadado de um DataFrame — usado
# pelo export, onde a planilha tem de sair com os valores originais.
def restaurar_metadados(df: Any, rotulos: dict | None, colunas: Iterable[str]) -> Any:
    if not rotulos:
        return df
    mapa_valores = rotulos.get("valores") or {}
    mapa_colunas = rotulos.get("colunas") or {}
    resultado = df
    for coluna in colunas:
        mapa = mapa_valores.get(str(coluna))
        if not mapa or coluna not in resultado.columns:
            continue
        if resultado is df:
            resultado = df.copy()
        resultado[coluna] = resultado[coluna].map(
            lambda v, _m=mapa: _m.get(v, v) if isinstance(v, str) else v
        )
    renomear = {c: mapa_colunas[str(c)] for c in colunas if str(c) in mapa_colunas}
    return resultado.rename(columns=renomear) if renomear else resultado


# Rótulos que o usuário deu às variáveis na Etapa 01, por coluna ORIGINAL.
# Só entra o que difere do nome da coluna. O rótulo é camada de exibição:
# o cálculo usa sempre a coluna original, e quem mostra ao usuário (tela,
# relatório, exportações) troca o nome por este rótulo na saída. Assim
# renomear não invalida etapa nenhuma. Com duas ou mais fontes de texto, o
# rótulo de cada fonte vale para a binária dela. Uma coluna ``Texto`` que
# não é fonte foi renomeada no carregamento, e o rótulo segue para o nome
# novo (``coluna_normalizada``).
def rotulos_do_wizard(state: Any) -> dict[str, str]:
    variaveis = getattr(getattr(state, "metadata", None), "variables", None) or []
    fontes = fontes_de_texto(variaveis)
    rotulos: dict[str, str] = {}
    for v in variaveis:
        coluna = getattr(v, "column", None)
        nome = str(getattr(v, "name", None) or "").strip()
        if not coluna or not nome:
            continue
        if getattr(v, "type", None) == "texto":
            if len(fontes) < 2:
                continue
            coluna = coluna_da_binaria(str(coluna))
        else:
            coluna = coluna_normalizada(str(coluna), fontes)
        if nome != coluna:
            rotulos[str(coluna)] = nome
    return rotulos


# Colunas das variáveis marcadas como texto, na ordem da lista do wizard.
def fontes_de_texto(variaveis: list[Any]) -> list[str]:
    return [
        str(getattr(v, "column", None) or getattr(v, "name", None))
        for v in variaveis
        if getattr(v, "type", None) == "texto"
    ]


# As colunas binárias de origem que o empilhamento cria: uma por fonte de
# texto, só quando há duas ou mais (com uma seria constante).
def binarias_das_fontes(variaveis: list[Any]) -> list[str]:
    fontes = fontes_de_texto(variaveis)
    return [coluna_da_binaria(f) for f in fontes] if len(fontes) >= 2 else []


# Troca nomes de coluna original pelos rótulos da Etapa 01. Um rótulo que
# repetiria outro nome da lista fica de fora: duas colunas com o mesmo nome
# quebrariam a planilha e o corpus do IRaMuTeQ, que leem a coluna pelo nome.
def com_rotulos_do_wizard(colunas: list[str], rotulos: dict[str, str]) -> dict[str, str]:
    finais = [rotulos.get(c, c) for c in colunas]
    return {
        c: rotulos[c]
        for c in colunas
        if c in rotulos and finais.count(rotulos[c]) == 1 and rotulos[c] not in colunas
    }


__all__ = [
    "LIMITE_ROTULO",
    "binarias_das_fontes",
    "com_rotulos_do_wizard",
    "encurtar_metadados",
    "encurtar_valores",
    "fontes_de_texto",
    "normalizar",
    "restaurar_metadados",
    "rotulos_do_wizard",
]
