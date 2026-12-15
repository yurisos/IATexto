from __future__ import annotations
import re
from collections import OrderedDict
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field
from iatexto.api.schemas import HighlightedMetadataItem, HighlightedSpan, HighlightedTextDoc
from iatexto.termos import canonizar_forma, minusculas, padrao_termo

# texts.py — núcleo comum dos modais de texto da Etapa 08 (Resultados).
#
# Montar um texto na tela custa duas coisas bem diferentes: descobrir
# QUAIS documentos casam o alvo é um teste de substring (~36 ms para 8 mil
# documentos) e é o que dá o total exato; montar o texto marcado é caro
# (~2,3 ms por texto, um objeto por palavra) e só interessa para a página
# que vai ser lida.
#
# Este módulo separa as duas. A lista de ids que casam fica em cache no
# próprio objeto do modelo — refazer o modelo descarta o cache junto, sem
# precisar de invalidação explícita —, e a montagem de spans roda só sobre
# a janela pedida. Antes cada página re-varria desde o primeiro documento e
# remontava tudo que já havia sido enviado.
#
# Quem casa o alvo, porém, não é mais o teste de substring: as buscas por
# palavra e por aresta chegam aqui com ``restrict`` já resolvido pela
# coluna do BoW (ver ``_docs_com_token`` em ``results.py``). O custo saiu
# de O(formas de superfície × corpus) — 6,7 s para 20 formas em 30 mil
# documentos — para uma leitura de coluna esparsa. A varredura por
# substring sobrevive só na busca livre e no caminho de fallback, quando o
# termo não está no vocabulário do BoW.

# Padrão de palavra quando o contexto não traz o da execução (busca sem
# recorte de tópico, testes): a regra de termo com as opções padrão.
WORD_PATTERN = padrao_termo()
# Consultas distintas guardadas por modelo. Cada entrada é uma lista de
# inteiros; o teto existe para que abrir muitos nós numa sessão longa não
# acumule uma lista por palavra visitada.
MAX_CACHED_QUERIES = 16


# Tudo que a marcação de um texto precisa saber. ``target_forms`` são as
# formas de superfície do termo buscado; os três conjuntos de vocabulário
# ficam vazios nas buscas sem recorte de tópico, onde não há vocabulário
# característico a marcar.
@dataclass
class SpanContext:
    dict_palavra_token: dict = field(default_factory=dict)
    set_chi2: set = field(default_factory=set)
    set_simi: set = field(default_factory=set)
    set_tfidf: set = field(default_factory=set)
    target_forms: set = field(default_factory=set)
    # Corpus multilíngue: um mapper e um conjunto de formas-alvo por idioma,
    # mais o idioma de cada segmento. O ``dict_palavra_token`` global é uma
    # projeção com perda desses mappers — funde por "vazio vence", então uma
    # palavra que é stopword num idioma e conteúdo em outro vira vazio e
    # deixa de ser marcada em qualquer texto. Com o roteamento por documento
    # cada texto usa o mapper do seu próprio idioma; os campos globais viram
    # fallback para o caso monolíngue, onde ficam vazios.
    mappers_por_lingua: dict = field(default_factory=dict)
    target_forms_por_lingua: dict = field(default_factory=dict)
    lingua_por_doc: Sequence[str] = ()
    # Se o substep 2b trocou ``_`` por espaço nesta execução. O texto exibido
    # é o ORIGINAL e conserva o underscore; o vocabulário, não. Ver
    # ``_spans_da_palavra``.
    underscore_virou_espaco: bool = False
    # Se a execução rodou com a MINUSCULIZAÇÃO DESLIGADA. Aí as chaves do
    # mapper conservam a caixa, e baixá-la para consultar (o que esta camada
    # fazia sempre) não acha nada: nenhuma palavra é marcada. Com o toggle
    # ligado — o default — as chaves já são minúsculas e nada muda.
    caixa_preservada: bool = False
    # A regra de termo da execução (``iatexto.termos.padrao_termo``): com
    # "Termos com símbolo" e "Emojis como conteúdo", ``pol#tica`` e 😢 são
    # uma palavra só no texto exibido, como no vocabulário.
    padrao: re.Pattern = WORD_PATTERN
    # Termo específico escolhido num chip de especificidade (o token): as
    # ocorrências dele levam a marca ``search``, o realce de termo
    # procurado. ``None`` em qualquer outra consulta.
    termo_filtrado: str | None = None
    # Modal de coocorrência com janela: as formas de cada um dos dois termos
    # e, por documento, se cada ocorrência de cada termo tem o outro a até
    # ``janela`` termos (ver ``_marcar_distancia_do_par``). ``None`` em
    # qualquer outra consulta.
    janela_do_par: tuple | None = None
    search_lower: str | None = None
    scores: dict = field(default_factory=dict)
    metadata_por_doc: Sequence[Sequence[str]] = ()
    associated_metadata: set = field(default_factory=set)


# Cache de listas de ids pendurado no modelo, em ordem de uso.
def _query_cache(modelo) -> OrderedDict:
    cache = getattr(modelo, "_text_query_cache", None)
    if cache is None:
        cache = OrderedDict()
        modelo._text_query_cache = cache
    return cache


# Ids que casam a consulta, na ordem de exibição, guardados no cache do
# modelo sob ``key``. Versão sem universo fixo: quem chama já entrega
# candidatos válidos.
#
# Existe separada porque nem toda consulta é sobre documentos. A aba de
# corpus pagina sobre TEXTOS, e num corpus não segmentado com textos
# descartados eles são mais numerosos que os documentos — o recorte de
# ``resolve_matching_ids`` truncaria a lista pelo fim.
def resolve_ids(
    modelo,
    key: tuple,
    candidates: Iterable[int],
    matches: Callable[[int], bool] | None = None,
) -> list[int]:
    cache = _query_cache(modelo)
    if key in cache:
        cache.move_to_end(key)
        return cache[key]
    ids = [int(i) for i in candidates if matches is None or matches(int(i))]
    cache[key] = ids
    cache.move_to_end(key)
    while len(cache) > MAX_CACHED_QUERIES:
        cache.popitem(last=False)
    return ids


# Ids dos documentos que casam a consulta, na ordem de exibição. ``key``
# identifica a consulta (tópico, alvo, busca); ``candidates`` são os ids já
# ordenados por relevância e ``matches`` recebe o id do documento — assim
# um filtro por metadado nem chega a ler o texto do disco.
#
# ``restrict`` é o conjunto de ids que o índice BoW já apurou como
# portadores do termo. Vem antes de ``matches`` porque é teste de
# pertinência em conjunto: reduz o candidato a algumas centenas de
# documentos e só então a busca livre lê texto do disco.
def resolve_matching_ids(
    modelo,
    reader,
    key: tuple,
    candidates: Iterable[int],
    matches: Callable[[int], bool] | None,
    restrict: set[int] | None = None,
) -> list[int]:
    total_docs = len(reader)

    def _valido(i: int) -> bool:
        if i >= total_docs or (restrict is not None and i not in restrict):
            return False
        return matches is None or matches(i)

    return resolve_ids(modelo, key, candidates, _valido)


# Recorta a janela pedida de uma lista de ids já resolvida.
def slice_window(ids: Sequence[int], offset: int, limit: int) -> list[int]:
    start = max(0, offset)
    return list(ids[start : start + max(0, limit)])


# Marca as ocorrências da busca livre, quebrando spans no meio quando o
# trecho casado não coincide com os limites da palavra.
def apply_search_marks(spans: list, raw_text: str, search_lower: str) -> list:
    text_lower = raw_text.lower()
    match_positions: set[int] = set()
    pos = 0
    while pos <= len(text_lower) - len(search_lower):
        found = text_lower.find(search_lower, pos)
        if found == -1:
            break
        match_positions.update(range(found, found + len(search_lower)))
        pos = found + len(search_lower)
    if not match_positions:
        return spans
    result = []
    char_pos = 0
    for sp in spans:
        seg_start = 0
        cur_is_match = char_pos in match_positions
        for i in range(1, len(sp.text) + 1):
            is_match = (char_pos + i) in match_positions if i < len(sp.text) else (not cur_is_match)
            if is_match != cur_is_match:
                seg_text = sp.text[seg_start:i]
                if seg_text:
                    marks = list(sp.marks)
                    if cur_is_match:
                        marks.append("search")
                    result.append(HighlightedSpan(text=seg_text, marks=marks))
                seg_start = i
                cur_is_match = is_match
        char_pos += len(sp.text)
    return result


# Mapper e formas-alvo do documento ``idx``, roteando pelo seu idioma.
#
# Resolve uma vez por documento, não por palavra: ``_spans_do_texto`` recebe
# um texto de cada vez, então o custo do roteamento é O(1) por documento.
# Cai nos campos globais quando o corpus é monolíngue ou o idioma do
# segmento é desconhecido.
def _mapa_do_doc(idx: int, ctx: SpanContext) -> tuple[dict, set]:
    lingua = ctx.lingua_por_doc[idx] if idx < len(ctx.lingua_por_doc) else None
    mapper = ctx.mappers_por_lingua.get(lingua) if lingua else None
    alvos = ctx.target_forms_por_lingua.get(lingua) if lingua else None
    return (
        ctx.dict_palavra_token if mapper is None else mapper,
        ctx.target_forms if alvos is None else alvos,
    )


# Uma palavra do texto exibido na caixa em que as chaves do mapper foram
# gravadas — ver ``SpanContext.caixa_preservada``.
# O emoji perde o seletor de variação, como na extração das formas.
def chave_da_forma(palavra: str, ctx: SpanContext) -> str:
    palavra = canonizar_forma(palavra)
    return palavra if ctx.caixa_preservada else minusculas(palavra)


# Marcas de uma palavra, dados o mapper e as formas-alvo do documento.
def _marcas_da_palavra(chave: str, ctx: SpanContext, mapper: dict, alvos: set) -> list[str]:
    token = mapper.get(chave)
    marks: list[str] = []
    if token:
        if token in ctx.set_chi2:
            marks.append("chi2")
        if token in ctx.set_simi:
            marks.append("simi")
        if token in ctx.set_tfidf:
            marks.append("tfidf")
        if token == ctx.termo_filtrado:
            marks.append("search")
    if chave in alvos:
        marks.append("target")
    return marks


# Spans de uma palavra casada, quebrando no ``_`` quando o pipeline quebrou.
#
# ``\w`` inclui o underscore, então ``science_fiction`` casa aqui como UMA
# palavra. Só que o substep 2b troca ``_`` por espaço quando
# ``remover_underlines`` está ligado, e o vocabulário guarda ``science`` e
# ``fiction`` separados: a palavra inteira não está no mapper, nada era
# marcado, e a mesma ``science`` aparecia destacada num texto e apagada no
# outro.
#
# Duas condições, e as duas são necessárias.
#
# ``underscore_virou_espaco`` diz que o pipeline separou: sem ela, uma palavra
# composta que simplesmente ficou de fora do vocabulário (por ``min_freq``,
# digamos) seria quebrada e marcaríamos ``science`` onde o pipeline nunca
# contou ``science`` — falso positivo. Com ``remover_underlines`` desligado, a
# palavra composta é o token, e quebrá-la seria errado mesmo quando ela não
# está no mapper.
#
# ``in mapper`` protege o caso raro em que a palavra composta sobrevive à
# limpeza e chega ao vocabulário assim mesmo. Testar presença, e não valor, é
# de propósito: token vazio significa stopword conhecida, que também não deve
# ser quebrada.
#
# O hífen não precisa disto: ``\w`` não o inclui, então ``science-fiction``
# já casa como duas palavras aqui, exatamente como ``_apenas_letras_numeros``
# faz do outro lado.
def _spans_da_palavra(palavra: str, ctx: SpanContext, mapper: dict, alvos: set) -> list:
    chave = chave_da_forma(palavra, ctx)
    if not ctx.underscore_virou_espaco or "_" not in palavra or chave in mapper:
        return [HighlightedSpan(text=palavra, marks=_marcas_da_palavra(chave, ctx, mapper, alvos))]
    spans: list = []
    for i, parte in enumerate(palavra.split("_")):
        if i:
            spans.append(HighlightedSpan(text="_", marks=[]))
        if parte:
            spans.append(
                HighlightedSpan(
                    text=parte,
                    marks=_marcas_da_palavra(chave_da_forma(parte, ctx), ctx, mapper, alvos),
                )
            )
    return spans


# Spans de um texto: uma entrada por palavra, com as marcas de vocabulário
# característico e do termo alvo, mais os intervalos entre palavras.
# ``mapper``/``alvos`` vêm de ``_mapa_do_doc``; omiti-los usa os globais.
def _spans_do_texto(
    raw_text: str,
    ctx: SpanContext,
    mapper: dict | None = None,
    alvos: set | None = None,
    idx: int | None = None,
) -> list:
    if mapper is None:
        mapper = ctx.dict_palavra_token
    if alvos is None:
        alvos = ctx.target_forms
    spans: list = []
    cursor = 0
    for match in ctx.padrao.finditer(raw_text):
        if match.start() > cursor:
            spans.append(HighlightedSpan(text=raw_text[cursor : match.start()], marks=[]))
        spans.extend(_spans_da_palavra(match.group(0), ctx, mapper, alvos))
        cursor = match.end()
    if cursor < len(raw_text):
        spans.append(HighlightedSpan(text=raw_text[cursor:], marks=[]))
    if ctx.janela_do_par and idx is not None:
        spans = _marcar_distancia_do_par(spans, ctx, idx)
    if ctx.search_lower:
        spans = apply_search_marks(spans, raw_text, ctx.search_lower)
    return _fundir_sem_marca(spans)


# Realce por distância no modal de coocorrência: a ocorrência de um termo
# que tem o outro a até ``janela`` termos fica com "target" (realce
# cheio), e a que não tem passa a "target_far" (realce leve). Num texto
# longo, em que os termos se repetem, é o que mostra o trecho que conta
# para a ligação.
#
# Quem decide é o texto PROCESSADO, onde a rede contou a janela: o
# chamador manda, por documento, se cada ocorrência de cada termo está
# perto do outro, na ordem em que aparecem. Aqui a k-ésima ocorrência de
# um termo no texto exibido recebe a resposta da k-ésima no processado.
# Ocorrência a mais no exibido (forma que a limpeza tirou) fica cheia.
def _marcar_distancia_do_par(spans: list, ctx: SpanContext, idx: int) -> list:
    formas_a, formas_b, perto_por_doc = ctx.janela_do_par
    perto = dict(zip("ab", perto_por_doc.get(idx, ((), ())), strict=True))
    vistos = {"a": 0, "b": 0}
    resultado = list(spans)
    for i, span in enumerate(spans):
        if "target" not in span.marks:
            continue
        chave = chave_da_forma(span.text, ctx)
        lado = "a" if chave in formas_a else "b" if chave in formas_b else None
        if lado is None:
            continue
        k = vistos[lado]
        vistos[lado] += 1
        if k < len(perto[lado]) and not perto[lado][k]:
            marcas = ["target_far" if m == "target" else m for m in span.marks]
            resultado[i] = HighlightedSpan(text=span.text, marks=marcas)
    return resultado


# Trechos consecutivos sem marca viram um só. Roda depois da marcação da
# busca, que precisa das posições de caractere trecho a trecho.
#
# O espaço entre duas palavras ocupava um span próprio — 46% de todos eles
# — e no front virava um elemento cujo conteúdo inteiro é um espaço
# colapsável. Ao copiar, o Chromium serializa esse caso como ``&nbsp;`` no
# sabor text/html da área de transferência, e colar no Word rende um espaço
# inseparável no lugar do espaço. Fundir remove a causa e, de quebra, corta
# o payload e o número de nós no DOM (12× menos no modal de palavra).
#
# Só funde o que não tem marca: cada palavra marcada continua no seu próprio
# trecho, para o front poder estilizá-la individualmente.
def _fundir_sem_marca(spans: list) -> list:
    fundidos: list = []
    for span in spans:
        if span.marks or not fundidos or fundidos[-1].marks:
            fundidos.append(span)
            continue
        fundidos[-1] = HighlightedSpan(text=fundidos[-1].text + span.text, marks=[])
    return fundidos


# Metadados do documento, marcando os que o χ² associou ao tópico.
def _metadados_do_doc(idx: int, ctx: SpanContext) -> list:
    if idx >= len(ctx.metadata_por_doc):
        return []
    return [
        HighlightedMetadataItem(value=str(v), associated=str(v) in ctx.associated_metadata)
        for v in ctx.metadata_por_doc[idx]
    ]


# Spans de um documento, já roteados pelo idioma dele. É ``build_items``
# sem o envelope de escores e metadados — o que a aba de corpus precisa,
# porque lá o envelope é do TEXTO e os spans são de cada bloco dentro
# dele.
def build_spans(raw_text: str, ctx: SpanContext, idx: int) -> list:
    mapper, alvos = _mapa_do_doc(idx, ctx)
    return _spans_do_texto(raw_text, ctx, mapper, alvos, idx)


# Monta os documentos da janela. É a parte cara, e por isso roda só sobre
# os ids que a página vai exibir. ``start_rank`` mantém a numeração
# contínua entre páginas.
#
# ``topicos_por_doc`` só é passado nas buscas sem recorte de tópico
# (Corpus geral): ali os documentos vêm de tópicos diferentes, e o front
# precisa saber de qual para desenhar a tag no lugar da linha de escore.
# Nas buscas por tópico é sempre ``None`` — todo item já pertence ao único
# tópico que o resultado nomeia.
def build_items(
    reader,
    ids: Sequence[int],
    ctx: SpanContext,
    start_rank: int = 1,
    topicos_por_doc: Sequence[int] | None = None,
) -> list:
    items = []
    for offset, idx in enumerate(ids):
        scores = ctx.scores.get(idx, (None, None, None, None))
        items.append(
            HighlightedTextDoc(
                doc_id=str(idx),
                rank=start_rank + offset,
                doc_topic_n=int(topicos_por_doc[idx]) if topicos_por_doc is not None else None,
                score_tfidf=scores[0],
                score_simi=scores[1],
                score_chi2=scores[2],
                score=scores[3],
                metadata=_metadados_do_doc(idx, ctx),
                spans=build_spans(reader[idx], ctx, idx),
            )
        )
    return items


# Se ``termo`` já é um TOKEN da normalização, e não uma forma de superfície
# a reduzir. Um token sempre aparece como VALOR de algum mapper — é o que
# alguma forma produziu —, então é isso que a pergunta testa.
#
# A decisão precisa ser tomada sobre TODOS os mappers de uma vez, e por isso
# mora aqui em vez de dentro de ``formas_do_termo``: ``mal`` é token em
# francês e stopword em português, e o mapper português sozinho concluiria
# "não é token" e devolveria as formas do token vazio — as 310 stopwords do
# corpus.
def e_token_de_saida(termo: str, mappers, caixa_preservada: bool = False) -> bool:
    alvo = termo if caixa_preservada else termo.lower()
    return any(alvo in mapper.values() for mapper in mappers)


# O que a normalização faz com a PRÓPRIA palavra de uma linha de vocabulário,
# quando ela também ocorre como forma no texto: reduz a outro token, descarta
# como stopword, ou nada disso — o caso normal, em que a palavra é só o
# destino de outras formas. Devolve os campos que as linhas de vocabulário
# expõem, vazio quando não há o que dizer.
#
# A pergunta é respondida pelo ``tokens_mapper``, e não pelo dicionário da
# fonte, de propósito: só interessa avisar quando existe DE FATO outra linha
# na tabela para onde esta poderia ir. A fonte diria "importante → important"
# mesmo quando a política de divergência decidiu não reduzir a forma em
# idioma nenhum, e o aviso apontaria para uma linha que não existe.
def normalizacao_da_propria(palavra: str, mapper: dict) -> dict[str, object]:
    token = (mapper or {}).get(palavra)
    if token is None or token == palavra:
        return {}
    return {"forma_e_stopword": True} if token == "" else {"reduz_para": token}


# Formas de superfície que mapeiam para o mesmo token do termo buscado —
# "adolescente" abrange "adolescentes", "adolescência" etc.
#
# ``caixa_preservada`` acompanha o ``SpanContext``: o termo chega da UI já na
# caixa do token, e baixá-la numa execução sem minusculização faria ``Estado``
# procurar por ``estado`` — um token diferente, ou nenhum.
#
# ``e_token`` diz se o termo já é token; ``None`` decide pelo próprio mapper
# recebido. Sem essa distinção o termo era mapeado SEMPRE, e um token que é
# também forma de superfície de outra palavra acabava sequestrado: o
# dicionário tem ``avancée → avancé`` e ``avancé → avancer``, então o
# duplo-clique em ``avancé`` — token de 18 documentos — devolvia as formas de
# ``avancer``, que são outras 3. Cadeias assim são ~1.400 por idioma nos
# dicionários do IRaMuTeQ.
#
# Termo que já é token não recebe o fallback ``{alvo}``: aqui o conjunto
# vazio é a resposta certa (o idioma não produz aquele token), e quem une os
# idiomas é que aplica o fallback, uma vez só.
def formas_do_termo(
    termo: str,
    dict_palavra_token: dict,
    caixa_preservada: bool = False,
    e_token: bool | None = None,
) -> set:
    alvo = termo if caixa_preservada else termo.lower()
    if e_token is None:
        e_token = e_token_de_saida(alvo, (dict_palavra_token,), caixa_preservada=True)
    token = alvo if e_token else dict_palavra_token.get(alvo, alvo)
    formas = {k for k, v in dict_palavra_token.items() if v == token}
    if e_token:
        return formas
    return formas or {alvo}


# Predicado sobre o texto do documento: exige as formas do termo, um
# segundo termo quando é aresta, e a busca livre. Devolve ``None`` quando
# não há nada a filtrar, para o resolvedor nem ler os textos.
#
# As FORMAS são casadas contra o texto na caixa do mapper; a BUSCA LIVRE
# continua sempre insensível à caixa, porque é digitada pelo usuário e não
# tem por que herdar a política de tokenização do corpus.
def text_matcher(
    reader,
    formas: set | None,
    search_lower: str | None,
    formas_extra: set | None = None,
    caixa_preservada: bool = False,
) -> Callable[[int], bool] | None:
    if not formas and not search_lower and not formas_extra:
        return None

    def _matches(idx: int) -> bool:
        texto = reader[idx]
        texto_lower = texto.lower()
        alvo = texto if caixa_preservada else texto_lower
        if formas and not any(f in alvo for f in formas):
            return False
        if formas_extra and not any(f in alvo for f in formas_extra):
            return False
        return not (search_lower and search_lower not in texto_lower)

    return _matches


# Predicado por metadado: o documento carrega aquele valor. Combina com a
# busca livre no texto, que só é lido quando o metadado já casou.
def metadata_matcher(
    reader,
    metadata_por_doc: Sequence[Sequence[str]],
    valor: str,
    search_lower: str | None,
) -> Callable[[int], bool]:
    def _matches(idx: int) -> bool:
        if idx >= len(metadata_por_doc):
            return False
        if valor not in {str(v) for v in metadata_por_doc[idx]}:
            return False
        return not (search_lower and search_lower not in reader[idx].lower())

    return _matches
