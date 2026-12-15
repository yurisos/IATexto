// exports/graficos_proprios.js — os dados dos gráficos que o app desenha
// em SVG: o histograma de tamanho da Etapa 02, o histograma dos não
// classificados e o dendrograma de corte da Etapa 07. O front já tem os
// dados inteiros; o backend só escreve o arquivo com o "Sobre"
// (``baixarTabelas``).

import { numeroDeExibicao } from "../topicos.js";
import { agrupar, folhasPorNo } from "../dendrograma_corte.js";
import { baixarTabelas, rotuloDoExport, tabela } from "./tabelas.js";

const param = (chave) => rotuloDoExport(`params.${chave}`);
const sim = (v) => rotuloDoExport(v ? "cols.yes" : "cols.no");

// Faixa de um tamanho de sentença diante do mínimo e do máximo.
function faixaDaSentenca(n, unit) {
  if (n < unit.sentenceMin) return rotuloDoExport("cols.zoneBelow");
  if (n > unit.sentenceMax) return rotuloDoExport("cols.zoneAbove");
  return rotuloDoExport("cols.zoneInside");
}

// Histograma de tamanho (Etapa 02), na visão da tela. ``original`` e
// ``ajustadas`` são pares [ocorrências, quantos]; as ajustadas só existem
// na visão de sentenças depois do ajuste.
function baixarHistogramaDaSegmentacao(backend, { sentencas, original, ajustadas, unit }, formato) {
  const porTamanho = new Map(original.map(([n, c]) => [n, { n, original: c, ajustada: 0 }]));
  for (const [n, c] of ajustadas || []) {
    if (!porTamanho.has(n)) porTamanho.set(n, { n, original: 0, ajustada: 0 });
    porTamanho.get(n).ajustada = c;
  }
  const linhasOrdenadas = [...porTamanho.values()].sort((a, b) => a.n - b.n);
  const colunas = sentencas
    ? ["size", "sentences", ...(ajustadas ? ["adjustedSentences"] : []), "zone"]
    : ["size", "documents"];
  const linhas = linhasOrdenadas.map((l) =>
    sentencas
      ? [l.n, l.original, ...(ajustadas ? [l.ajustada] : []), faixaDaSentenca(l.n, unit)]
      : [l.n, l.original],
  );
  const parametros = [[param("histView"), param(sentencas ? "viewSentences" : "viewDocuments")]];
  if (sentencas) {
    parametros.push(
      [param("minSize"), unit.sentenceMin],
      [param("maxSize"), unit.sentenceMax],
      [param("shortTreatment"), param(unit.shortSentences)],
      [param("longTreatment"), param(unit.longSentences)],
    );
  }
  return baixarTabelas(
    backend,
    { vista: "segmentationHistogram", parametros, tabelas: [tabela("distribution", colunas, linhas)] },
    formato,
  );
}

// Histograma dos não classificados (Etapa 07): a similaridade de cada
// documento não classificado ao tópico mais próximo, da maior para a
// menor, e se o limiar atual o realoca.
function baixarHistogramaDeOutliers(backend, { similaridades, topicos, limiar, referencia }, formato) {
  const linhas = similaridades
    .map((s, i) => [Math.round(s * 10000) / 10000, numeroDeExibicao(topicos[i]), sim(s >= limiar)])
    .sort((a, b) => b[0] - a[0]);
  return baixarTabelas(
    backend,
    {
      vista: "outliersHistogram",
      parametros: [
        [param("threshold"), limiar],
        [param("reference"), referencia == null ? null : Math.round(referencia * 10000) / 10000],
        [param("unclassified"), similaridades.length],
      ],
      tabelas: [tabela("unclassified", ["similarity", "nearestTopic", "reassigned"], linhas)],
    },
    formato,
  );
}

// Rótulo de um ramo nas fusões: o tópico (folha) ou "Fusão k".
function rotuloDoRamo(dados, i) {
  const nFolhas = dados.leaves.length;
  if (i < nFolhas) return numeroDeExibicao(dados.leaves[i].n);
  return `${rotuloDoExport("cols.merge")} ${i - nFolhas + 1}`;
}

// Dendrograma de corte (Etapa 07): folhas na ordem da figura, fusões com
// a distância e os tópicos abaixo de cada uma, e o grupo de cada tópico no
// corte da tela.
function baixarDendrogramaDeCorte(backend, { dados, distancia, nResultante }, formato) {
  const nFolhas = dados.leaves.length;
  const nos = folhasPorNo(dados);
  const ordem = nos[nFolhas + dados.joins.length - 1] || [];
  const { grupoDaFolha, posicaoFinal } = agrupar(dados, distancia);
  const folhas = ordem.map((i, pos) => {
    const lf = dados.leaves[i];
    return [pos + 1, numeroDeExibicao(lf.n), lf.label, lf.n_documents, lf.share_pct];
  });
  const fusoes = dados.joins.map((j, k) => [
    k + 1,
    rotuloDoRamo(dados, j.a),
    rotuloDoRamo(dados, j.b),
    j.distance,
    nos[nFolhas + k].map((i) => numeroDeExibicao(dados.leaves[i].n)).join(" "),
  ]);
  const grupos = ordem.map((i) => {
    const lf = dados.leaves[i];
    return [numeroDeExibicao(lf.n), lf.label, posicaoFinal.get(grupoDaFolha[i]) + 1];
  });
  const chd = dados.method === "chd";
  return baixarTabelas(
    backend,
    {
      vista: "cutDendrogram",
      parametros: [
        [param("tree"), param(chd ? "treeChd" : "treeSimilarity")],
        ...(chd ? [] : [[param("cut"), distancia]]),
        [param("topicsAfter"), nResultante],
      ],
      tabelas: [
        tabela("leaves", ["order", "topicNumber", "topicLabel", "documents", "pctDocuments"], folhas),
        tabela("merges", ["merge", "branchA", "branchB", "distance", "topics"], fusoes),
        tabela("cutGroups", ["topicNumber", "topicLabel", "group"], grupos),
      ],
    },
    formato,
  );
}

export { baixarDendrogramaDeCorte, baixarHistogramaDaSegmentacao, baixarHistogramaDeOutliers };
