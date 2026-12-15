// vocabulary_mask.jsx — a máscara de vocabulário na ponta que exibe
//
// Mesma regra da máscara de metadado: o payload continua
// canônico e a máscara se resolve em quem desenha. É isso que mantém
// válidos o cache, a comparação entre execuções e os layouts de rede
// persistidos, todos chaveados pela string canônica.
//
// A diferença para o metadado é que aqui não há inventário no meio: a chave
// da máscara é o próprio termo, que já viaja em todos os payloads. O
// módulo só carrega o dicionário e o entrega.
//
// Três travas que o levantamento das superfícies deixou explícitas:
//
//   1. A máscara **nunca agrega**. Dois termos podem receber o mesmo
//      rótulo, e nesse caso continuam sendo dois nós, duas barras e duas
//      linhas — juntá-los seria mudar a análise, não o rótulo. Por isso
//      nenhuma chamada daqui entra numa chave de agrupamento.
//   2. O que viaja como CHAVE continua canônico: o ``word`` que o modal de
//      textos manda ao servidor, o ``id`` de nó das redes (de onde saem os
//      layouts persistidos) e o eixo categórico dos gráficos.
//   3. Sem máscara a função é a **identidade, e sempre a mesma
//      referência** — ela entra em lista de dependências de efeito que
//      redesenha Plotly.

import React from "react";
import { useTranslation } from "react-i18next";
import { useMascaraMudou } from "./mask_bus.js";

const VocabularyMaskContext = React.createContext(null);

const IDENTIDADE = (bruto) => bruto;

// Carrega o escopo de vocabulário da máscara ativa. Degrada para
// identidade em silêncio quando não há máscara ou quando o backend não tem
// as rotas — o viewer standalone é justamente esse caso, e lá o pacote já
// traz o dicionário da exportação.
function VocabularyMaskProvider({ backend, children }) {
  const [estado, setEstado] = React.useState({ tabela: null, nome: null });
  const api = backend.api;
  const id = backend.project && backend.project.id;

  const carregar = React.useCallback(() => {
    if (!id || !api.getMasks || !api.getMaskScope) {
      setEstado({ tabela: null, nome: null });
      return Promise.resolve();
    }
    let nome = null;
    return api
      .getMasks(id)
      .then((doc) => {
        nome = (doc && doc.active) || null;
        return nome ? api.getMaskScope(id, nome, "vocabulary") : null;
      })
      .then((res) => {
        const entradas = Object.entries((res && res.labels) || {});
        setEstado({ tabela: entradas.length ? new Map(entradas) : null, nome });
      })
      .catch(() => setEstado({ tabela: null, nome: null }));
  }, [api, id]);

  React.useEffect(() => {
    carregar();
  }, [carregar]);
  useMascaraMudou(carregar);

  const valor = React.useMemo(
    () => ({ tabela: estado.tabela, nome: estado.nome }),
    [estado],
  );
  return <VocabularyMaskContext.Provider value={valor}>{children}</VocabularyMaskContext.Provider>;
}

// A tradução de um termo. Fora do provider, ou sem máscara, é a identidade.
function useVocabularyLabel() {
  const ctx = React.useContext(VocabularyMaskContext);
  const tabela = ctx && ctx.tabela;
  return React.useMemo(
    () => (tabela ? (bruto) => tabela.get(bruto) || bruto : IDENTIDADE),
    [tabela],
  );
}

// Quantos dos termos desenhados numa superfície a máscara nomeia. É o que
// alimenta a nota discreta de cobertura ("312 de 1.240 termos com tradução
// em Inglês"). Não há opção de esconder os não traduzidos: uma nuvem sem as
// palavras sem rótulo distorceria a análise.
function coberturaDeTermos(rotular, termos) {
  const lista = termos || [];
  let traduzidos = 0;
  for (const termo of lista) if (rotular(termo) !== termo) traduzidos += 1;
  return { traduzidos, total: lista.length };
}

// A nota de cobertura de uma superfície. Some inteira quando não há máscara
// ativa: sem máscara não há cobertura de que falar, e uma linha dizendo
// "0 de 1.240" em toda figura seria ruído permanente.
//
// ``termos`` são os termos que a superfície DESENHA, não o vocabulário —
// a pergunta que a nota responde é "quanto do que estou vendo está
// traduzido".
function VocabularyCoverage({ termos, style }) {
  const { t } = useTranslation("viz");
  const ctx = React.useContext(VocabularyMaskContext);
  const rotular = useVocabularyLabel();
  const nome = ctx && ctx.nome;
  const { traduzidos, total } = React.useMemo(
    () => coberturaDeTermos(rotular, termos),
    [rotular, termos],
  );
  if (!nome || !total) return null;
  return (
    <div className="mono" style={{ fontSize: 10, color: "var(--ink-3)", padding: "4px 8px", ...style }}>
      {t("vocabularyMask.coverage", { done: traduzidos, total, name: nome })}
    </div>
  );
}

export {
  VocabularyCoverage,
  VocabularyMaskProvider,
  coberturaDeTermos,
  useVocabularyLabel,
};
