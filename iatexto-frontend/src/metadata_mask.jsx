// metadata_mask.jsx — a máscara de metadado na ponta que exibe
//
// As máscaras de vocabulário e de metadado se resolvem em quem desenha, não no payload: o payload continua canônico, e
// é isso que mantém válidos o cache, a comparação entre execuções e os
// layouts de rede persistidos, todos chaveados pela string canônica.
//
// Aqui o "quem desenha" é plural — linha de metadados, filtro do corpus,
// rede tripartite, cards, modais, plano da AC, hover do UMAP e as duas
// tabelas de χ². Este módulo é a fonte única para todos eles: um contexto
// carrega a tabela uma vez por projeto e ``useMetadataLabel`` devolve a
// função de tradução.
//
// Duas travas que o levantamento das superfícies deixou explícitas:
//
//   1. A máscara troca **só o que se lê**. O que viaja como CHAVE continua
//      canônico — o filtro da aba Corpus casa por igualdade exata da
//      string composta, e o viewer standalone faz o mesmo em
//      ``staticApi.js``. Traduzir uma chave esvaziaria o filtro em
//      silêncio.
//   2. Dois rótulos podem atingir a mesma modalidade: o dela e o do NOME
//      da variável, que é uma entrada própria da máscara. O da modalidade
//      nomeia a linha INTEIRA e ganha; o do nome é a base de quem não tem
//      rótulo próprio, composta na forma canônica ``Coluna: valor`` (a
//      mesma na análise e na descritiva).
//   3. Sem máscara ativa a função é a **identidade, e sempre a mesma
//      referência**. Quem a repassa a um gerador de figura a tem numa
//      lista de dependências; uma função nova a cada render redesenharia
//      Plotly à toa.

import React from "react";
import { useMascaraMudou } from "./mask_bus.js";

const MetadataMaskContext = React.createContext(null);

const IDENTIDADE = (bruto) => bruto;

const PAR_INTACTO = (composto, variavel, categoria) => [variavel, categoria];

// A forma canônica do composto de uma modalidade, com o nome de variável
// que estiver valendo. É o que a superfície desenha sem máscara, e é o que
// o editor oferece como ponto de partida do campo.
//
// A booleana é o nome puro: o χ² a testa sem sufixo de modalidade. Análise
// e descritiva têm o mesmo formato, ``Coluna: valor`` (``chi2.rotulo_da_categoria``
// no backend); ``group`` segue na assinatura porque os chamadores o passam.
// eslint-disable-next-line no-unused-vars
function comporComposto(nome, entrada, group) {
  if (entrada.boolean || !entrada.label) return nome;
  return `${nome}: ${entrada.label}`;
}

// O texto final de uma modalidade, com os DOIS rótulos que podem atingi-la.
//
// O rótulo da modalidade nomeia o composto INTEIRO, e não só a metade
// direita dele: o campo do editor nasce preenchido com o composto canônico,
// então o que o usuário deixou ali é a linha que ele quer ler — com o nome
// da variável na frente se ele o manteve, sem ele se o apagou.
//
// O rótulo do nome da variável é a base de quem não tem rótulo próprio, e
// só vale para essas: alcança as modalidades todas de uma vez sem
// sobrescrever o que foi escrito uma a uma.
//
// ``null`` quando a máscara não nomeia nenhum dos dois — é isso que mantém
// a tabela pequena e a identidade barata de detectar.
function textoDaModalidade(variavel, entrada, rotulos) {
  const rotuloMod = rotulos[entrada.key];
  if (rotuloMod) return rotuloMod;
  const rotuloVar = rotulos[variavel.key];
  return rotuloVar ? comporComposto(rotuloVar, entrada, variavel.group) : null;
}

// As três tabelas que a exibição consulta, espelhando
// ``metadata_inventory.MascaraDeMetadado`` do backend:
//
//     compostos     display → texto final, para as superfícies que
//                   desenham UMA string ("Sec_pol", "Idade: 34")
//     modalidades   display → só o rótulo da modalidade
//     variaveis     nome da variável → só o rótulo do nome
//
// As duas últimas existem para a tabela de variáveis associadas, a única
// superfície que recebe o par (variável, categoria) já separado.
function montarTabela(inventario, rotulos) {
  const marcados = rotulos || {};
  const compostos = new Map();
  const modalidades = new Map();
  const variaveis = new Map();
  for (const variavel of (inventario && inventario.variables) || []) {
    const rotuloVar = marcados[variavel.key];
    if (rotuloVar) variaveis.set(variavel.name, rotuloVar);
    for (const entrada of variavel.values) {
      const rotuloMod = marcados[entrada.key];
      if (rotuloMod) modalidades.set(entrada.display, rotuloMod);
      const final = textoDaModalidade(variavel, entrada, marcados);
      if (final) compostos.set(entrada.display, final);
    }
  }
  return compostos.size ? { compostos, modalidades, variaveis } : null;
}

// Os rótulos que o usuário deu às variáveis na Etapa 01, no formato de uma
// máscara: a chave do nome da variável (``*coluna``) aponta para o rótulo.
// O cálculo usa sempre a coluna original; o rótulo é só exibição, e por
// isso renomear na Etapa 01 não invalida etapa nenhuma. Espelha
// ``metadata_inventory.rotulos_base_de_metadado`` do backend.
function rotulosDaEtapa01(variaveis) {
  const rotulos = {};
  for (const v of variaveis || []) {
    const nome = (v.name || "").trim();
    if (v.column && nome && nome !== v.column && v.type !== "texto") rotulos[`*${v.column}`] = nome;
  }
  return rotulos;
}

// Carrega inventário e escopo de metadado da máscara ativa. Os rótulos da
// Etapa 01 (``rotulosBase``) entram por baixo: valem para o nome de
// variável que a máscara não nomeou. Degrada para identidade sem dizer
// nada quando não há rótulo nenhum, quando o projeto não tem metadados ou
// quando o backend não tem as rotas.
function MetadataMaskProvider({ backend, rotulosBase = null, children }) {
  const [dados, setDados] = React.useState(null);
  const api = backend.api;
  const id = backend.project && backend.project.id;
  const chaveBase = JSON.stringify(rotulosBase || {});
  const temBase = chaveBase !== "{}";

  const carregar = React.useCallback(() => {
    if (!id || !api.getMetadataLabels || !api.getMasks || !api.getMaskScope) {
      setDados(null);
      return Promise.resolve();
    }
    return api
      .getMasks(id)
      .then((doc) => {
        const ativa = doc && doc.active;
        if (!ativa && !temBase) return null;
        return Promise.all([
          api.getMetadataLabels(id),
          ativa ? api.getMaskScope(id, ativa, "metadata") : null,
        ]);
      })
      .then((res) => setDados(res ? { inventario: res[0], mascara: (res[1] && res[1].labels) || {} } : null))
      .catch(() => setDados(null));
  }, [api, id, temBase]);

  React.useEffect(() => {
    carregar();
  }, [carregar]);
  useMascaraMudou(carregar);

  const tabela = React.useMemo(
    () => (dados ? montarTabela(dados.inventario, { ...JSON.parse(chaveBase), ...dados.mascara }) : null),
    [dados, chaveBase],
  );
  const valor = React.useMemo(() => ({ tabela }), [tabela]);
  return <MetadataMaskContext.Provider value={valor}>{children}</MetadataMaskContext.Provider>;
}

// A tradução de um rótulo composto de metadado. Fora do provider, ou sem
// máscara, é a identidade.
function useMetadataLabel() {
  const ctx = React.useContext(MetadataMaskContext);
  const tabela = ctx && ctx.tabela;
  return React.useMemo(
    () => (tabela ? (bruto) => tabela.compostos.get(bruto) || bruto : IDENTIDADE),
    [tabela],
  );
}

// A máscara num par (variável, categoria) que já veio separado do backend.
// Fora do provider, ou sem máscara, devolve o par intacto.
function useMetadataPair() {
  const ctx = React.useContext(MetadataMaskContext);
  const tabela = ctx && ctx.tabela;
  return React.useMemo(
    () => (tabela ? (composto, variavel, categoria) => comMascaraNoPar(tabela, composto, variavel, categoria) : PAR_INTACTO),
    [tabela],
  );
}

// A máscara num par (variável, categoria), com as duas trocas separadas:
// o nome da variável de um lado e a modalidade do outro.
//
// A booleana não tem categoria, e na tela ela é uma string só: ali vale o
// texto já composto, o mesmo que as superfícies de uma string desenham.
function comMascaraNoPar(tabela, composto, variavel, categoria) {
  if (!categoria) return [tabela.compostos.get(composto) || variavel, categoria];
  return [
    tabela.variaveis.get(variavel) || variavel,
    tabela.modalidades.get(composto) || categoria,
  ];
}

export {
  MetadataMaskProvider,
  comMascaraNoPar,
  comporComposto,
  montarTabela,
  rotulosDaEtapa01,
  useMetadataLabel,
  useMetadataPair,
};
