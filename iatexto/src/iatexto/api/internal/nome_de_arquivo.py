from __future__ import annotations
import re
import unicodedata
from datetime import datetime

# Nome dos arquivos que o usuário baixa: ``<projeto>_<vista>[_<recorte>]_<AAAAMMDD-HHMM>.<ext>``.
#
# Espelho de ``iatexto-frontend/src/exports/arquivos.js``: o backend
# nomeia o que manda pelo ``Content-Disposition`` e o front nomeia o que
# gera sozinho, e os dois têm de sair iguais.

PROJETO_MAX = 24
RECORTE_MAX = 12
NOME_MAX = 80
PROJETO_RESERVA = "projeto"


# Sem acento, minúsculas, cada sequência que não é letra ou dígito vira um
# hífen. Também impede injeção de cabeçalho por aspas ou CRLF no nome.
def slug(texto: object) -> str:
    norm = unicodedata.normalize("NFKD", str(texto or "")).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^a-zA-Z0-9]+", "-", norm).strip("-").lower()


# Corta em ``limite`` caracteres no fim de uma palavra; uma palavra só,
# maior que o limite, é cortada no meio.
def cortar_em_palavra(texto: str, limite: int) -> str:
    if len(texto) <= limite:
        return texto
    corte = texto[: limite + 1]
    fim = corte.rfind("-")
    return (corte[:fim] if fim > 0 else texto[:limite]).strip("-")


# Recorte em uma ou várias partes (``t03``, ``r2``, máscara, ``completo``),
# cada uma com no máximo ``RECORTE_MAX`` caracteres.
def _partes_do_recorte(recorte: str | list[str] | tuple[str, ...] | None) -> list[str]:
    if not recorte:
        return []
    brutas = [recorte] if isinstance(recorte, str) else list(recorte)
    return [p for p in (cortar_em_palavra(slug(b), RECORTE_MAX) for b in brutas) if p]


# Monta o nome. A hora vai até o minuto: duas exportações no mesmo minuto
# têm o mesmo nome e a janela "Salvar como" pergunta antes de sobrescrever.
# Acima de ``NOME_MAX`` encurta a vista e o recorte, nunca a data.
def nome_de_arquivo(
    projeto: str | None,
    vista: str,
    extensao: str,
    recorte: str | list[str] | tuple[str, ...] | None = None,
    agora: datetime | None = None,
) -> str:
    base = cortar_em_palavra(slug(projeto), PROJETO_MAX) or PROJETO_RESERVA
    meio = "_".join([p for p in [slug(vista), *_partes_do_recorte(recorte)] if p])
    data = (agora or datetime.now()).strftime("%Y%m%d-%H%M")
    extensao = slug(extensao) or "bin"
    folga = NOME_MAX - len(base) - len(data) - len(extensao) - 3
    if meio and len(meio) > folga:
        meio = meio[: max(folga, 1)].strip("-_")
    partes = [base, meio, data] if meio else [base, data]
    return f"{'_'.join(partes)}.{extensao}"


__all__ = ["cortar_em_palavra", "nome_de_arquivo", "slug"]
