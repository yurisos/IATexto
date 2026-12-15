from __future__ import annotations
import json
import math
import networkx as nx
from iatexto.api.arredondamento import arredondar
from iatexto.api.internal.arquivo_de_tabelas import (
    MEDIA_JSON,
    Arquivo,
    Tabela,
    arquivo_de_tabelas,
)
from iatexto.i18n import tr
from iatexto.topic_display import numero_de_exibicao

# network_exports.py — as redes da Etapa 08 (Resultados) nos formatos que outras
# ferramentas leem: GraphML para Gephi, Cytoscape, igraph e yEd, e duas
# tabelas — uma de nós, uma de ligações —, em CSV para essas ferramentas e em
# planilha para o Excel.
#
# São duas tabelas e não uma porque nó e ligação são coisas diferentes.
# Espalhar comunidade e as doze centralidades pelas linhas de ligação
# repetiria cada nó tantas vezes quantas ligações ele tem, e dobraria a
# largura da tabela para carregar origem e destino lado a lado.
#
# O GraphML sai sem coordenadas. O que o backend guarda é o layout-semente,
# e a disposição que o usuário vê na tela é obra da física do vis.js, que
# roda no navegador — mandar a semente seria dizer "esta é a sua rede"
# sobre um desenho que ninguém viu. Toda ferramenta de destino aplica o
# próprio layout ao abrir.
#
# Na "Tela" o arquivo de ligações traz só as desenhadas; no "Completo",
# todos os pares de peso > 0. As colunas são as mesmas: ``no_desenho`` diz
# se a ligação está no desenho, ``acima_do_percentil`` se passou do
# percentil mínimo (o grafo de base, antes da árvore), ``na_arvore`` se veio
# da árvore máxima ou das complementares, e ``ponte`` se é uma das ligações
# que "Manter a rede conectada" acrescentou entre pedaços da rede (fora do
# corte; o sinal está no próprio peso, que pode ser negativo). Cada camada
# sai do completo por um filtro de coluna.
#
# ``peso`` é o peso com que a ligação entra no desenho e nas medidas.
# ``peso_bruto`` e ``peso_escalado`` são o valor original e o dividido
# pelo maior do seu tipo nesta rede, os dois números que o app mostra: saem na
# similaridade entre tópicos e no χ² tópico↔metadado, e ficam em branco
# onde não há um valor original único (tópico↔palavra) ou escala à parte
# (redes de palavras).

CABECALHO_ARESTAS = (
    "origem",
    "destino",
    "tipo",
    "peso",
    "peso_bruto",
    "peso_escalado",
    "na_arvore",
    "acima_do_percentil",
    "ponte",
    "no_desenho",
)

# Nome de cada medida de centralidade no arquivo. Vai em bruto e
# normalizada, o mesmo par que o cartão do nó mostra.
_CENTRALIDADES = (
    ("grau", "degree"),
    ("forca", "strength"),
    ("grau_forca", "opsahl"),
    ("proximidade", "closeness"),
    ("intermediacao", "betweenness"),
    ("vetor_proprio", "eigenvector"),
)

_TIPO_DE_NO = {"topic": "topico", "word": "palavra", "metadata": "metadado"}
_CHAVE_DO_TIPO = {pt: chave for chave, pt in _TIPO_DE_NO.items()}


# Uma linha com os nomes de campo e os tipos de nó no idioma pedido. Os
# identificadores pt continuam sendo o formato interno e a chave do
# catálogo (``exports:network``); em pt o arquivo sai como sempre saiu.
def _traduzir(linha: dict, lang: str | None) -> dict:
    saida = {}
    for campo, valor in linha.items():
        if campo == "tipo" and valor in _CHAVE_DO_TIPO:
            valor = tr(lang, f"exports:network.nodeTypes.{_CHAVE_DO_TIPO[valor]}")
        saida[tr(lang, f"exports:network.fields.{campo}")] = valor
    return saida


# O GraphML declara um tipo por chave e não tem como dizer "ausente" —
# atributo nulo simplesmente não é escrito. O CSV, ao contrário, precisa
# das colunas todas em toda linha, e por isso os construtores de atributo
# devolvem o dicionário completo e a limpeza mora só aqui. Os floats do
# GraphML saem com 6 algarismos significativos;
# o CSV e a planilha ficam com a precisão completa.
def _limpar(atributos: dict) -> dict:
    return {
        chave: arredondar(valor) for chave, valor in atributos.items() if valor is not None
    }


# As doze centralidades de um nó, com os nomes do arquivo.
def _centralidades(no) -> dict:
    campos: dict = {}
    for nome, chave in _CENTRALIDADES:
        campos[f"centralidade_{nome}"] = getattr(no, f"centrality_{chave}_raw", None)
        campos[f"centralidade_{nome}_norm"] = getattr(no, f"centrality_{chave}", None)
    return campos


# Número de exibição da comunidade, preservando o vazio. Como os tópicos,
# conta a partir de 1 e é o número que a tela mostra ao lado do nome; o
# id interno, 0-based, é só a chave dos rótulos.
def _comunidade_exibida(no) -> int | None:
    return None if no.community is None else int(no.community) + 1


# O nome da comunidade do nó. O número continua na coluna ao lado: é ele
# que casa com a tela, enquanto o rótulo é o que se lê. Nó sem
# comunidade, ou comunidade sem rótulo, fica em branco.
def _rotulo_da_comunidade(no, rotulos: dict | None) -> str | None:
    if no.community is None or not rotulos:
        return None
    return rotulos.get(int(no.community))


# Número de exibição de um tópico, preservando o vazio. As colunas de
# tópico destes arquivos saem renumeradas no lugar: são terminais (nada
# no IATexto os reimporta) e quem precisa do id interno cruza pela base
# classificada, que carrega as duas leituras.
def _exibido(topic_n: int | None) -> int | None:
    return None if topic_n is None else numero_de_exibicao(topic_n)


# Um nó das redes de palavras — do corpus ou de um tópico.
def _no_de_palavra(no, rotulos: dict | None = None) -> dict:
    topicos = ",".join(str(numero_de_exibicao(t)) for t in (no.topic_connections or []))
    return {
        "rotulo": no.word,
        "tipo": "palavra",
        "ocorrencias": no.count,
        "comunidade": _comunidade_exibida(no),
        "comunidade_rotulo": _rotulo_da_comunidade(no, rotulos),
        "topicos": topicos or None,
        **_centralidades(no),
    }


# Um nó da rede enriquecida — tópico, palavra ou metadado.
def _no_enriquecido(no, rotulos: dict | None = None) -> dict:
    return {
        "rotulo": no.label,
        "tipo": _TIPO_DE_NO.get(no.kind, no.kind),
        "ocorrencias": no.count,
        "comunidade": _comunidade_exibida(no),
        "comunidade_rotulo": _rotulo_da_comunidade(no, rotulos),
        "topico": _exibido(no.topic_n),
        "topico_principal": _exibido(no.primary_topic),
        "palavras_caracteristicas": ", ".join(no.top_words or []) or None,
        **_centralidades(no),
    }


# A rede desenhada em GraphML. ``atributos_do_no`` traduz o schema de cada
# rede para os campos do arquivo; ``tipo_padrao`` cobre as redes de
# palavras, em que a natureza da ligação é a mesma em todas.
def _para_graphml(
    nos,
    arestas,
    atributos_do_no,
    tipo_padrao: str = "",
    rotulos=None,
    lang: str | None = None,
    atributos_da_rede: dict | None = None,
) -> str:
    grafo = nx.Graph(**_traduzir(_limpar(atributos_da_rede or {}), lang))
    for indice, no in enumerate(nos):
        grafo.add_node(indice, **_traduzir(_limpar(atributos_do_no(no, rotulos)), lang))
    for aresta in arestas:
        if aresta.source not in grafo or aresta.target not in grafo:
            continue
        grafo.add_edge(
            aresta.source,
            aresta.target,
            **_traduzir(
                _limpar(
                    {
                        "peso": float(aresta.weight),
                        "peso_bruto": getattr(aresta, "weight_raw", None),
                        "peso_escalado": getattr(aresta, "weight_scaled", None),
                        "tipo": getattr(aresta, "kind", None) or tipo_padrao or None,
                        "rotulo": getattr(aresta, "label", None) or None,
                        "na_arvore": getattr(aresta, "na_arvore", None),
                        "ponte": True if getattr(aresta, "bridge", False) else None,
                    }
                ),
                lang,
            ),
        )
    return "\n".join(nx.generate_graphml(grafo, prettyprint=True))


# O mesmo número como número, para a célula da planilha.
def _numero_da_planilha(valor) -> float | None:
    return None if valor is None else float(f"{float(valor):.6g}")


# 0/1 de um booleano, em branco quando não se aplica.
def _bit(valor) -> int | None:
    return None if valor is None else int(bool(valor))


# Tabela das ligações coletadas. ``na_arvore`` e ``acima_do_percentil``
# ficam em branco nas ligações tópico↔termo e tópico↔variável da rede de
# tópicos, que entram depois da árvore e do percentil.
def _tabela_de_arestas(arestas, lang, numero) -> tuple[list, list[dict]]:
    linhas = [
        _traduzir({
            "origem": a["origem"],
            "destino": a["destino"],
            "tipo": a.get("tipo", ""),
            "peso": numero(a["peso"]),
            "peso_bruto": numero(a.get("peso_bruto")),
            "peso_escalado": numero(a.get("peso_escalado")),
            "na_arvore": None if a.get("na_arvore") is None else int(a["na_arvore"]),
            "acima_do_percentil": _bit(a.get("acima_do_percentil")),
            "ponte": int(bool(a.get("ponte"))),
            "no_desenho": int(bool(a.get("no_desenho"))),
        }, lang)
        for a in arestas or []
    ]
    return [tr(lang, f"exports:network.fields.{campo}") for campo in CABECALHO_ARESTAS], linhas


# --------------------------------------------------------------------- #
# Arquivo único por formato                                             #
# --------------------------------------------------------------------- #
#
# O menu de download do card oferece GraphML, nós e ligações juntos em
# ``.xlsx`` (abas e "Sobre") ou ``.csv`` (``.zip`` com o ``sobre.csv``) e o
# JSON node-link (NetworkX, D3), em "tela" ou "completo". Tela: os
# nós e as ligações do desenho, em todos os formatos. Completo: os nós do
# escopo e todos os pares de peso > 0, que o construtor da rede deixa em
# ``coletor["completo"]``, com as marcas de desenho e de percentil.


# Nós e ligações de um modo.
def _nos_e_arestas(resultado, coletor, modo: str) -> tuple[list, list[dict]]:
    coletor = coletor or {}
    completo = coletor.get("completo")
    if modo == "completo" and isinstance(completo, dict):
        return completo["nos"], completo["arestas"]
    return resultado.nodes, [a for a in coletor.get("arestas", []) if a.get("no_desenho")]


# Modularidade e número de comunidades entre ``nos``.
def _medidas_dos_nos(resultado, nos) -> dict:
    modularidade = getattr(resultado, "modularity", None)
    if modularidade is None:
        return {"modularidade": None, "n_comunidades": None}
    comunidades = {no.community for no in nos if no.community is not None}
    return {"modularidade": round(float(modularidade), 4), "n_comunidades": len(comunidades)}


# GraphML a partir de nós e de ligações por rótulo (as do completo, que
# não passam pelo resultado do desenho).
def _graphml_por_rotulo(nos, arestas, atributos_do_no, rotulos, lang, medidas) -> str:
    grafo = nx.Graph(**_traduzir(_limpar(medidas), lang))
    indice = {}
    for i, no in enumerate(nos):
        atributos = atributos_do_no(no, rotulos)
        indice[atributos["rotulo"]] = i
        grafo.add_node(i, **_traduzir(_limpar(atributos), lang))
    for aresta in arestas:
        u, v = indice.get(aresta["origem"]), indice.get(aresta["destino"])
        if u is None or v is None:
            continue
        atributos = {
            "peso": float(aresta["peso"]),
            "peso_bruto": aresta.get("peso_bruto"),
            "peso_escalado": aresta.get("peso_escalado"),
            "tipo": aresta.get("tipo") or None,
            "na_arvore": aresta.get("na_arvore"),
            "acima_do_percentil": aresta.get("acima_do_percentil"),
            "ponte": True if aresta.get("ponte") else None,
            "no_desenho": bool(aresta.get("no_desenho")),
        }
        grafo.add_edge(u, v, **_traduzir(_limpar(atributos), lang))
    return "\n".join(nx.generate_graphml(grafo, prettyprint=True))


# GraphML do modo: o do desenho (com as ligações do desenho) ou o completo.
def _graphml_do_modo(resultado, nos, arestas, modo, atributos_do_no, tipo_padrao, rotulos, lang):
    medidas = _medidas_dos_nos(resultado, nos)
    if modo == "completo":
        return _graphml_por_rotulo(nos, arestas, atributos_do_no, rotulos, lang, medidas)
    return _para_graphml(
        resultado.nodes,
        resultado.edges,
        atributos_do_no,
        tipo_padrao=tipo_padrao,
        rotulos=rotulos,
        lang=lang,
        atributos_da_rede=medidas,
    )


# Valor pronto para o JSON: não finito vira ``null``.
def _valor_json(valor):
    if isinstance(valor, float) and not math.isfinite(valor):
        return None
    return valor


# JSON node-link (o formato de ``networkx.node_link_data`` e do D3): ``id``
# do nó é o rótulo; ``graph`` leva as medidas da rede.
def _node_link(campos_n, linhas_n, campos_a, linhas_a, medidas, sobre, lang) -> bytes:
    chave_rotulo = tr(lang, "exports:network.fields.rotulo")
    chave_origem = tr(lang, "exports:network.fields.origem")
    chave_destino = tr(lang, "exports:network.fields.destino")
    corpo = {
        "sobre": dict(sobre),
        "directed": False,
        "multigraph": False,
        "graph": {k: _valor_json(v) for k, v in _traduzir(medidas, lang).items()},
        "nodes": [
            {"id": linha.get(chave_rotulo), **{c: _valor_json(linha.get(c)) for c in campos_n}}
            for linha in linhas_n
        ],
        "links": [
            {
                "source": linha.get(chave_origem),
                "target": linha.get(chave_destino),
                **{c: _valor_json(linha.get(c)) for c in campos_a if c not in (chave_origem, chave_destino)},
            }
            for linha in linhas_a
        ],
    }
    return json.dumps(corpo, ensure_ascii=False, indent=1).encode("utf-8")


# O arquivo da rede no ``formato`` e ``modo`` pedidos. ``sobre`` são os
# pares do "Sobre" (projeto, vista, parâmetros...); ``rotulos_sobre`` os
# textos da aba (``export_de_vistas.rotulos_do_sobre``).
def arquivo_da_rede(
    resultado,
    coletor,
    *,
    formato: str,
    modo: str,
    atributos_do_no,
    tipo_padrao: str = "",
    rotulos=None,
    lang: str | None = None,
    sobre=(),
    rotulos_sobre: dict | None = None,
) -> Arquivo:
    nos, arestas = _nos_e_arestas(resultado, coletor, modo)
    if formato == "graphml":
        texto = _graphml_do_modo(
            resultado, nos, arestas, modo, atributos_do_no, tipo_padrao, rotulos, lang
        )
        return Arquivo(texto.encode("utf-8"), "application/xml; charset=utf-8", "graphml")
    linhas_n = [_traduzir(atributos_do_no(no, rotulos), lang) for no in nos]
    campos_n = list(linhas_n[0]) if linhas_n else []
    campos_a, linhas_a = _tabela_de_arestas(arestas, lang, _numero_da_planilha)
    medidas = _medidas_dos_nos(resultado, nos)
    pares = list(sobre) + [(k, v) for k, v in _traduzir(medidas, lang).items() if v is not None]
    if formato == "json":
        conteudo = _node_link(campos_n, linhas_n, campos_a, linhas_a, medidas, pares, lang)
        return Arquivo(conteudo, MEDIA_JSON, "json")
    tabelas = [
        Tabela(tr(lang, "exports:files.nodes"), campos_n, [[ln.get(c) for c in campos_n] for ln in linhas_n]),
        Tabela(tr(lang, "exports:files.edges"), campos_a, [[la.get(c) for c in campos_a] for la in linhas_a]),
    ]
    return arquivo_de_tabelas(tabelas, pares, formato, rotulos_sobre or {})
