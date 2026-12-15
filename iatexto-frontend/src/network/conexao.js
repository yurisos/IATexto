// conexao.js — nota de conexão no cabeçalho das três redes.
//
// A rede liga só os pares acima do corte, e com poucos nós ela pode sair
// em pedaços. O cabeçalho avisa: "N componentes" quando a rede está
// partida, "N pontes" quando "Manter a rede conectada" acrescentou pontes,
// e os dois quando sobram pedaços mesmo com as pontes (na NPMI e na
// coocorrência, grupo sem coocorrência com os outros fica separado). Rede
// inteira e sem pontes não diz nada: o normal não precisa de aviso.
//
// Com comunidades, a nota leva também a modularidade Q da partição (duas
// casas): é o número que diz se as cores das comunidades separam grupos
// de fato ou só repartem uma rede sem estrutura nítida.

import { localeUi } from "../i18n/index.js";

// Texto da nota, ou ``null`` quando não há o que dizer. ``t`` é o tradutor
// do namespace ``network``.
function notaDeConexao(data, t) {
  const componentes = Number(data?.n_components ?? 0);
  const pontes = Number(data?.n_bridges ?? 0);
  const partes = [];
  if (pontes > 0) partes.push(t("form.nBridges", { count: pontes }));
  if (componentes > 1) partes.push(t("form.nComponents", { count: componentes }));
  if (data?.modularity != null) partes.push(t("form.modularity", { value: casasFixas(data.modularity) }));
  return partes.length ? partes.join(" · ") : null;
}

// Número com duas casas decimais no idioma da interface.
function casasFixas(valor) {
  return Number(valor).toLocaleString(localeUi(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export { notaDeConexao };
