from __future__ import annotations
import re
from bisect import bisect_left, bisect_right
from collections import Counter
from dataclasses import dataclass, field, fields
from iatexto.steps.preprocess.clean_regex import padroes_ativos
from iatexto.termos import MARCAS, emojis_do_texto, opcoes_de_termo

# Ajuste de tamanho das sentenças antes da janela (Etapa 02).
#
# A sentença continua sendo a unidade; o corte por ocorrências só entra
# onde ela falha. Cada lado tem seu tratamento: a sentença acima do máximo
# é partida perto do alvo (``partir``), excluída ou mantida; a abaixo do
# mínimo é fundida na anterior (``fundir``), excluída ou mantida. Só a
# LONGA excluída é FRONTEIRA: a janela não a atravessa, então o ajuste
# devolve blocos de sentenças, e cada bloco é janelado à parte. A curta
# excluída apenas sai, e a janela segue pelas sentenças válidas: tirar um
# "Sim." não separa as vizinhas, tirar um bloco longo (menu raspado,
# lista) sim. Toda medida
# é em OCORRÊNCIAS do texto bruto: palavras, incluindo as que a Etapa 02 vai
# ignorar, a mesma base dos ~40 do IRaMuTeQ. Número é conteúdo mas não é
# ocorrência: "2020." é uma sentença de 0 ocorrências, tratada como curta.
# Trecho sem letra nem algarismo ("***", emoji solto, um ">" que o
# sentencizer separou do fim da linha) sai para o registro, mas NÃO é
# fronteira: some sem contar e sem cortar a janela.
#
# A medida é feita sobre o texto LIMPO: o
# que a limpeza da Etapa 02 tira (links, @citações, emojis com a opção
# desligada) não conta nem dá conteúdo, e o texto só de link sai como sem
# conteúdo. O documento guardado continua sendo o original. Palavra
# com símbolo entre letras conta como uma, e com "Emojis como
# conteúdo" ligada cada emoji é uma ocorrência. Ver ``Medida``.

# Letra ou marca combinante: o sinal vocálico do devanágari é parte da
# palavra, e sem ele cada sinal abria uma ocorrência nova.
_LETRA = rf"(?:[^\W\d_]|[{MARCAS}])"
PALAVRA = re.compile(_LETRA + r"+(?:(?:[-'\N{RIGHT SINGLE QUOTATION MARK}]|[*#@&]+)" + _LETRA + "+)*")
_ALFANUMERICO = re.compile(r"[^\W_]")

# Motivos de exclusão de um trecho na Etapa 02.
CURTA, LONGA, SEM_CONTEUDO = "curta", "longa", "sem_conteudo"

# Grupo 1 é o espaço que separa os pedaços: a pontuação fica com o da esquerda.
_FRONTEIRAS = (
    re.compile(r"[;:](\s+)"),
    re.compile(r",(\s+)"),
    re.compile(r"(\s+)"),
)



# O que o ajuste fez, para a Etapa 02 e o relatório. ``curtas`` e
# ``longas`` contam as sentenças do sentencizer fora de [mín, máx],
# qualquer que tenha sido o tratamento; ``excluidas`` e
# ``ocorrencias_excluidas`` dão o peso do que saiu. ``tamanhos`` é a
# distribuição das sentenças ANTES do ajuste (ocorrências → quantas), que
# o histograma da Etapa 02 usa para mover mín e máx sem rodar de novo;
# ``tamanhos_ajustados``, a das unidades que a janela recebeu, para o
# histograma mostrar o efeito do ajuste.
# ``sem_conteudo`` conta os trechos sem letra nem algarismo removidos de
# textos que têm conteúdo; ``textos_sem_conteudo``, os textos inteiros sem
# conteúdo, que não geram documento. Nenhum dos dois entra em ``sentencas``.
# ``tamanhos_documentos`` é a distribuição dos documentos que a segmentação
# gerou, contada enquanto ela os monta, sem medir cada um de novo.
@dataclass
class ContagemSentencas:
    sentencas: int = 0
    curtas: int = 0
    longas: int = 0
    excluidas: int = 0
    ocorrencias: int = 0
    ocorrencias_excluidas: int = 0
    sem_conteudo: int = 0
    textos_sem_conteudo: int = 0
    tamanhos: Counter = field(default_factory=Counter)
    tamanhos_ajustados: Counter = field(default_factory=Counter)
    tamanhos_documentos: Counter = field(default_factory=Counter)

    # Acumula outra contagem nesta (soma campo a campo). As distribuições
    # somam no lugar: ``+`` copiaria a distribuição acumulada a cada texto,
    # e o custo cresceria com o corpus.
    def somar(self, outra: ContagemSentencas) -> None:
        for campo in fields(self):
            atual, extra = getattr(self, campo.name), getattr(outra, campo.name)
            if isinstance(atual, Counter):
                atual += extra
            else:
                setattr(self, campo.name, atual + extra)

    # Só os totais, sem as distribuições.
    def totais(self) -> dict[str, int]:
        return {
            campo.name: getattr(self, campo.name)
            for campo in fields(self)
            if not isinstance(getattr(self, campo.name), Counter)
        }


# Um trecho excluído pela segmentação, com o motivo (``CURTA``,
# ``LONGA`` ou ``SEM_CONTEUDO``).
@dataclass(frozen=True)
class TrechoExcluido:
    trecho: str
    ocorrencias: int
    motivo: str


# O que o ajuste fez com UM texto, para o registro de trechos excluídos e
# as marcas da prévia. ``fundidas`` (curtas que se juntaram a uma vizinha)
# e ``cortes`` (pedaço à esquerda de cada corte de longa) só são anotados
# com ``marcas=True``: o pipeline não os usa e não deve acumulá-los.
@dataclass
class Rastro:
    marcas: bool = False
    excluidos: list[TrechoExcluido] = field(default_factory=list)
    fundidas: list[str] = field(default_factory=list)
    cortes: list[str] = field(default_factory=list)

    # Registra um trecho excluído.
    def excluir(self, trecho: str, ocorrencias: int, motivo: str) -> None:
        self.excluidos.append(TrechoExcluido(trecho, ocorrencias, motivo))


# Como a segmentação mede um trecho: sobre o texto limpo, com os emojis
# contando ou não. A limpeza é aplicada como MÁSCARA (o que sai vira espaço
# do mesmo comprimento), para as posições das palavras continuarem valendo
# no trecho original, onde a sentença longa é partida.
@dataclass(frozen=True)
class Medida:
    padroes: tuple = ()
    emojis: bool = False

    # A medida da configuração (``kwargs_processar_texto`` ou parte dele).
    @classmethod
    def de(cls, kwargs: dict | None) -> Medida:
        kwargs = kwargs or {}
        return cls(tuple(padroes_ativos(kwargs)), opcoes_de_termo(kwargs)[1])

    # O trecho com o que a limpeza tira trocado por espaços.
    def mascarar(self, texto: str) -> str:
        for padrao, _ in self.padroes:
            texto = padrao.sub(lambda m: " " * len(m.group(0)), texto)
        return texto

    # Posição de início de cada ocorrência do trecho, em ordem.
    def inicios(self, texto: str) -> list[int]:
        return self._inicios_no_limpo(self.mascarar(texto))

    def ocorrencias(self, texto: str) -> int:
        return len(self.inicios(texto))

    # O trecho tem letra, algarismo ou (com a opção ligada) emoji depois da
    # limpeza? Sem nenhum deles não é texto.
    def tem_conteudo(self, texto: str) -> bool:
        return self._conteudo_no_limpo(self.mascarar(texto))

    # Ocorrências do trecho, ou ``None`` quando ele não tem conteúdo: as duas
    # perguntas com uma máscara só, que é a parte cara da medida.
    def medir(self, texto: str) -> int | None:
        inicios = self.inicios_com_conteudo(texto)
        return None if inicios is None else len(inicios)

    # ``inicios`` do trecho, ou ``None`` quando ele não tem conteúdo, com uma
    # máscara só. A partição da sentença longa corta sobre essas posições.
    def inicios_com_conteudo(self, texto: str) -> list[int] | None:
        limpo = self.mascarar(texto)
        if not self._conteudo_no_limpo(limpo):
            return None
        return self._inicios_no_limpo(limpo)

    # ``inicios`` sobre um trecho já mascarado.
    def _inicios_no_limpo(self, limpo: str) -> list[int]:
        inicios = [m.start() for m in PALAVRA.finditer(limpo)]
        if self.emojis:
            inicios = sorted(inicios + _inicios_de_emoji(limpo))
        return inicios

    # ``tem_conteudo`` sobre um trecho já mascarado.
    def _conteudo_no_limpo(self, limpo: str) -> bool:
        if _ALFANUMERICO.search(limpo) is not None:
            return True
        return self.emojis and bool(emojis_do_texto(limpo))


def _inicios_de_emoji(texto: str) -> list[int]:
    inicios, desde = [], 0
    for emoji in emojis_do_texto(texto):
        posicao = texto.index(emoji, desde)
        inicios.append(posicao)
        desde = posicao + len(emoji)
    return inicios


# Medida sem limpeza nem emojis, a de quem mede texto avulso.
MEDIDA_BRUTA = Medida()


# Ocorrências (palavras) de um trecho, pela medida dada.
def contar_ocorrencias(texto: str, medida: Medida = MEDIDA_BRUTA) -> int:
    return medida.ocorrencias(texto)


# O trecho tem conteúdo, pela medida dada.
def tem_conteudo(texto: str, medida: Medida = MEDIDA_BRUTA) -> bool:
    return medida.tem_conteudo(texto)


# Barra limites que tornariam o corte impossível: com máx ≥ 2·mín toda
# sentença acima do máx tem ao menos um corte com os dois lados ≥ mín.
def validar_limites(minimo: int, alvo: int, maximo: int) -> None:
    if maximo < 2 * minimo:
        raise ValueError(
            f"Ocorrências máximas por sentença ({maximo}) precisam ser ao menos o dobro das mínimas ({minimo})."
        )
    if not minimo <= alvo <= maximo:
        raise ValueError(
            f"O alvo do corte ({alvo}) precisa ficar entre as ocorrências mínimas ({minimo}) e máximas ({maximo})."
        )


# Valida os limites que o tratamento escolhido usa: o corte só existe com
# ``partir``; sem ele, basta mín ≤ máx quando os dois lados agem.
def validar_tratamento(curtas: str, longas: str, minimo: int, alvo: int, maximo: int) -> None:
    if longas == "partir":
        validar_limites(minimo, alvo, maximo)
    elif curtas != "manter" and longas != "manter" and minimo > maximo:
        raise ValueError(
            f"Ocorrências mínimas por sentença ({minimo}) não podem passar das máximas ({maximo})."
        )


# Posições (início, fim) do espaço de cada candidato a corte, por classe,
# na ordem de preferência.
def _candidatos(sentenca: str) -> list[tuple[list[int], list[int]]]:
    classes = []
    for padrao in _FRONTEIRAS:
        casos = list(padrao.finditer(sentenca))
        classes.append(([m.start(1) for m in casos], [m.end(1) for m in casos]))
    return classes


# Faixa de tamanho do pedaço da esquerda aceita em cada classe. A
# pontuação só tem preferência perto do alvo (50%–150%): uma vírgula logo
# depois do mínimo daria um pedaço mínimo. O espaço vale em [mín, máx].
def _faixas(minimo: int, alvo: int, maximo: int) -> tuple[tuple[int, int], ...]:
    perto = (max(minimo, -(-alvo // 2)), min(maximo, alvo * 3 // 2))
    return (perto, perto, (minimo, maximo))


# Candidato da classe mais próximo do alvo, com esquerda em ``faixa`` e
# direita ≥ mín. As posições válidas saem por bisect, sem varrer a sentença.
def _melhor_na_classe(posicoes, fins, inicios, base, faixa, minimo, alvo):
    de_tamanho, ate_tamanho = faixa
    if de_tamanho > ate_tamanho:
        return None
    de = inicios[base + de_tamanho - 1]
    ate = inicios[min(base + ate_tamanho, len(inicios) - 1)]
    melhor = None
    for k in range(bisect_right(posicoes, de), bisect_right(posicoes, ate)):
        esquerda = bisect_left(inicios, posicoes[k]) - base
        direita = len(inicios) - bisect_left(inicios, fins[k])
        if esquerda <= ate_tamanho and direita >= minimo:
            distancia = abs(esquerda - alvo)
            if melhor is None or distancia < melhor[0]:
                melhor = (distancia, posicoes[k], fins[k])
    return melhor


# Melhor corte a partir da palavra ``base``: o da primeira classe que
# tiver candidato na sua faixa.
def _melhor_corte(classes, faixas, inicios, base, minimo, alvo):
    for (posicoes, fins), faixa in zip(classes, faixas, strict=True):
        melhor = _melhor_na_classe(posicoes, fins, inicios, base, faixa, minimo, alvo)
        if melhor:
            return melhor[1], melhor[2]
    return None


# Parte uma sentença acima do máximo em pedaços de até ``maximo``
# ocorrências, cortando perto de ``alvo``. Sentença dentro do limite
# volta inteira.
def partir_sentenca_longa(
    sentenca: str, minimo: int, alvo: int, maximo: int, medida: Medida = MEDIDA_BRUTA
) -> list[str]:
    pedacos = _partir_medida(sentenca, medida.inicios(sentenca), minimo, alvo, maximo)
    return [pedaco for pedaco, _ in pedacos]


# ``partir_sentenca_longa`` sobre as posições das ocorrências já medidas,
# devolvendo ``(pedaço, ocorrências)``. O pedaço conta as ocorrências que
# começam dentro dele: o corte cai num espaço, que nem palavra nem padrão
# da limpeza atravessa, então medir o pedaço sozinho daria o mesmo número.
def _partir_medida(
    sentenca: str, inicios: list[int], minimo: int, alvo: int, maximo: int
) -> list[tuple[str, int]]:
    if len(inicios) <= maximo:
        return [(sentenca, len(inicios))]
    classes, faixas = _candidatos(sentenca), _faixas(minimo, alvo, maximo)
    trechos, inicio, base = [], 0, 0
    while len(inicios) - base > maximo:
        corte = _melhor_corte(classes, faixas, inicios, base, minimo, alvo)
        if corte is None:
            break
        trechos.append((inicio, corte[0]))
        inicio, base = corte[1], bisect_left(inicios, corte[1])
    trechos.append((inicio, len(sentenca)))
    return [
        (pedaco, bisect_left(inicios, fim) - bisect_left(inicios, de))
        for de, fim in trechos
        if (pedaco := sentenca[de:fim].strip())
    ]


# Funde cada unidade abaixo do mínimo na ANTERIOR. A seguinte só recebe a
# curta quando ela abre o texto ou quando a anterior passaria do máximo;
# se as duas passariam, a curta fica sozinha. A anterior porque a curta
# quase sempre reage ao que veio antes: resposta, fecho de citação, resumo.
# ``fundidas``, se dada, recebe cada curta que de fato se juntou a outra.
def fundir_sentencas_curtas(
    unidades: list[str],
    minimo: int,
    maximo: int,
    fundidas: list[str] | None = None,
    medida: Medida = MEDIDA_BRUTA,
) -> list[str]:
    medidas = [(u, medida.ocorrencias(u)) for u in unidades]
    return [u for u, _ in _fundir_medidas(medidas, minimo, maximo, fundidas)]


# ``fundir_sentencas_curtas`` sobre pares ``(unidade, ocorrências)`` já
# medidos, devolvendo os pares fundidos. A unidade fundida tem a SOMA das
# ocorrências das partes: elas se juntam por um espaço, e nem palavra nem
# padrão da limpeza atravessa espaço, então medir de novo daria o mesmo.
def _fundir_medidas(
    medidas: list[tuple[str, int]], minimo: int, maximo: int, fundidas: list[str] | None = None
) -> list[tuple[str, int]]:
    saida: list[tuple[str, int]] = []
    pendente = None
    for i, (original, n) in enumerate(medidas):
        unidade = original
        if pendente:
            unidade, n, pendente = f"{pendente[0]} {unidade}", pendente[1] + n, None
        if n >= minimo:
            saida.append((unidade, n))
            continue
        if saida and saida[-1][1] + n <= maximo:
            saida[-1] = (f"{saida[-1][0]} {unidade}", saida[-1][1] + n)
        elif i + 1 < len(medidas) and n + medidas[i + 1][1] <= maximo:
            pendente = (unidade, n)
        else:
            saida.append((unidade, n))
            continue
        if fundidas is not None:
            fundidas.append(original)
    return saida


# A sentença sai pelo tratamento do seu lado?
def _excluida(n: int, curtas: str, longas: str, minimo: int, maximo: int) -> bool:
    return (n < minimo and curtas == "excluir") or (n > maximo and longas == "excluir")


# Ajuste completo das sentenças de um trecho: devolve os blocos (a
# longa excluída fecha um bloco; a curta excluída não) e a contagem. As longas são partidas antes de
# as curtas serem fundidas, para que a sobra curta de um corte também seja
# absorvida; a fusão não atravessa a fronteira de um bloco. O trecho sem
# conteúdo sai para o registro sem fechar o bloco (marcador de fim de
# linha, como "texto.>", partia cada linha num bloco e a janela nunca
# crescia) e fica fora da contagem de sentenças e da distribuição.
def ajustar_tamanho(
    sentencas: list[str], curtas: str, longas: str, minimo: int, alvo: int, maximo: int,
    rastro: Rastro | None = None,
    medida: Medida = MEDIDA_BRUTA,
) -> tuple[list[list[str]], ContagemSentencas]:
    blocos, contagem = ajustar_tamanho_medido(
        sentencas, curtas, longas, minimo, alvo, maximo, rastro, medida
    )
    return [[unidade for unidade, _ in bloco] for bloco in blocos], contagem


# ``ajustar_tamanho`` com cada unidade dos blocos ao lado das suas
# ocorrências, ``(unidade, ocorrências)``. Cada sentença é mascarada uma vez
# só: a partição corta sobre as posições dessa medida, e a contagem segue
# junto pela fusão e pela janela (que somam as partes) em vez de ser refeita
# a cada passo. A máscara da limpeza é a parte cara da medida.
def ajustar_tamanho_medido(
    sentencas: list[str], curtas: str, longas: str, minimo: int, alvo: int, maximo: int,
    rastro: Rastro | None = None,
    medida: Medida = MEDIDA_BRUTA,
) -> tuple[list[list[tuple[str, int]]], ContagemSentencas]:
    rastro = rastro if rastro is not None else Rastro()
    contagem = ContagemSentencas()
    blocos: list[list[tuple[str, int]]] = [[]]
    for sentenca in sentencas:
        inicios = medida.inicios_com_conteudo(sentenca)
        if inicios is None:
            contagem.sem_conteudo += 1
            rastro.excluir(sentenca, 0, SEM_CONTEUDO)
            continue
        n = len(inicios)
        _contar_sentenca(contagem, n, minimo, maximo)
        if _excluida(n, curtas, longas, minimo, maximo):
            contagem.excluidas += 1
            contagem.ocorrencias_excluidas += n
            rastro.excluir(sentenca, n, CURTA if n < minimo else LONGA)
            if n > maximo:
                blocos.append([])
        elif n > maximo and longas == "partir":
            pedacos = _partir_medida(sentenca, inicios, minimo, alvo, maximo)
            if rastro.marcas:
                rastro.cortes.extend(pedaco for pedaco, _ in pedacos[:-1])
            blocos[-1].extend(pedacos)
        else:
            blocos[-1].append((sentenca, n))
    if curtas == "fundir":
        fundidas = rastro.fundidas if rastro.marcas else None
        blocos = [_fundir_medidas(bloco, minimo, maximo, fundidas) for bloco in blocos]
    contagem.tamanhos_ajustados = Counter(n for bloco in blocos for _, n in bloco)
    return [bloco for bloco in blocos if bloco], contagem


# Soma uma sentença com conteúdo à contagem.
def _contar_sentenca(contagem: ContagemSentencas, n: int, minimo: int, maximo: int) -> None:
    contagem.sentencas += 1
    contagem.curtas += n < minimo
    contagem.longas += n > maximo
    contagem.ocorrencias += n
    contagem.tamanhos[n] += 1
