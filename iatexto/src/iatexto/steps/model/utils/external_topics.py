from __future__ import annotations
import csv
import io
import re
from collections.abc import Container, Sequence
from dataclasses import dataclass, field
import chardet
from iatexto.i18n import coded, coded_message
from iatexto.steps.model.utils.coherence import MIN_PALAVRAS

# Tópicos externos: conjuntos de tópicos produzidos fora do IATexto (o
# ``chisqtable.csv`` do IRaMuTeQ, listas de outra ferramenta) e trazidos
# para a coerência ao lado dos vocabulários internos.
#
# Duas operações, ambas sem estado:
#
# - **leitura** (``ler_conjunto``) · reconhece um dos quatro formatos e
#   devolve os tópicos com os termos ORIGINAIS, na ordem de relevância. É
#   o que se persiste: os termos originais são a fonte da verdade;
# - **projeção** (``projetar``) · passa cada termo pelo pré-processador
#   da última execução da Etapa 02 e o classifica contra o vocabulário do
#   corpus. É refeita a cada uso, para nunca ficar defasada em silêncio
#   quando o pré-processamento muda.
#
# Lê conjuntos de tópicos feitos fora do app e relata os termos que o
# corpus não tem.

# χ² crítico de 1 grau de liberdade a 5%: o mesmo corte com que o
# IRaMuTeQ marca as formas significativas de uma classe. Fixo, sem opção.
LIMIAR_CHI2 = 3.84

FORMATOS = ("iramuteq", "csv_largo", "csv_longo", "txt")

# Situação de um termo original depois da projeção.
STATUS = ("ok", "stopword", "fora", "ngrama")

_NUMERO_NO_FIM = re.compile(r"(\d+)\s*$")
_SEPARADORES_TXT = re.compile(r"[,;]")
_EXEMPLOS = 3
_CONFIANCA_MINIMA = 0.8


# Um tópico como veio do arquivo. ``n`` é o número externo (a "classe N"
# do IRaMuTeQ, ou a posição), nunca um índice interno do modelo.
@dataclass(frozen=True)
class TopicoExterno:
    n: int
    rotulo: str | None
    termos: list[tuple[str, float | None]]


# O arquivo lido: o formato reconhecido (ou corrigido) e os tópicos.
@dataclass(frozen=True)
class ConjuntoLido:
    formato: str
    topicos: list[TopicoExterno]


# Um termo original, o token em que virou (se virou) e a situação dele.
@dataclass(frozen=True)
class TermoProjetado:
    original: str
    token: str | None
    status: str


# Um tópico projetado: cada original com a sua situação e os tokens que
# entram na medição, já sem repetição e em ordem.
@dataclass
class TopicoProjetado:
    n: int
    rotulo: str | None
    termos: list[TermoProjetado]
    tokens: list[tuple[str, float | None]]

    # Fração dos termos originais que viraram um token do corpus.
    @property
    def cobertura(self) -> float:
        return _fracao_ok(self.termos)


# O conjunto projetado e os avisos que a tela e a rodada carregam.
@dataclass
class ProjecaoDoConjunto:
    topicos: list[TopicoProjetado]
    avisos: list[dict] = field(default_factory=list)

    # Fração dos termos originais do conjunto inteiro que viraram token.
    @property
    def cobertura(self) -> float:
        return _fracao_ok([t for topico in self.topicos for t in topico.termos])

    # No formato dos vocabulários internos (``{n: [(token, peso)]}``), que é
    # o que ``listas_de_topicos`` consome.
    def como_fonte(self) -> dict[int, list[tuple[str, float | None]]]:
        return {topico.n: list(topico.tokens) for topico in self.topicos}


# Fração de termos com status ``ok``; conjunto vazio conta como zero.
def _fracao_ok(termos: Sequence[TermoProjetado]) -> float:
    return sum(t.status == "ok" for t in termos) / len(termos) if termos else 0.0


# Texto do arquivo. UTF-8 primeiro (com ou sem BOM); o palpite do chardet
# só vale com confiança alta, porque em arquivo curto ele erra feio (um
# ``chisqtable.csv`` recortado saiu "Big5" com 1%). O resto é o que o
# IRaMuTeQ grava: Windows-1252, ou latin-1, que decodifica qualquer byte.
def decodificar(conteudo: bytes) -> str:
    try:
        return conteudo.decode("utf-8-sig")
    except UnicodeDecodeError:
        pass
    palpite = chardet.detect(conteudo[:10000])
    candidatas = (
        [palpite["encoding"]] if (palpite.get("confidence") or 0) >= _CONFIANCA_MINIMA else []
    )
    for codificacao in [*candidatas, "cp1252"]:
        try:
            return conteudo.decode(codificacao)
        except (UnicodeDecodeError, LookupError):
            continue
    return conteudo.decode("latin-1")


# Número com vírgula ou ponto decimal; ``None`` se a célula não é número.
def _numero(celula: str) -> float | None:
    try:
        return float(celula.strip().replace(",", "."))
    except ValueError:
        return None


# Linhas do CSV, com o separador mais frequente da primeira linha.
def _linhas_csv(texto: str) -> list[list[str]]:
    primeira = texto.splitlines()[0] if texto.strip() else ""
    separador = max(";,\t", key=primeira.count)
    linhas = csv.reader(io.StringIO(texto), delimiter=separador)
    return [[c.strip() for c in linha] for linha in linhas if any(c.strip() for c in linha)]


# Todas as células das colunas de dados são números?
def _colunas_numericas(linhas: list[list[str]], inicio: int) -> bool:
    celulas = [c for linha in linhas for c in linha[inicio:] if c]
    return bool(celulas) and all(_numero(c) is not None for c in celulas)


# Cabeçalho do IRaMuTeQ: primeira célula vazia e as demais terminando em
# número ("classe 1"), com χ² em todas as células abaixo.
def _parece_iramuteq(linhas: list[list[str]]) -> bool:
    cabecalho = linhas[0]
    return (
        len(cabecalho) >= 2
        and not cabecalho[0]
        and all(_NUMERO_NO_FIM.search(c) for c in cabecalho[1:])
        and _colunas_numericas(linhas[1:], 1)
    )


# Formato longo: tópico, termo e, opcionalmente, peso numérico; o tópico
# se repete ao longo das linhas.
def _parece_longo(linhas: list[list[str]]) -> bool:
    largura = {len(linha) for linha in linhas}
    if largura == {3}:
        return _colunas_numericas(linhas[1:], 2)
    if largura != {2}:
        return False
    topicos = [linha[0] for linha in linhas[1:]]
    return len(set(topicos)) < len(topicos)


# Formato reconhecido pelo conteúdo; ``.txt`` vai pelo nome.
def detectar_formato(texto: str, nome_arquivo: str) -> str:
    if nome_arquivo.lower().endswith(".txt"):
        return "txt"
    linhas = _linhas_csv(texto)
    if len(linhas) < 2:
        raise coded(ValueError, "externalFormatUnknown")
    if _parece_iramuteq(linhas):
        return "iramuteq"
    if _parece_longo(linhas):
        return "csv_longo"
    if not _colunas_numericas(linhas[1:], 0):
        return "csv_largo"
    raise coded(ValueError, "externalFormatUnknown")


# Termos sem repetição, cada um com o maior peso visto; a ordem é a da
# primeira aparição.
def _sem_repeticao(termos: list[tuple[str, float | None]]) -> list[tuple[str, float | None]]:
    unicos: dict[str, float | None] = {}
    for termo, peso in termos:
        anterior = unicos.get(termo)
        if termo not in unicos or (peso is not None and (anterior is None or peso > anterior)):
            unicos[termo] = peso
    return list(unicos.items())


# Pela ordem do peso quando todos têm peso; senão, pela ordem do arquivo.
def _ordenar(termos: list[tuple[str, float | None]]) -> list[tuple[str, float | None]]:
    if termos and all(peso is not None for _, peso in termos):
        return sorted(termos, key=lambda par: par[1], reverse=True)
    return termos


# Tópico pronto: sem termos vazios, sem repetição e na ordem de relevância.
def _topico(n: int, rotulo: str | None, termos: list[tuple[str, float | None]]) -> TopicoExterno:
    limpos = [(termo.strip(), peso) for termo, peso in termos if termo.strip()]
    return TopicoExterno(n=n, rotulo=rotulo, termos=_ordenar(_sem_repeticao(limpos)))


# IRaMuTeQ (``chisqtable.csv``): uma coluna de χ² por classe. Ficam as
# formas acima do limiar; as variáveis (``*`` e ``-*``) saem sempre.
def _ler_iramuteq(texto: str) -> list[TopicoExterno]:
    linhas = _linhas_csv(texto)
    cabecalho, corpo = linhas[0], linhas[1:]
    formas = [linha for linha in corpo if not linha[0].startswith(("*", "-*"))]
    topicos = []
    for coluna, nome in enumerate(cabecalho[1:], start=1):
        termos = [(linha[0], _numero(linha[coluna])) for linha in formas if len(linha) > coluna]
        significativos = [(t, p) for t, p in termos if p is not None and p > LIMIAR_CHI2]
        topicos.append(_topico(int(_NUMERO_NO_FIM.search(nome).group(1)), nome, significativos))
    return topicos


# CSV largo: cada coluna é um tópico e o cabeçalho é o rótulo.
def _ler_csv_largo(texto: str) -> list[TopicoExterno]:
    linhas = _linhas_csv(texto)
    cabecalho, corpo = linhas[0], linhas[1:]
    return [
        _topico(i, nome or None, [(linha[i - 1], None) for linha in corpo if len(linha) >= i])
        for i, nome in enumerate(cabecalho, start=1)
    ]


# A primeira linha do CSV longo é cabeçalho? Com peso, quando a célula
# do peso não é número; sem peso, quando o tópico dela não se repete.
def _tem_cabecalho_longo(linhas: list[list[str]]) -> bool:
    primeira = linhas[0]
    if len(primeira) == 3:
        return _numero(primeira[2]) is None
    return primeira[0] not in {linha[0] for linha in linhas[1:]}


# Número externo de cada tópico do CSV longo: o próprio valor, quando
# todos são inteiros; senão, a ordem de aparição.
def _numeros_longo(nomes: list[str]) -> dict[str, int]:
    if all(re.fullmatch(r"\d+", nome) for nome in nomes):
        return {nome: int(nome) for nome in nomes}
    return {nome: i for i, nome in enumerate(nomes, start=1)}


# CSV longo: uma linha por termo (tópico, termo, [peso]).
def _ler_csv_longo(texto: str) -> list[TopicoExterno]:
    linhas = _linhas_csv(texto)
    corpo = linhas[1:] if _tem_cabecalho_longo(linhas) else linhas
    grupos: dict[str, list[tuple[str, float | None]]] = {}
    for linha in corpo:
        peso = _numero(linha[2]) if len(linha) > 2 else None
        grupos.setdefault(linha[0], []).append((linha[1], peso))
    numeros = _numeros_longo(list(grupos))
    return [_topico(numeros[nome], nome, termos) for nome, termos in grupos.items()]


# Termos de uma linha do TXT: por vírgula ou ponto e vírgula quando há
# algum (o termo pode ter espaço); senão, por espaço.
def _termos_txt(linha: str) -> list[str]:
    if _SEPARADORES_TXT.search(linha):
        return _SEPARADORES_TXT.split(linha)
    return linha.split()


# TXT: um tópico por linha, na ordem do arquivo.
def _ler_txt(texto: str) -> list[TopicoExterno]:
    linhas = [linha for linha in texto.splitlines() if linha.strip()]
    return [
        _topico(i, None, [(termo, None) for termo in _termos_txt(linha)])
        for i, linha in enumerate(linhas, start=1)
    ]


_LEITORES = {
    "iramuteq": _ler_iramuteq,
    "csv_largo": _ler_csv_largo,
    "csv_longo": _ler_csv_longo,
    "txt": _ler_txt,
}


# Tópicos do arquivo no formato pedido; um arquivo que não se deixa ler
# assim é recusado com o formato no erro.
def _ler_no_formato(texto: str, formato: str) -> list[TopicoExterno]:
    if formato not in _LEITORES:
        raise coded(ValueError, "externalFormatUnknown")
    try:
        return _LEITORES[formato](texto)
    except (IndexError, AttributeError, ValueError) as exc:
        if getattr(exc, "i18n_code", None):
            raise
        raise coded(ValueError, "externalFormatInvalid", format=formato) from exc


# Lê um arquivo de tópicos externos. ``formato`` corrige a detecção
# automática. Recusa o arquivo sem nenhum tópico avaliável: tópicos curtos
# num conjunto válido ficam, e saem só da avaliação (``listas_de_topicos``).
def ler_conjunto(conteudo: bytes, nome_arquivo: str, formato: str | None = None) -> ConjuntoLido:
    texto = decodificar(conteudo)
    formato = formato or detectar_formato(texto, nome_arquivo)
    topicos = sorted(_ler_no_formato(texto, formato), key=lambda t: t.n)
    if not any(len(t.termos) >= MIN_PALAVRAS for t in topicos):
        raise coded(ValueError, "externalNoTopics", min=MIN_PALAVRAS)
    return ConjuntoLido(formato=formato, topicos=topicos)


# Saídas de um termo, uma por pré-processador (um por idioma da execução),
# já com os espaços normalizados.
def _saidas(termo: str, processadores: Sequence) -> list[str]:
    return [" ".join(p.pre_processar_texto(termo).split()) for p in processadores]


# Token e situação de um termo original. Um idioma que o leve a um token
# do corpus basta; os demais casos, em ordem: n-grama, fora do corpus,
# apagado como stopword.
def projetar_termo(
    termo: str, processadores: Sequence, vocabulario: Container[str]
) -> TermoProjetado:
    saidas = _saidas(termo, processadores)
    for saida in saidas:
        if saida and " " not in saida and saida in vocabulario:
            return TermoProjetado(termo, saida, "ok")
    for status, cabe in (("ngrama", lambda s: " " in s), ("fora", bool)):
        saida = next((s for s in saidas if cabe(s)), None)
        if saida:
            return TermoProjetado(termo, saida, status)
    return TermoProjetado(termo, None, "stopword")


# Tokens medíveis de um tópico. Dois originais no mesmo token viram um só,
# com o maior peso, e a ordem é refeita pelo peso.
def _tokens_ok(
    termos: list[TermoProjetado], pesos: list[float | None]
) -> list[tuple[str, float | None]]:
    pares = [(t.token, peso) for t, peso in zip(termos, pesos, strict=True) if t.status == "ok"]
    return _ordenar(_sem_repeticao(pares))


# Projeta um tópico externo no espaço do token do corpus.
def _projetar_topico(
    topico: TopicoExterno, processadores: Sequence, vocabulario: Container[str]
) -> TopicoProjetado:
    termos = [projetar_termo(termo, processadores, vocabulario) for termo, _ in topico.termos]
    pesos = [peso for _, peso in topico.termos]
    return TopicoProjetado(topico.n, topico.rotulo, termos, _tokens_ok(termos, pesos))


# Aviso de uma situação (fora, stopword, n-grama), com a contagem e até
# três exemplos dos termos originais.
def _aviso_de_status(topicos: list[TopicoProjetado], status: str, codigo: str) -> list[dict]:
    originais = list(
        dict.fromkeys(t.original for tp in topicos for t in tp.termos if t.status == status)
    )
    if not originais:
        return []
    exemplos = ", ".join(f"'{termo}'" for termo in originais[:_EXEMPLOS])
    return [coded_message(codigo, count=len(originais), examples=exemplos)]


# Informes da projeção: a cobertura e o que ficou de fora, por motivo. Só
# relatam, sem limiar nem suposição sobre a origem do arquivo: o
# pré-processamento do IATexto pode ser mais rigoroso que o do programa que
# gerou os tópicos (as stopwords, sobretudo), e cobertura baixa não prova
# que o arquivo veio de outro corpus. A tela junta tudo numa nota só.
def _avisos_da_projecao(projecao: ProjecaoDoConjunto) -> list[dict]:
    avisos = []
    for status, codigo in (
        ("stopword", "externalTermsStopwords"),
        ("fora", "externalTermsOutside"),
        ("ngrama", "externalTermsNgrams"),
    ):
        avisos += _aviso_de_status(projecao.topicos, status, codigo)
    if avisos:
        avisos.insert(
            0, coded_message("externalCoverage", coverage=round(projecao.cobertura * 100))
        )
    return avisos


# Projeta o conjunto inteiro. ``processadores`` são os
# ``PreProcessadorTexto`` da última execução (um por idioma) e
# ``vocabulario`` os tokens do corpus processado — o que o gensim conhece.
def projetar(
    topicos: Sequence[TopicoExterno], processadores: Sequence, vocabulario: Container[str]
) -> ProjecaoDoConjunto:
    projecao = ProjecaoDoConjunto(
        [_projetar_topico(t, processadores, vocabulario) for t in topicos]
    )
    projecao.avisos = _avisos_da_projecao(projecao)
    return projecao


__all__ = [
    "FORMATOS",
    "LIMIAR_CHI2",
    "STATUS",
    "ConjuntoLido",
    "ProjecaoDoConjunto",
    "TermoProjetado",
    "TopicoExterno",
    "TopicoProjetado",
    "decodificar",
    "detectar_formato",
    "ler_conjunto",
    "projetar",
    "projetar_termo",
]
