from __future__ import annotations
import csv
import io
import zipfile
from typing import TYPE_CHECKING
from iatexto.api.internal.coherence import modelo_editavel
from iatexto.i18n import tr
from iatexto.steps.model.utils.coherence import FONTES
from iatexto.topic_display import numero_de_exibicao

if TYPE_CHECKING:
    from iatexto.api.internal.store import JobSession

# Exportação das listas de termos de cada tópico, uma por vocabulário, no
# formato longo que a importação de tópicos externos lê (``csv_longo``:
# tópico, termo, peso).
#
# Leva os três vocabulários do IATexto e o C-TF-IDF que o BERTopic calcula
# no ajuste. O C-TF-IDF não aparece mais no app; é por aqui que quem quiser
# compará-lo o leva para fora ou o reimporta como conjunto externo.
#
# CSV internacional (vírgula e ponto decimal), porque o destino é outro
# programa ou a própria importação, não uma planilha.

# Vocabulário -> (atributo do modelo, nome do arquivo no .zip).
ARQUIVOS: dict[str, tuple[str, str]] = {
    "ntfidf": (FONTES["ntfidf"], "n-tf-idf.csv"),
    "nsimi": (FONTES["nsimi"], "n-simi.csv"),
    "chi2": (FONTES["chi2"], "chi2.csv"),
    "ctfidf": ("topicos_bertopic", "c-tf-idf.csv"),
}


# Listas de um vocabulário (``{n: [(termo, peso)]}``); o χ² é calculado na
# primeira vez, como na coerência.
def _topicos(modelo, fonte: str) -> dict:
    if fonte == "chi2" and getattr(modelo, "topicos_chi2", None) is None:
        modelo.set_topicos_chi2()
    return getattr(modelo, ARQUIVOS[fonte][0], None) or {}


# Linhas do CSV de um vocabulário, na numeração do usuário e sem os não
# classificados nem termos vazios.
def _linhas(topicos: dict) -> list[tuple[int, str, float]]:
    linhas = []
    for topico, termos in sorted(topicos.items()):
        numero = numero_de_exibicao(topico)
        if numero is None:
            continue
        linhas += [(numero, termo, round(float(peso), 6)) for termo, peso in termos if termo]
    return linhas


# Texto do CSV de um vocabulário, com cabeçalho.
def _csv(cabecalho: list[str], linhas: list[tuple[int, str, float]]) -> str:
    saida = io.StringIO()
    escritor = csv.writer(saida, lineterminator="\n")
    escritor.writerow(cabecalho)
    escritor.writerows(linhas)
    return saida.getvalue()


# Texto traduzido de uma chave do export.
def _t(lang: str | None, chave: str) -> str:
    return tr(lang, f"exports:vocabularies.{chave}")


# Nome do arquivo (sem extensão) e bytes do .zip com um CSV por
# vocabulário. Vocabulário sem nenhuma lista fica de fora. A Etapa 06
# congelada recusa, porque o modelo vivo já é o refinado.
def vocabularios_zip(session: JobSession, scope: str, lang: str | None) -> tuple[str, bytes]:
    modelo = modelo_editavel(session, scope)
    cabecalho = [_t(lang, "colTopic"), _t(lang, "colTerm"), _t(lang, "colWeight")]
    memoria = io.BytesIO()
    with zipfile.ZipFile(memoria, "w", zipfile.ZIP_DEFLATED) as pacote:
        for fonte, (_, nome) in ARQUIVOS.items():
            linhas = _linhas(_topicos(modelo, fonte))
            if linhas:
                pacote.writestr(nome, _csv(cabecalho, linhas))
    chave_escopo = "scopeFileInitial" if scope == "initial" else "scopeFileFinal"
    escopo = tr(lang, f"exports:coherenceCsv.{chave_escopo}")
    return f"{_t(lang, 'file')}-{escopo}", memoria.getvalue()


__all__ = ["ARQUIVOS", "vocabularios_zip"]
