from __future__ import annotations
import numpy as np
from scipy import sparse
from iatexto.termos import PADRAO_TERMO_PROCESSADO

# NPMI das redes de palavras.
#
# Conta, numa unidade só, quantas unidades têm cada termo (n_a) e cada par
# (n_ab), e daí o NPMI de Bouma (2009):
#
#     PMI  = log(n_ab · U / (n_a · n_b))
#     NPMI = PMI / log(U / n_ab)
#
# A unidade é o documento (janela 0) ou a janela deslizante booleana de
# s = k + 1 termos (janela k ≥ 1), no sentido do Palmetto (Röder et al.,
# 2015): anda um termo por vez sem atravessar documentos, e documento com
# até s termos conta como uma janela. Com s = k + 1, um par está numa
# janela comum se e só se os dois aparecem a até k termos, a mesma
# vizinhança da rede de coocorrência.
#
# Contador próprio, e não o do gensim: o ``WordOccurrenceAccumulator``
# (gensim 4.4) apaga da janela a palavra que sai pela borda sem ver se há
# outra cópia dela ainda dentro, e não conta n-gramas. A coerência da
# Etapa 06 segue no gensim.
#
# Leitura única: as mesmas ocorrências
# dão a matriz por unidade (NPMI e Jaccard) e a coocorrência em documentos
# da rede de coocorrência, sem ler o texto de novo.

LOTE_DE_TOKENS = 500_000


# Termos do vocabulário presentes num documento, como ``{posição: [termos]}``.
#
# A posição é a do PRIMEIRO token do termo. É o que faz a janela medir a
# mesma distância para unigrama e para n-grama: "eugenia positivo" começa
# onde "eugenia" começa, e não a meio caminho entre os dois tokens.
#
# Termos sobrepostos ficam TODOS na lista do mesmo ponto: "eugenia" e
# "eugenia positivo" convivem na posição i. A contagem registra a
# sobreposição; quem descarta o par termo × parte dele é a rede
# (``pares_por_contencao`` em ``words.py``).
def _ocorrencias_por_posicao(tokens, vocabulario, tamanhos) -> dict:
    ocorrencias: dict[int, list[str]] = {}
    total = len(tokens)
    for i in range(total):
        for n in tamanhos:
            if i + n > total:
                break
            termo = tokens[i] if n == 1 else " ".join(tokens[i : i + n])
            if termo in vocabulario:
                ocorrencias.setdefault(i, []).append(termo)
    return ocorrencias


# Ocorrências de um lote de documentos como vetores (documento, posição,
# termo), mais o número de tokens de cada documento.
def _ocorrencias_do_lote(documentos, posicao_do_termo, tamanhos):
    docs, posicoes, termos, n_tokens = [], [], [], []
    for d, documento in enumerate(documentos):
        tokens = PADRAO_TERMO_PROCESSADO.findall(str(documento))
        n_tokens.append(len(tokens))
        for p, achados in _ocorrencias_por_posicao(tokens, posicao_do_termo, tamanhos).items():
            for termo in achados:
                docs.append(d)
                posicoes.append(p)
                termos.append(posicao_do_termo[termo])
    return (
        np.asarray(docs, dtype=np.int64),
        np.asarray(posicoes, dtype=np.int64),
        np.asarray(termos, dtype=np.int64),
        np.asarray(n_tokens, dtype=np.int64),
    )


# Unidades de cada documento: 1 no modo documento (``s`` None) e no
# documento com até ``s`` termos; senão, uma por início de janela.
def _unidades_por_documento(n_tokens, s):
    if s is None:
        return np.ones_like(n_tokens)
    return np.maximum(1, n_tokens - s + 1)


# Matriz booleana unidade × termo de um lote. A ocorrência na posição p
# está nas janelas que começam de max(0, p − s + 1) a min(p, último
# início); cada uma vira uma entrada, e a repetição do termo na mesma
# janela soma e depois volta a 1 (presença, não frequência).
def _matriz_do_lote(docs, posicoes, termos, unidades, s, n_termos):
    base = np.concatenate(([0], np.cumsum(unidades)[:-1]))
    if s is None:
        inicio = np.zeros_like(posicoes)
        fim = np.zeros_like(posicoes)
    else:
        inicio = np.maximum(0, posicoes - s + 1)
        fim = np.minimum(posicoes, unidades[docs] - 1)
    repeticoes = fim - inicio + 1
    linhas = np.repeat(base[docs] + inicio, repeticoes) + _deslocamentos(repeticoes)
    colunas = np.repeat(termos, repeticoes)
    matriz = sparse.csr_matrix(
        (np.ones(len(linhas), dtype=np.float32), (linhas, colunas)),
        shape=(int(unidades.sum()), n_termos),
    )
    matriz.data[:] = 1.0
    return matriz


# 0, 1, …, r − 1 para cada r de ``repeticoes``, concatenados.
def _deslocamentos(repeticoes):
    total = int(repeticoes.sum())
    inicios = np.repeat(np.cumsum(repeticoes) - repeticoes, repeticoes)
    return np.arange(total, dtype=np.int64) - inicios


# Lotes de documentos com cerca de ``LOTE_DE_TOKENS`` tokens cada.
# O pico de memória cresce com as ocorrências do lote vezes a janela, e
# fechar por documentos deixava o lote de documentos longos sem teto. A
# conta por espaços é só a medida do lote, não a tokenização.
def _lotes_por_tokens(corpus):
    lote, tokens = [], 0
    for documento in corpus:
        documento = str(documento)
        lote.append(documento)
        tokens += documento.count(" ") + 1
        if tokens >= LOTE_DE_TOKENS:
            yield lote
            lote, tokens = [], 0
    if lote:
        yield lote


# Coocorrência em documentos de um lote (V × V): em quantos documentos cada
# par aparece a até ``janela`` termos (posição do primeiro token, como na
# janela do NPMI). Um documento conta uma vez por par, por mais que o par
# se repita. Com as ocorrências em ordem de (documento, posição), o
# par a ``d`` ocorrências de distância só existe se o a ``d − 1`` também
# existir: anda-se de deslocamento em deslocamento até nenhum par sobrar
# perto. Termos sobrepostos na mesma posição entram como par (distância 0),
# e a diagonal é o nº de documentos com o termo.
def _coocorrencias_do_lote(docs, posicoes, termos, janela, n_termos):
    ordem = np.lexsort((posicoes, docs))
    d, p, t = docs[ordem], posicoes[ordem], termos[ordem]
    codigos = [np.zeros(0, dtype=np.int64)]
    for deslocamento in range(1, len(d)):
        perto = (d[deslocamento:] == d[:-deslocamento]) & (
            p[deslocamento:] - p[:-deslocamento] <= janela
        )
        if not perto.any():
            break
        a, b, doc = t[:-deslocamento][perto], t[deslocamento:][perto], d[:-deslocamento][perto]
        distintos = a != b
        menor, maior = np.minimum(a, b)[distintos], np.maximum(a, b)[distintos]
        codigos.append(np.unique((doc[distintos] * n_termos + menor) * n_termos + maior))
    pares = np.unique(np.concatenate(codigos)) % (n_termos * n_termos)
    matriz = np.bincount(pares, minlength=n_termos * n_termos)
    matriz = matriz.reshape(n_termos, n_termos).astype(np.float64)
    matriz += matriz.T
    presencas = np.unique(d * n_termos + t) % n_termos
    matriz[np.diag_indices(n_termos)] = np.bincount(presencas, minlength=n_termos)
    return matriz


# Contagens do texto numa leitura só: ``C`` por unidade (V × V, diagonal =
# n_a, fora dela = n_ab), o total de unidades ``U`` e, com
# ``com_documentos``, a coocorrência em documentos da rede de coocorrência
# (``None`` sem ela). ``janela`` 0 ou None = documento, e aí a coocorrência
# é a própria ``C``; k ≥ 1 = janela deslizante de k + 1 termos.
def contagens_do_texto(corpus, vocabulario, janela=None, com_documentos=True):
    posicao_do_termo = {str(termo): i for i, termo in enumerate(vocabulario)}
    tamanhos = sorted({termo.count(" ") + 1 for termo in posicao_do_termo})
    n_termos = len(posicao_do_termo)
    s = int(janela) + 1 if janela and janela > 0 else None
    contagens = np.zeros((n_termos, n_termos), dtype=np.float64)
    documentos = np.zeros_like(contagens) if com_documentos and s is not None else None
    total_unidades = 0
    for lote in _lotes_por_tokens(corpus):
        docs, posicoes, termos, n_tokens = _ocorrencias_do_lote(lote, posicao_do_termo, tamanhos)
        unidades = _unidades_por_documento(n_tokens, s)
        matriz = _matriz_do_lote(docs, posicoes, termos, unidades, s, n_termos)
        contagens += (matriz.T @ matriz).toarray()
        total_unidades += int(unidades.sum())
        if documentos is not None:
            documentos += _coocorrencias_do_lote(docs, posicoes, termos, s - 1, n_termos)
    if com_documentos and documentos is None:
        documentos = contagens.copy()
    return contagens, total_unidades, documentos


# Só ``C`` e ``U`` (NPMI e Jaccard), sem a coocorrência em documentos.
def contagens_por_unidade(corpus, vocabulario, janela=None):
    contagens, total_unidades, _ = contagens_do_texto(
        corpus, vocabulario, janela, com_documentos=False
    )
    return contagens, total_unidades


# NPMI de todos os pares a partir das contagens por unidade (fórmula no
# topo do módulo). Par que nunca coocorre fica com 0 (não liga; o valor
# teórico seria −1). Par presente em todas as unidades dá 0/0 e vale 1
# (sempre juntos). O clip tira o ruído de ponto flutuante de NPMI = 1,
# que deixaria negativa a distância 1 − NPMI das centralidades. Diagonal 0.
def npmi_da_matriz(contagens, total_unidades):
    n = np.diag(contagens)
    with np.errstate(divide="ignore", invalid="ignore"):
        pmi = np.log(contagens * total_unidades / np.outer(n, n))
        npmi = pmi / np.log(total_unidades / contagens)
    npmi[(contagens > 0) & (contagens == total_unidades)] = 1.0
    npmi[~np.isfinite(npmi) | (contagens <= 0)] = 0.0
    np.clip(npmi, -1.0, 1.0, out=npmi)
    np.fill_diagonal(npmi, 0.0)
    return npmi


# Jaccard de todos os pares a partir das mesmas contagens do NPMI:
# J = n_ab / (n_a + n_b − n_ab), na mesma unidade.
# É o ``sparse.jaccard`` do IRaMuTeQ quando a unidade é o
# documento. Par sem coocorrência fica com 0; diagonal 0.
def jaccard_da_matriz(contagens):
    n = np.diag(contagens)
    with np.errstate(divide="ignore", invalid="ignore"):
        jaccard = contagens / (n[:, None] + n[None, :] - contagens)
    jaccard[~np.isfinite(jaccard) | (contagens <= 0)] = 0.0
    np.fill_diagonal(jaccard, 0.0)
    return jaccard
