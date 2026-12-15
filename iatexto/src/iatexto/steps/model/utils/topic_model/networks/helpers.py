from __future__ import annotations

# Helpers compartilhados para os builders de rede de tópicos e palavras.
#
# Builders de tooltip HTML (``_formas_associadas_html`` /
# ``_node_title_palavra``) — produzem o HTML ``title`` de nós de
# palavra para que cada call site renderize o mesmo layout (header +
# contagens N/F + lista de formas flexionadas).
#
# Essas funções não têm dependência dos módulos do pipeline e não têm
# side effects; são seguras de importar de qualquer lugar em
# ``iatexto.redes``.


# Renderiza um dict de formas flexionadas como bloco HTML
# ``<b>Ocorrências (F):</b>``.
#
# ``formas`` é o dict ``{forma_original: count}`` produzido por
# ``Corpus.dict_formas_associadas``. A saída é ordenada por contagem
# descendente e junta com ``<br>``.
#
# Sem formas, devolve string VAZIA — e não o header sozinho. O dicionário
# é construído sobre unigramas, então todo n-grama de dois tokens ou mais
# cai aqui, e um "Ocorrências (F):" seguido de nada no tooltip de "eugenia
# positivo" anuncia um dado que não existe para esse tipo de nó.
#
# Extraído das f-strings inline originais porque cada call site
# usava a mesma expressão longa — longa o suficiente para que
# ``ruff format`` tentasse quebrar a f-string em novas linhas, o
# que Python 3.11 rejeita (expressões multi-linha do PEP 701 são
# 3.12+).
def _formas_associadas_html(formas: dict[str, int]) -> str:
    if not formas:
        return ""
    sorted_items = sorted(formas.items(), key=lambda item: item[1], reverse=True)
    inner = "<br>".join(f"{key} ({value})" for key, value in sorted_items)
    return f"<b>Ocorrências (F):</b><br>{inner}"


# Constrói o ``title`` (tooltip HTML) do pyvis para um nó *palavra*.
#
# Usado por cada call site de ``add_node(..., tipo='palavra')`` para
# que o mesmo layout (header palavra + contagens N/F + lista de
# formas flexionadas) seja produzido consistentemente.
def _node_title_palavra(
    palavra: str,
    n_count: int,
    f_count: int,
    formas: dict[str, int],
) -> str:
    formas_html = _formas_associadas_html(formas)
    return (
        f'<span style="font-size: 18px;"><b>{palavra.upper()}</b></span>'
        f'<span style="font-size: 16px;"> (N={n_count} | F={f_count})</span><br><br>'
        f"{formas_html}"
    )
