from __future__ import annotations
from typing import Any, NamedTuple
import pandas as pd
from iatexto.api.internal import masks
from iatexto.api.internal.corpus_texts import _colunas_de_metadados, _variavel_do_rotulo
from iatexto.api.internal.metadata_labels import rotulos_do_wizard
from iatexto.api.internal.results import _require_iatexto
from iatexto.api.internal.store import JobSession
from iatexto.api.schemas import (
    MetadataLabelExcluded,
    MetadataLabelsResult,
    MetadataLabelValue,
    MetadataLabelVariable,
)
from iatexto.i18n import coded
from iatexto.steps.model.utils.chi2 import rotulo_da_categoria

# metadata_inventory.py — o inventário de rótulos de metadado que o editor
# de máscara da Etapa 07 edita e que o front usa para resolver a máscara na
# renderização da Etapa 08.
#
# Existe porque a chave da máscara de metadado é o par ``(coluna, valor
# ORIGINAL)`` e o mapa curto → original de ``metadata_labels`` nunca saía
# do backend: o único consumidor era o export. Sem esse mapa o front recebe
# o rótulo curto composto e não tem como fazer o lookup.
#
# O que o módulo devolve é a lista já separada — coluna, modalidade e valor
# original prontos —, e não o mapa cru. A separação de ``"coluna: valor"``
# tem uma sutileza (metadado booleano entra no χ² SEM sufixo de modalidade)
# e já está resolvida e testada em ``chi2.separar_rotulo``. Repeti-la no
# front seria manter duas implementações da mesma regra.
#
# Duas listas, porque uma modalidade chega à tela por dois caminhos
# diferentes (o texto é o mesmo, ``Coluna: valor``):
#
#     analysis     a dummy ``Coluna: valor`` que o χ² testa — tabela de
#                  variáveis associadas, plano da AC, rede tripartite e a
#                  parte em negrito da linha de metadados
#     descriptive  o ``Coluna: valor`` das colunas tipadas descritivas na
#                  Etapa 01 — linha de metadados, aba "Corpus", hover do UMAP
#
# O que não entra em nenhuma das duas não vira entrada editável: uma
# variável constante, uma de cardinalidade absurda e uma modalidade abaixo
# do piso de ocorrências não aparecem em superfície NENHUMA dos resultados,
# então um rótulo para elas não mudaria nada na tela. Elas saem em
# ``excluded`` (e em ``rare``) como diagnóstico — dois desses motivos o
# usuário resolve retipando a variável na Etapa 01, e uma variável de
# cardinalidade absurda listada ali é, quase sempre, um identificador que
# ficou tipado errado.

# Teto de modalidades listadas por variável descritiva. Uma descritiva pode
# ter quase um valor distinto por documento — é justamente por isso que ela
# não vira dummy —, e uma lista de vinte mil campos não é editor. O corte
# vem com ``total`` e ``truncated`` ao lado: lista cortada em silêncio seria
# pior que lista nenhuma.
MAX_VALORES_DESCRITIVOS = 1000

# Prefixo da chave de máscara do nome da variável.
PREFIXO_VARIAVEL = "*"

# As formas que ``chi2.dummies_esparsas`` lê como verdadeiro.
VALORES_VERDADEIROS = ("True", "1")


# Mapa coluna curta → coluna original, com identidade para o que não foi
# encurtado (``metadados_rotulos`` só guarda o que mudou).
def _colunas_originais(rotulos: dict | None) -> dict[str, str]:
    return dict((rotulos or {}).get("colunas") or {})


# Mapa valor curto → valor original de uma coluna, pela mesma regra.
def _valores_originais(rotulos: dict | None, coluna: str) -> dict[str, str]:
    return dict(((rotulos or {}).get("valores") or {}).get(coluna) or {})


# Chave da máscara de uma MODALIDADE: sempre pelos nomes ORIGINAIS,
# separados por "|".
def _chave(coluna_original: str, valor_original: str) -> str:
    return f"{coluna_original}|{valor_original}"


# Chave da máscara do NOME da variável, que é uma entrada própria: trocar
# "Gênero" por "Gender" não é trocar modalidade nenhuma.
#
# O prefixo "*" a mantém fora do espaço das modalidades sem precisar de
# migração: toda chave de modalidade tem o separador "|", e esta nunca
# tem. É o mesmo "*" que a tabela de variáveis associadas já usa para
# marcar o que é metadado.
def _chave_da_variavel(coluna_original: str) -> str:
    return f"{PREFIXO_VARIAVEL}{coluna_original}"


# A face verdadeira de uma coluna booleana. O χ² testa a coluna inteira,
# sem sufixo de modalidade (ver ``chi2.dummies_esparsas``), e o que ela
# mede é o lado verdadeiro — mostrar "True" ou "1" na tela diz qual face
# está sendo nomeada, que um campo escrito "(booleana)" não dizia.
def _face_verdadeira(distintos: list[str]) -> str:
    for valor in distintos:
        if valor in VALORES_VERDADEIROS:
            return valor
    return "True"


# As modalidades que o χ² testa, agrupadas por variável, na forma exata em
# que chegam aos payloads. Sai de ``_get_metadados_dummies_e_rotulos`` sem
# recorte de linhas — a mesma chamada que monta a linha de metadados dos
# documentos —, então os rótulos batem caractere a caractere com o que o
# front recebe. Cada dummy vem com o N de documentos dela, que a seleção
# de categorias dos gráficos mostra e usa para ordenar.
def _dummies_por_variavel(modelo, colunas: list[str]) -> dict[str, list[tuple[str, str, int]]]:
    chi2_obj = getattr(modelo, "chi2", None)
    if chi2_obj is None:
        return {}
    matriz, rotulos = chi2_obj._get_metadados_dummies_e_rotulos()
    contagens = matriz.getnnz(axis=0)
    por_variavel: dict[str, list[tuple[str, str, int]]] = {}
    for rotulo, n in zip(rotulos, contagens, strict=True):
        nome, valor = _variavel_do_rotulo(str(rotulo), colunas)
        if nome:
            por_variavel.setdefault(nome, []).append((str(rotulo), valor, int(n)))
    return por_variavel


# Valores distintos de uma coluna, na ordem de aparição e já como texto.
# Vazio e ausente ficam de fora pelo mesmo critério da linha de metadados,
# que os pula.
def _valores_distintos(serie: Any) -> list[str]:
    vistos: dict[str, None] = {}
    for valor in serie.tolist():
        if pd.isna(valor):
            continue
        texto = str(valor).strip()
        if texto:
            vistos.setdefault(texto, None)
    return list(vistos)


# Modalidades da coluna que não viraram dummy: o piso de ocorrências as
# levou, e elas ficam fora do χ² e dos gráficos (a linha do documento ainda
# as mostra). A booleana não conta — ela entra no χ² com o nome puro da
# variável (valor vazio), e as duas faces dela estão nessa dummy única.
def _raras(dummies: list[tuple[str, str, int]], distintos: list[str]) -> int:
    presentes = {valor for _, valor, _ in dummies}
    return 0 if presentes == {""} else len(set(distintos) - presentes)


# Uma variável da análise: uma entrada por dummy sobrevivente, com o N.
def _variavel_da_analise(
    nome: str, dummies: list[tuple[str, str, int]], distintos: list[str], original: str, valores: dict
) -> MetadataLabelVariable:
    entradas = [
        MetadataLabelValue(
            key=_chave(original, valores.get(valor, valor)),
            display=rotulo,
            label=valor or _face_verdadeira(distintos),
            original=valores.get(valor, valor),
            boolean=not valor,
            n=n,
        )
        for rotulo, valor, n in dummies
    ]
    return MetadataLabelVariable(
        name=nome,
        key=_chave_da_variavel(original),
        original=original,
        group="analysis",
        values=entradas,
        total=len(entradas),
        rare=_raras(dummies, distintos),
    )


# Uma variável descritiva: uma entrada por valor distinto, na forma
# ``"Coluna: valor"`` que a linha de metadados escreve.
def _variavel_descritiva(
    nome: str, distintos: list[str], original: str, valores: dict
) -> MetadataLabelVariable:
    recorte = distintos[:MAX_VALORES_DESCRITIVOS]
    entradas = [
        MetadataLabelValue(
            key=_chave(original, valores.get(valor, valor)),
            display=f"{nome}: {valor}",
            label=valor,
            original=valores.get(valor, valor),
        )
        for valor in recorte
    ]
    return MetadataLabelVariable(
        name=nome,
        key=_chave_da_variavel(original),
        original=original,
        group="descriptive",
        values=entradas,
        total=len(distintos),
        truncated=len(distintos) > len(recorte),
    )


# Por que a variável não chegou à análise nem à leitura: sem variância o χ² é
# indefinido; fora isso, foi o piso de ocorrências que levou TODAS as
# modalidades dela.
def _motivo_da_exclusao(distintos: list[str]) -> str:
    return "constant" if len(distintos) <= 1 else "rare"


# Coluna de tópicos manuais, que o χ² descarta antes de tudo — listá-la
# como variável excluída seria relatar uma escolha do usuário como defeito.
def _coluna_de_topicos_manuais(modelo) -> str:
    return str((getattr(modelo, "kwargs_modelo", None) or {}).get("topicos_manuais") or "")


# O inventário inteiro, memoizado no modelo pelo mesmo motivo das facetas da
# aba "Corpus": ele cruza variável de contexto com documento, e refinar
# tópicos não mexe em nenhum dos dois.
def extract_metadata_labels(session: JobSession) -> MetadataLabelsResult:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    cached = getattr(modelo, "_inventario_rotulos_metadado", None)
    if cached is not None:
        return cached
    resultado = _montar(modelo, session.metadados_rotulos)
    modelo._inventario_rotulos_metadado = resultado
    return resultado


# Percorre as colunas de metadado uma vez, mandando cada uma para o grupo
# que lhe cabe. Sem coluna nenhuma o inventário sai vazio sem chamar o χ²:
# um ``metadados_df`` sem colunas volta 0x0 do parquet, e o ``.loc`` pelos
# índices dos documentos estourava ``KeyError`` (virava 404 na aba).
def _montar(modelo, rotulos: dict | None) -> MetadataLabelsResult:
    df = getattr(modelo, "metadados_df", None)
    colunas = _colunas_de_metadados(modelo)
    if df is None or not colunas:
        return MetadataLabelsResult(variables=[], excluded=[])
    descritivas = {str(c) for c in (getattr(modelo, "metadados_descritivas", None) or [])}
    manual = _coluna_de_topicos_manuais(modelo)
    dummies = _dummies_por_variavel(modelo, colunas)
    originais = _colunas_originais(rotulos)
    variaveis: list[MetadataLabelVariable] = []
    excluidas: list[MetadataLabelExcluded] = []
    for nome in colunas:
        if nome == manual and nome not in descritivas:
            continue
        distintos = _valores_distintos(df[nome])
        original = originais.get(nome, nome)
        valores = _valores_originais(rotulos, nome)
        if nome in dummies:
            variaveis.append(
                _variavel_da_analise(nome, dummies[nome], distintos, original, valores)
            )
        elif nome in descritivas:
            variaveis.append(_variavel_descritiva(nome, distintos, original, valores))
        else:
            excluidas.append(
                MetadataLabelExcluded(
                    name=nome,
                    original=original,
                    reason=_motivo_da_exclusao(distintos),
                    modalities=len(distintos),
                )
            )
    return MetadataLabelsResult(variables=variaveis, excluded=excluidas)


# A máscara de metadado resolvida, em três tabelas.
#
# Três porque uma modalidade chega à tela de duas formas: como UMA string
# composta ("Sec_pol", "Idade: 34") na maioria das superfícies, e como o
# par (variável, categoria) já separado na tabela de variáveis associadas.
# E porque desde o nome de variável editável são DOIS rótulos que podem
# atingir a mesma modalidade.
#
#     compostos     display → o texto final, com os dois rótulos já
#                   aplicados na forma que a superfície desenha
#     modalidades   display → só o rótulo da modalidade
#     variaveis     nome da variável → só o rótulo do nome
class MascaraDeMetadado(NamedTuple):
    compostos: dict[str, str]
    modalidades: dict[str, str]
    variaveis: dict[str, str]


# A forma canônica do composto de uma modalidade, com o nome de variável
# que estiver valendo. A booleana é o nome puro: o χ² a testa sem sufixo.
# Análise e descritiva usam o mesmo formato (``group`` fica na assinatura
# porque os chamadores já o têm).
def _compor_composto(nome: str, entrada, group: str) -> str:
    if entrada.boolean or not entrada.label:
        return nome
    return rotulo_da_categoria(nome, entrada.label)


# Texto final de uma modalidade, com os dois rótulos que podem atingi-la.
#
# O rótulo da modalidade nomeia o composto INTEIRO, e não só a metade
# direita dele: o campo do editor nasce preenchido com o composto canônico,
# então o que ficou ali é a linha que o usuário quer ler.
#
# O do nome da variável é a base de quem não tem rótulo próprio, e só vale
# para essas: alcança as modalidades todas de uma vez sem sobrescrever o que
# foi escrito uma a uma.
#
# ``None`` quando a máscara não nomeia nenhum dos dois: o chamador deixa o
# canônico, e é isso que mantém a tabela pequena.
def _composto_mascarado(variavel, entrada, rotulos: dict[str, str]) -> str | None:
    rotulo_mod = rotulos.get(entrada.key)
    if rotulo_mod:
        return rotulo_mod
    rotulo_var = rotulos.get(variavel.key)
    return _compor_composto(rotulo_var, entrada, variavel.group) if rotulo_var else None


# As três tabelas da máscara ativa.
#
# No app quem resolve a máscara de metadado é o frontend, na ponta que
# exibe, e é por isso que o inventário sai pela API. O
# relatório não tem essa ponta — ele é HTML gerado aqui —, então esta é a
# mesma resolução do lado de cá, sobre o mesmo inventário.
#
# Os rótulos da Etapa 01 entram como base, abaixo da máscara: valem para o
# nome da variável que a máscara ativa não nomeou.
#
# Tabelas vazias quando não há rótulo nenhum, quando a sessão não tem pasta
# ou quando o projeto não tem metadados: o chamador não precisa de caso
# especial nenhum, e sem entradas a aplicação é a identidade.
def mascara_de_metadado(session: JobSession) -> MascaraDeMetadado:
    folder = getattr(session, "folder", None)
    rotulos = {
        **rotulos_base_de_metadado(getattr(session, "state", None)),
        **(masks.rotulos(folder.root, "metadata") if folder is not None else {}),
    }
    if not rotulos:
        return MascaraDeMetadado({}, {}, {})
    compostos: dict[str, str] = {}
    modalidades: dict[str, str] = {}
    variaveis: dict[str, str] = {}
    for variavel in extract_metadata_labels(session).variables:
        rotulo_var = rotulos.get(variavel.key)
        if rotulo_var:
            variaveis[variavel.name] = rotulo_var
        for entrada in variavel.values:
            rotulo_mod = rotulos.get(entrada.key)
            if rotulo_mod:
                modalidades[entrada.display] = rotulo_mod
            final = _composto_mascarado(variavel, entrada, rotulos)
            if final:
                compostos[entrada.display] = final
    return MascaraDeMetadado(compostos, modalidades, variaveis)


# O inventário com o rótulo da Etapa 01 de cada variável, para o editor de
# máscara mostrar o nome que o usuário lê. Uma cópia: o inventário
# memoizado no modelo não pode guardar o rótulo, que muda sem refazer nada.
def com_rotulos_da_etapa01(inventario: MetadataLabelsResult, state: Any) -> MetadataLabelsResult:
    rotulos = rotulos_do_wizard(state)
    if not rotulos:
        return inventario
    variaveis = [
        v.model_copy(update={"wizard_label": rotulos.get(v.original, "")})
        for v in inventario.variables
    ]
    return inventario.model_copy(update={"variables": variaveis})


# Rótulos da Etapa 01 no formato de uma máscara: a chave do nome da
# variável (``*coluna``) aponta para o rótulo que o usuário escreveu.
def rotulos_base_de_metadado(state: Any) -> dict[str, str]:
    return {_chave_da_variavel(coluna): rotulo for coluna, rotulo in rotulos_do_wizard(state).items()}


# A máscara num rótulo composto já separado em (variável, categoria).
#
# A booleana não tem categoria, e na tela ela é uma string só: ali vale o
# texto já composto, que é o que a superfície de uma string desenha.
def aplicar_no_par(mascara: MascaraDeMetadado, composto: str, variavel: str, categoria: str):
    if not categoria:
        return mascara.compostos.get(composto, variavel), categoria
    return (
        mascara.variaveis.get(variavel) or variavel,
        mascara.modalidades.get(composto) or categoria,
    )


__all__ = [
    "MAX_VALORES_DESCRITIVOS",
    "MascaraDeMetadado",
    "aplicar_no_par",
    "com_rotulos_da_etapa01",
    "extract_metadata_labels",
    "mascara_de_metadado",
    "rotulos_base_de_metadado",
]
