from __future__ import annotations
import re

# Numeração de EXIBIÇÃO dos tópicos — a borda entre o id interno e o texto
# que uma pessoa lê.
#
# O modelo numera como o BERTopic numera: ``-1`` para os não classificados
# e ``0..K-1`` para os tópicos. O app mostra ``1..K``, e os não
# classificados aparecem por nome, sem número. A conversão acontece
# exclusivamente no instante em que o número vira caractere — em título de
# figura, tick de eixo, cabeçalho de tabela, nome de arquivo ou linha de
# relatório.
#
# O que NÃO passa por aqui: campo ``n`` de payload, parâmetro de rota ou de
# query, chave ``"Tópico N"`` da tabela de χ², coluna ``Tópico`` do
# ``df_documentos`` e o prefixo de ``modelo.rotulos`` — este último é
# parseado de volta em ``bertopic_custom`` e em ``management``, e
# renumerá-lo na fonte quebraria os dois em silêncio.
#
# Mora na raiz do pacote, e não em ``api/internal``, porque as duas camadas
# o consomem: os extratores da API e os construtores de figura e de rede em
# ``steps``. Importar de ``api`` a partir de ``steps`` arrastaria o FastAPI
# e fecharia um ciclo (``api.internal.results`` já importa ``steps``).

OUTLIER_TOPIC = -1
OUTLIER_LABEL = "Não classificado"

# ``modelo.rotulos`` carrega o id do tópico como prefixo ("2 - saúde").
# Isola prefixo e miolo para que só o número seja reescrito.
_PREFIXO_NUMERICO = re.compile(r"^(-?\d+)( - )(.*)$", re.DOTALL)


# O número que o analista lê. ``None`` para os não classificados, que não
# têm número — quem exibe decide entre ``OUTLIER_LABEL`` e um traço.
def numero_de_exibicao(topic_n: int) -> int | None:
    n = int(topic_n)
    return None if n == OUTLIER_TOPIC else n + 1


# O número já formatado, com o nome dos não classificados no lugar do
# número que eles não têm. Sem zero à esquerda: o tópico 7 é "7", não "07".
def numero_formatado(topic_n: int, *, outlier: str = OUTLIER_LABEL) -> str:
    numero = numero_de_exibicao(topic_n)
    return outlier if numero is None else str(numero)


# "Tópico 3" — o fallback de todo lugar que compunha ``f"Tópico {n}"``.
def nome_de_topico(topic_n: int) -> str:
    numero = numero_de_exibicao(topic_n)
    return OUTLIER_LABEL if numero is None else f"Tópico {numero}"


# Reescreve o prefixo numérico de um rótulo interno para o de exibição:
# "2 - saúde - hospital" vira "3 - saúde - hospital". Rótulo sem prefixo
# passa intacto, e o do -1 vira o nome dos não classificados — é assim que
# legenda de UMAP, legenda da série temporal e título do painel saem
# renumerados sem que ``modelo.rotulos`` seja tocado.
def com_prefixo_de_exibicao(rotulo: object) -> str:
    texto = str(rotulo)
    casamento = _PREFIXO_NUMERICO.match(texto)
    if casamento is None:
        return texto
    numero = numero_de_exibicao(int(casamento.group(1)))
    if numero is None:
        return OUTLIER_LABEL
    return f"{numero}{casamento.group(2)}{casamento.group(3)}"


# A lista inteira de ``modelo.rotulos`` com os prefixos já de exibição,
# para quem precisa passar o conjunto adiante em vez de um rótulo por vez.
def rotulos_de_exibicao(rotulos: list[str]) -> list[str]:
    return [com_prefixo_de_exibicao(rotulo) for rotulo in rotulos or []]


# Renomeia as colunas de tópico de um DataFrame de χ²/contingência
# ("Tópico 0" → "Tópico 1") na serialização de um entregável de leitura.
# As demais colunas ("Total") e o índice (palavras e metadados) passam
# intactos — e o DataFrame do modelo nunca é mutado, só a cópia que vai
# para o arquivo.
def renomear_colunas_de_topico(df):
    return df.rename(columns={c: com_prefixo_de_exibicao_de_coluna(c) for c in df.columns})


# Uma coluna nomeada "Tópico N" com o número de exibição; qualquer outro
# nome passa intacto.
def com_prefixo_de_exibicao_de_coluna(coluna: object) -> object:
    texto = str(coluna)
    if not texto.startswith("Tópico "):
        return coluna
    try:
        topic_n = int(texto[len("Tópico ") :])
    except ValueError:
        return coluna
    return nome_de_topico(topic_n)


__all__ = [
    "OUTLIER_LABEL",
    "OUTLIER_TOPIC",
    "com_prefixo_de_exibicao",
    "com_prefixo_de_exibicao_de_coluna",
    "nome_de_topico",
    "numero_de_exibicao",
    "numero_formatado",
    "renomear_colunas_de_topico",
    "rotulos_de_exibicao",
]
