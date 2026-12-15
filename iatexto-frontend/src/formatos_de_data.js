// formatos_de_data.js — catálogo de formatos de data da série temporal,
// espelho de ``iatexto/datas.py``: o id
// que o backend entende e a chave do rótulo em ``common:dateFormats``. A
// ordem é a do seletor da Etapa 08.

export const FORMATO_ORDINAL = "ordinal";

const CATALOGO = [
  ["aaaa-mm-dd", "ymd"],
  ["aaaammdd", "ymdCompact"],
  ["dd/mm/aaaa", "dmy"],
  ["mm/dd/aaaa", "mdy"],
  ["dd/mm/aa", "dmy2"],
  ["mm/dd/aa", "mdy2"],
  ["dd mes aaaa", "dMonY"],
  ["mes dd aaaa", "monDY"],
  ["aaaa-mm", "ym"],
  ["mm/aaaa", "my"],
  ["mes aaaa", "monY"],
  ["aaaa", "y"],
  ["trimestre", "quarter"],
  ["dd/mm", "dm"],
  ["mm/dd", "md"],
  ["dd mes", "dMon"],
  ["mes dd", "monD"],
  ["unix", "unix"],
  ["excel", "excel"],
  [FORMATO_ORDINAL, "ordinal"],
];
const CHAVE = new Map(CATALOGO);

// Os ids do seletor, na ordem do catálogo.
export const FORMATOS_DE_DATA = CATALOGO.map(([id]) => id);

// O rótulo de um formato; um id fora do catálogo (strftime de uma
// configuração antiga) aparece cru.
export function rotuloDoFormato(t, id) {
  const chave = CHAVE.get(id);
  return chave ? t(`common:dateFormats.${chave}`) : id;
}
