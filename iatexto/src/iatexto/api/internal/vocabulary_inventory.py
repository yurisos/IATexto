from __future__ import annotations
import unicodedata
from iatexto.api.internal import masks
from iatexto.api.internal.results import _require_iatexto, _vocabulario_do_bow
from iatexto.api.internal.store import JobSession
from iatexto.api.schemas import (
    VocabularyCoreResult,
    VocabularyCoreTerm,
    VocabularyMaskAudit,
)
from iatexto.i18n import coded

# vocabulary_inventory.py — o núcleo do vocabulário que o editor de máscara
# da Etapa 07 edita, e a auditoria da máscara contra o vocabulário atual.
#
# Diferente do metadado, aqui a chave da máscara é o próprio termo canônico,
# que já viaja em todos os payloads — o módulo não existe para traduzir
# chave nenhuma. Ele existe por causa do tamanho: o vocabulário de um
# corpus real passa de mil termos, e nenhuma máscara vai traduzir todos.
# Abrir o editor com o vocabulário inteiro seria entregar mil campos vazios
# a quem quer nomear vinte palavras.
#
# O recorte é o **núcleo**: a união dos termos característicos dos tópicos,
# nas três representações que o app desenha (χ², N-TF-IDF e N-SIMI). É o
# que aparece no painel do tópico, nas redes de palavras, na nuvem e no
# plano da AC — ou seja, quase tudo que se lê. Está tudo em memória desde
# ``set_topicos_chi2``, então montar o núcleo não custa nada.
#
# O que fica de fora do núcleo continua alcançável: a busca do vocabulário
# (``/results/vocabulary/stats``, com ``q`` e paginação) adiciona termo a
# termo, e o import de CSV aceita qualquer termo. Não há chave de "modo
# completo" — o universo entra por ação do usuário, uma linha de cada vez.
#
# A ordenação é por em quantos tópicos o termo é característico. Traduzir
# de cima para baixo é traduzir primeiro o que mais se lê, e um termo que
# caracteriza oito tópicos aparece em oito painéis.

# Tópico dos não classificados, que não tem vocabulário característico.
OUTLIER_TOPIC = -1

# Os três atributos do modelo que guardam vocabulário característico por
# tópico, cada um como ``{tópico: [(termo, escore), ...]}``.
FONTES = ("topicos_chi2", "topicos_iatexto", "topicos_similaridades")


# Chave de ordenação alfabética sem acento, para desempatar termos com o
# mesmo número de tópicos.
def _alpha_key(termo: str) -> str:
    return unicodedata.normalize("NFD", termo.lower()).encode("ascii", "ignore").decode("ascii")


# Em quantos tópicos cada termo é característico, somando as três fontes.
# O mesmo termo em duas fontes do mesmo tópico conta uma vez só — a
# pergunta é "em quantos tópicos ele aparece", não "em quantas listas".
def _topicos_por_termo(modelo) -> dict[str, set[int]]:
    por_termo: dict[str, set[int]] = {}
    for atributo in FONTES:
        fonte = getattr(modelo, atributo, None) or {}
        for topico, entradas in fonte.items():
            if topico == OUTLIER_TOPIC:
                continue
            for entrada in entradas or []:
                termo = str(entrada[0]).strip()
                if termo:
                    por_termo.setdefault(termo, set()).add(int(topico))
    return por_termo


# O núcleo montado, memoizado no modelo. Entra na lista de caches que o
# refino descarta (``_CACHES_DEPENDENTES_DO_MODELO``): o vocabulário
# característico muda a cada refit, e servir o núcleo de antes ofereceria
# para traduzir termos que já não caracterizam tópico nenhum.
def extract_vocabulary_core(session: JobSession) -> VocabularyCoreResult:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    cached = getattr(modelo, "_nucleo_vocabulario", None)
    if cached is not None:
        return cached
    resultado = _montar(modelo)
    modelo._nucleo_vocabulario = resultado
    return resultado


# Ordena por número de tópicos decrescente, alfabético no empate. O
# editor reordena do seu lado (por tópico, alfabética ou por N); esta
# ordem é a de quem lê o JSON cru. O N vem do cache de contagens sobre os
# documentos classificados, o mesmo da coluna N da Etapa 08.
def _montar(modelo) -> VocabularyCoreResult:
    if getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()
    por_termo = _topicos_por_termo(modelo)
    contagens, _ = modelo._get_N_F_counts_retidos()
    termos = [
        VocabularyCoreTerm(
            term=termo,
            topics=len(topicos),
            topic_ids=sorted(topicos),
            n_docs=int(contagens.get(termo, 0)),
        )
        for termo, topicos in sorted(
            por_termo.items(), key=lambda par: (-len(par[1]), _alpha_key(par[0]))
        )
    ]
    return VocabularyCoreResult(terms=termos, vocabulary_total=len(_vocabulario_do_bow(modelo)))


# A máscara de vocabulário confrontada com o vocabulário atual do BoW.
#
# A máscara **nunca é podada automaticamente**: o termo que saiu
# da seleção volta assim que o usuário devolve o ``min_df`` ao valor
# anterior, e apagar a tradução por causa de uma mudança reversível seria
# destruir trabalho humano. Esta função relata, e quem decide é o usuário.
#
# ``outside`` sai ordenado para que a lista na tela não mude de ordem entre
# duas chamadas.
def auditar_mascara(session: JobSession, nome: str) -> VocabularyMaskAudit:
    ia = _require_iatexto(session)
    modelo = ia.modelo
    if modelo is None:
        raise coded(RuntimeError, "modelNotRun")
    folder = getattr(session, "folder", None)
    rotulos = masks.rotulos(folder.root, "vocabulary", nome) if folder is not None else {}
    vocabulario = _vocabulario_do_bow(modelo)
    fora = sorted((termo for termo in rotulos if termo not in vocabulario), key=_alpha_key)
    return VocabularyMaskAudit(
        name=nome,
        covered=len(rotulos) - len(fora),
        vocabulary_total=len(vocabulario),
        outside=fora,
    )


# Tabela termo → rótulo da máscara ativa, para quem resolve a máscara do
# lado do backend: o relatório metodológico, que é HTML gerado aqui e não
# tem ponta que exiba, e o pacote de resultados.
#
# Aqui não há inventário no meio — a chave da máscara já é o termo
# canônico —, então é a leitura do escopo direto do disco. Dicionário
# vazio sem máscara ativa ou sem pasta: sem entradas a aplicação é a
# identidade, e o chamador não precisa de caso especial.
def mascara_de_vocabulario(session: JobSession) -> dict[str, str]:
    folder = getattr(session, "folder", None)
    return masks.rotulos(folder.root, "vocabulary") if folder is not None else {}


# A máscara num termo. Separada para que os chamadores não repitam o
# ``or termo`` — um rótulo vazio nunca chega aqui, mas um termo ausente
# chega o tempo todo.
def aplicar(tabela: dict[str, str], termo: str) -> str:
    return tabela.get(termo) or termo


__all__ = [
    "aplicar",
    "auditar_mascara",
    "extract_vocabulary_core",
    "mascara_de_vocabulario",
]
