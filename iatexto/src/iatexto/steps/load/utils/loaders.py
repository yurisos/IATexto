from __future__ import annotations
import codecs
import csv
import json
import re
from collections.abc import Callable
from io import StringIO
from pathlib import Path
import pandas as pd
from docx import Document
from unidecode import unidecode
from iatexto.i18n import coded

# Leitores de arquivo por formato + helper de encoding. Cada formato tem
# uma função ``_load_<ext>`` e ``load(path)`` despacha por extensão. O
# helper de encoding (``read_text_file`` / ``EmptyTextFileError``) também
# vive aqui pois é usado pelos leitores de texto puro. Módulo utilitário:
# pode ser usado fora do pipeline (notebooks, CLI). Formatos: ``.xlsx``,
# ``.csv`` (sniff de delimitador + encoding), ``.json``, ``.txt``
# (Iramuteq/Alceste) e ``.docx`` (parágrafos via python-docx, parseados
# como Iramuteq). Para adicionar um formato, crie ``_load_<ext>(path) ->
# DataFrame`` e registre a extensão em ``LOADERS``.

# Coluna interna com o código ``-*`` de cada bloco de um corpus do
# IRaMuTeQ. Nome reservado para não colidir com variável do usuário; o
# ``step1c`` a consome e ela nunca chega aos metadados.
COLUNA_CODIGO = "__codigo__"

# Marcas de codificação (BOM) reconhecidas. UTF-32 LE vem antes de UTF-16
# LE porque a marca dele começa com a do outro.
_BOMS = (
    (codecs.BOM_UTF8, "utf-8-sig"),
    (codecs.BOM_UTF32_LE, "utf-32"),
    (codecs.BOM_UTF32_BE, "utf-32"),
    (codecs.BOM_UTF16_LE, "utf-16"),
    (codecs.BOM_UTF16_BE, "utf-16"),
)


# Levantado quando o arquivo de texto de entrada não tem bytes — tipo
# próprio para distinguir "vazio" de "não decodificável" sem parsear a
# mensagem, que inclui o encoding.
class EmptyTextFileError(ValueError):
    pass


# Decodifica bytes de texto sem nunca trocar caractere por "�": BOM,
# UTF-8 estrito, Windows-1252 (o "CSV" do Excel no Windows) e, por fim,
# Latin-1, que aceita qualquer byte. UTF-8 válido por acaso é raríssimo,
# então vem antes. O chardet saiu: a 7.x acerta com confiança ~0,04, o que
# fazia o limiar antigo descartar o palpite, e sem limiar ele chuta longe
# (lê "não" como hebraico cp862 quando há um byte fora do Windows-1252).
def decodificar_texto(raw: bytes) -> str:
    for bom, encoding in _BOMS:
        if raw.startswith(bom):
            return raw.decode(encoding)
    for encoding in ("utf-8", "cp1252"):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            continue
    return raw.decode("latin-1")


# Lê ``path`` como texto (ver ``decodificar_texto``); arquivo sem bytes
# levanta ``EmptyTextFileError``.
def read_text_file(path: str | Path) -> str:
    raw = Path(path).read_bytes()
    if not raw:
        raise coded(EmptyTextFileError, "fileEmpty", file=Path(path).name)
    return decodificar_texto(raw)


# Só a célula vazia é ausente. O padrão do pandas também apagava ``NA``,
# ``N/A``, ``null``, ``None`` e afins: o texto assim era descartado e a
# categoria assim (``NA`` = "não se aplica") sumia do χ² sem aviso. Lido
# literalmente, o valor aparece na Etapa 01 e quem conhece os dados decide.
_SO_VAZIO_E_AUSENTE = {"keep_default_na": False, "na_values": [""]}


# Lê um ``.xlsx`` (thin wrapper sobre ``pandas.read_excel``).
def _load_xlsx(path: Path) -> pd.DataFrame:
    return pd.read_excel(path, **_SO_VAZIO_E_AUSENTE)


# Delimitadores candidatos do CSV (tab cobre TSVs salvos com extensão
# ``.csv``; pipe é raro mas barato de suportar).
_CSV_CANDIDATE_DELIMITERS = ",;\t|"

# Amostra (em chars) para o ``csv.Sniffer`` — grande o bastante para ser
# representativa, pequena o bastante para não carregar arquivos multi-GB.
_CSV_SNIFF_SAMPLE_CHARS = 65536


# Detecta o delimitador do CSV via ``csv.Sniffer``; default ``,`` quando o
# sniffer falha (poucas linhas ou sem delimitador claro).
def _sniff_csv_delimiter(text: str) -> str:
    sample = text[:_CSV_SNIFF_SAMPLE_CHARS]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=_CSV_CANDIDATE_DELIMITERS)
        return dialect.delimiter
    except csv.Error:
        return ","


# Lê um ``.csv`` detectando encoding e delimitador.
def _load_csv(path: Path) -> pd.DataFrame:
    text = read_text_file(path)
    delimiter = _sniff_csv_delimiter(text)
    return pd.read_csv(StringIO(text), sep=delimiter, **_SO_VAZIO_E_AUSENTE)


# Lê um ``.json`` com a mesma detecção de encoding dos outros formatos de
# texto (o ``read_json`` sozinho só aceita UTF-8). Uma lista de registros
# é achatada: objeto aninhado, que tem um valor por linha, vira subcoluna
# ``pai.filho``; lista, que pode ter vários, fica como texto JSON (ver
# ``_listas_como_texto``). Outras formas de JSON seguem para o
# ``read_json``.
def _load_json(path: Path) -> pd.DataFrame:
    texto = read_text_file(path)
    dados = json.loads(texto)
    if isinstance(dados, list) and dados and all(isinstance(r, dict) for r in dados):
        df = _sem_colunas_mae_vazias(pd.json_normalize(dados, sep="."))
    else:
        df = pd.read_json(StringIO(texto))
    return _listas_como_texto(df)


# Tira a coluna ``pai`` que ficou toda vazia ao lado de subcolunas
# ``pai.*``: o ``json_normalize`` a cria quando o campo vem como objeto em
# umas linhas e como ``null`` ou ausente em outras.
def _sem_colunas_mae_vazias(df: pd.DataFrame) -> pd.DataFrame:
    nomes = [str(c) for c in df.columns]
    maes = [
        c
        for c in nomes
        if df[c].isna().all() and any(outro.startswith(f"{c}.") for outro in nomes)
    ]
    return df.drop(columns=maes)


# Célula com lista vira o texto JSON dela, sem escapar acentos. Uma lista
# pode ter vários valores por linha (autores, palavras-chave) e não cabe
# numa coluna sem perder a separação entre os itens; o texto JSON guarda
# exatamente o que veio. Célula com lista também não é hashável e
# quebrava a contagem de valores e a gravação em parquet.
def _listas_como_texto(df: pd.DataFrame) -> pd.DataFrame:
    for coluna in df.columns:
        if df[coluna].map(lambda v: isinstance(v, (list, dict))).any():
            df[coluna] = df[coluna].map(_celula_json_como_texto)
    return df


# Lista ou objeto vira texto JSON; o resto passa intacto.
def _celula_json_como_texto(valor: object) -> object:
    if isinstance(valor, (list, dict)):
        return json.dumps(valor, ensure_ascii=False)
    return valor


# Lê um ``.txt`` no formato Iramuteq.
def _load_txt_iramuteq(path: Path) -> pd.DataFrame:
    return parse_iramuteq(read_text_file(path))


# Lê um ``.docx`` como texto formato Iramuteq: une os parágrafos com
# ``\n`` (tabelas, notas de rodapé e imagens inline são ignoradas).
def _load_docx(path: Path) -> pd.DataFrame:
    doc = Document(str(path))
    raw = "\n".join(paragrafo.text for paragrafo in doc.paragraphs)
    return parse_iramuteq(raw)


# Separador de textos no corpus sem cabeçalho: uma linha só com ``****``,
# inclusive a última do arquivo, sem quebra depois.
_SEPARADOR_SEM_CABECALHO = re.compile(r"\n\*\*\*\*(?:\n|$)")

# Nomes que uma star-variable não pode ter, na forma comparável do
# ``step1c``: o da coluna dos textos e os que a detecção automática da
# coluna de texto reconhece. Com eles, a variável virava o corpus.
_NOMES_RESERVADOS = {"texto", "iatexto", COLUNA_CODIGO}


# Parseia um corpus texto puro Iramuteq/Alceste em DataFrame. Gramática:
# ``**** *VAR_value *FLAG`` abre uma instância (sujeito) com suas
# star-variables (``*FLAG`` sem underscore vira coluna bool); ``-*nome``
# abre um bloco marcado por um CÓDIGO, cujo nome vai para a coluna interna
# ``COLUNA_CODIGO``. Com headers ``****``: uma linha por bloco. Sem
# headers, ver ``_parse_iramuteq_headerless``. O ``step1c`` transforma os
# códigos em fontes de texto, com uma binária por código. As quebras de
# linha do Windows (``\r\n``) e do Mac antigo (``\r``) viram ``\n`` antes
# de tudo: sem isso o separador ``****`` sem cabeçalho não casava. Antepõe
# ``\n`` para que arquivos que abrem direto com ``****`` tokenizem como os
# demais. Arquivo sem nenhum texto levanta ``fileNoTexts``. Exposto para
# uso direto (testes, parsers in-memory).
def parse_iramuteq(arquivo: str) -> pd.DataFrame:
    arquivo = "\n" + arquivo.replace("\r\n", "\n").replace("\r", "\n")
    instancias = arquivo.split("\n**** ")[1:]
    if instancias:
        df = _parse_iramuteq_with_headers(instancias)
    else:
        df = _parse_iramuteq_headerless(arquivo)
    if df.empty:
        raise coded(ValueError, "fileNoTexts")
    return df


# Fallback sem headers ``****``. Linhas ``****`` soltas separam textos, e
# dentro de cada um os ``-*`` abrem blocos como no texto puro. Um ``-*``
# sem texto depois dele (sozinho entre separadores, ou no fim do trecho)
# vale para o texto seguinte. Sem coluna de identificador: ela seria uma
# variável com uma modalidade por texto, e o texto já se identifica pela
# posição. Sem nenhum separador o arquivo é texto puro e vai para
# ``_parse_texto_puro``: a quebra de linha não separa textos.
def _parse_iramuteq_headerless(arquivo: str) -> pd.DataFrame:
    instancias = _SEPARADOR_SEM_CABECALHO.split(arquivo)
    if len(instancias) < 2:
        return _parse_texto_puro(arquivo)
    blocos: list[tuple[str | None, str]] = []
    pendente: str | None = None
    for instancia in instancias:
        pendente = _blocos_sem_cabecalho(instancia, pendente, blocos)
    df = pd.DataFrame(blocos, columns=[COLUNA_CODIGO, "Texto"])
    return df.dropna(axis=1, how="all")


# Acrescenta a ``blocos`` os pares (código, texto) de um trecho entre
# separadores. O primeiro bloco herda ``pendente``, o código de um ``-*``
# anterior que ainda não teve texto. Devolve o código que segue pendente:
# o do último ``-*`` se nada veio depois dele, senão ``None``.
def _blocos_sem_cabecalho(
    instancia: str, pendente: str | None, blocos: list[tuple[str | None, str]]
) -> str | None:
    codigo, linhas = pendente, []
    for linha in instancia.strip().split("\n"):
        if linha.startswith("-*"):
            if any(t.strip() for t in linhas):
                blocos.append((codigo, "\n".join(linhas).strip()))
            codigo, linhas = linha[2:].strip(), []
        else:
            linhas.append(linha)
    if any(t.strip() for t in linhas):
        blocos.append((codigo, "\n".join(linhas).strip()))
        return None
    return codigo


# Texto puro, sem nada que o divida em textos: o arquivo inteiro vira UM
# texto. Marcadores ``-*nome`` são a única divisão: cada um fecha o bloco
# anterior e abre outro com o código ``nome``. As linhas do bloco são
# unidas com ``\n``, para que a segmentação por parágrafo da Etapa 02
# ainda as separe (a rota de quem traz o corpus já segmentado, uma
# unidade por linha). Uma linha por texto deixava a janela deslizante sem
# efeito em transcrições, com uma frase por linha.
def _parse_texto_puro(arquivo: str) -> pd.DataFrame:
    contextos: list[str | None] = []
    textos: list[str] = []
    contexto: str | None = None
    linhas: list[str] = []
    for linha in arquivo.split("\n"):
        if linha.startswith("-*"):
            if linhas:
                contextos.append(contexto)
                textos.append("\n".join(linhas))
            contexto = linha[2:].strip()
            linhas = []
        elif linha.strip():
            linhas.append(linha.strip())
    if linhas:
        contextos.append(contexto)
        textos.append("\n".join(linhas))
    df = pd.DataFrame({COLUNA_CODIGO: contextos, "Texto": textos})
    return df.dropna(axis=1, how="all")


# Parseia a linha de header ``**** *VAR_value *FLAG`` em (metadados, flags).
# ``*VAR_value`` vira ``metadados[VAR] = value``; ``*FLAG`` (sem underscore)
# vira ``metadados[FLAG] = True`` e o nome entra em ``flags`` (vira coluna
# bool depois). Ambos os lados levam ``strip`` — o split em ``*`` preserva
# o espaço que vinha antes do próximo ``*``.
def _parse_star_variables(linha_header: str) -> tuple[dict[str, str | bool], list[str]]:
    metadados: dict[str, str | bool] = {}
    flags: list[str] = []
    for variavel in linha_header.strip().split("*"):
        if variavel.strip() == "":
            continue
        if "_" in variavel:
            chave, valor = variavel.split("_", 1)
            metadados[_nome_de_variavel(chave)] = valor.strip()
        else:
            chave = _nome_de_variavel(variavel)
            metadados[chave] = True
            flags.append(chave)
    return metadados, flags


# Nome final de uma star-variable. Um nome reservado (``*texto_01``,
# ``*Texto_01``, ``*IATexto_x``) ganha o sufixo " (cabeçalho)": sem isso a
# detecção automática tomava a variável pelo corpus, e o usuário não tinha
# como desfazer na Etapa 01, porque o corpus de verdade era renomeado. O
# sufixo não é o " (variável)" do ``step1c``, que renomeia a coluna
# ``Texto`` rebaixada: os dois nomes coincidiriam.
def _nome_de_variavel(chave: str) -> str:
    nome = str(chave).strip()
    comparavel = unidecode(nome).lower().replace(" ", "").replace("_", "")
    if comparavel in _NOMES_RESERVADOS or nome == COLUNA_CODIGO:
        return f"{nome} (cabeçalho)"
    return nome


# Emite um registro por bloco de texto de uma instância, cada um com o
# código do ``-*`` que o abriu. O trecho antes do primeiro ``-*`` vira um
# bloco SEM código (o ``step1c`` o chama de "Sem código"). Bloco só com linhas em branco não vira texto.
def _parse_instance_rows(
    metadados: dict[str, str | bool], linhas_texto: list[str]
) -> list[dict]:
    rows: list[dict] = []
    codigo: str | None = None
    acumulado: list[str] = []
    for linha in linhas_texto:
        if linha.startswith("-*"):
            if any(t.strip() for t in acumulado):
                rows.append(_linha_iramuteq(metadados, codigo, "\n".join(acumulado)))
            acumulado = []
            codigo = linha[2:].strip()
        else:
            acumulado.append(linha)
    if any(t.strip() for t in acumulado):
        rows.append(_linha_iramuteq(metadados, codigo, "\n".join(acumulado)))
    return rows


# Parseia instâncias com header ``****``: por instância, extrai as
# star-variables do cabeçalho e os blocos de texto como registros; ao fim,
# monta UM DataFrame e preenche com False as colunas de flag bool ausentes
# em cada linha. Um DataFrame por bloco seguido de ``concat`` levava 80 s
# em 40 mil blocos; os registros levam décimos. Sem bloco nenhum, devolve
# o DataFrame vazio, que ``parse_iramuteq`` recusa.
def _parse_iramuteq_with_headers(instancias: list[str]) -> pd.DataFrame:
    registros: list[dict] = []
    colunas_bool: list[str] = []
    for instancia in instancias:
        linhas = instancia.strip().split("\n")
        metadados, flags = _parse_star_variables(linhas[0])
        colunas_bool.extend(flags)
        registros.extend(_parse_instance_rows(metadados, linhas[1:]))
    if not registros:
        return pd.DataFrame()
    df = pd.DataFrame.from_records(registros)
    for coluna in df.columns:
        if coluna in colunas_bool:
            df[coluna] = df[coluna].fillna(False).astype(bool)
    if df[COLUNA_CODIGO].isna().all():
        df = df.drop(columns=COLUNA_CODIGO)
    return df


# Registro de um bloco: metadados + código + Texto. O código é ``None`` no
# bloco que não tem ``-*`` acima dele.
def _linha_iramuteq(metadados: dict[str, str | bool], codigo: str | None, texto: str) -> dict:
    return {**metadados, COLUNA_CODIGO: codigo, "Texto": texto}


Loader = Callable[[Path], pd.DataFrame]

# Extensão (lowercase, com ponto) → função loader.
LOADERS: dict[str, Loader] = {
    ".xlsx": _load_xlsx,
    ".csv": _load_csv,
    ".json": _load_json,
    ".txt": _load_txt_iramuteq,
    ".docx": _load_docx,
}


# Despacha para o loader registrado para a extensão de ``path``. Levanta
# ``ValueError`` para extensões não suportadas; falhas dos loaders
# downstream sobem inalteradas para que callers vejam a causa real.
def load(path: Path) -> pd.DataFrame:
    suffix = path.suffix.lower()
    try:
        loader = LOADERS[suffix]
    except KeyError as exc:
        raise ValueError(
            f"Unsupported file format {suffix!r}. Supported: {sorted(LOADERS)}"
        ) from exc
    return loader(path)


__all__ = [
    "COLUNA_CODIGO",
    "LOADERS",
    "EmptyTextFileError",
    "decodificar_texto",
    "load",
    "parse_iramuteq",
    "read_text_file",
]
