// corpus_filter.jsx — o filtro da aba "Corpus".
//
// A busca responde "onde aparece esta palavra?". O filtro responde a outra
// família de perguntas, a que se faz DEPOIS de ler o modelo: onde os
// tópicos 3 e 7 se encontram no mesmo texto; que textos atravessam vários
// tópicos; o que as mulheres de Belém disseram. São recortes do corpus, e
// não ocorrências de um termo.
//
// Quatro eixos, cada um com a semântica que a pergunta pede:
//
//   - tópicos presentes: E entre os marcados. Marcar dois é procurar o
//     texto em que os dois se encontram, que é o achado raro;
//   - documentos do texto: uma faixa, para isolar o texto longo do
//     fragmento de uma linha;
//   - diversidade: texto de um tópico só contra texto atravessado;
//   - variáveis de contexto: OU dentro da variável (marcar mais valores
//     amplia), E entre variáveis (marcar duas cruza).
//
// O modal edita um RASCUNHO e só devolve no "aplicar": cada caixinha
// marcada disparando uma consulta ao corpus inteiro seria uma consulta
// jogada fora a cada clique.

import React from "react";
import { useLayer } from "./layers.js";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import { useMetadataLabel } from "./metadata_mask.jsx";
import { Icone } from "./network/chrome.jsx";
import { TOPICO_OUTLIER } from "./topicos.js";

const FILTRO_VAZIO = { topics: [], meta: [], minDocs: null, maxDocs: null, diversity: null };

// Chave da memória do filtro, por projeto — mesma convenção dos filtros
// das redes.
const chaveDoFiltro = (projectId) => `iatexto.corpusfiltro.${projectId}`;

// Algum eixo em uso. É o que acende o ponto no botão: um filtro ligado
// esconde parte do corpus, e a tela precisa dizer por quê.
function filtroAtivo(filtro) {
  if (!filtro) return false;
  return Boolean(
    filtro.topics?.length
    || filtro.meta?.length
    || filtro.diversity
    || filtro.minDocs != null
    || filtro.maxDocs != null,
  );
}

// A identidade do modelo corrente, para o filtro saber quando o chão
// mudou debaixo dele: os números dos tópicos e quantos documentos cada um
// tem. Renomear um tópico não mexe nisso — refazer o modelo, fundir
// tópicos ou mudar os outliers, sim.
function assinaturaDoModelo(topicos) {
  return (topicos || []).map((tp) => `${tp.n}:${tp.n_documents ?? ""}`).join("|");
}

// O filtro corrente, lembrado por projeto. Sobrevive a fechar o app, como
// os filtros das redes: quem recortou o corpus para uma leitura quer o
// mesmo recorte na sessão seguinte.
//
// Menos os tópicos, que caem quando o modelo muda. Número de tópico não é
// identidade estável entre refinos: o filtro guardado passaria a recortar
// outra classe, com a mesma aparência de antes e sem nada na tela dizendo
// isso. Os outros três eixos não dependem do modelo e ficam.
function useFiltroDeCorpus(projectId, topicos) {
  const chave = chaveDoFiltro(projectId);
  const [filtro, setFiltroLocal] = React.useState(() => {
    try {
      return { ...FILTRO_VAZIO, ...(JSON.parse(localStorage.getItem(chave)) || {}) };
    } catch {
      return { ...FILTRO_VAZIO };
    }
  });
  const setFiltro = React.useCallback((novo) => {
    setFiltroLocal(novo);
    try {
      localStorage.setItem(chave, JSON.stringify(novo));
    } catch { /* sessão anônima, ou cota estourada: o filtro só não dura */ }
  }, [chave]);

  const assinatura = assinaturaDoModelo(topicos);
  React.useEffect(() => {
    if (!assinatura || filtro.sig === assinatura) return;
    setFiltro({ ...filtro, sig: assinatura, topics: [] });
  }, [assinatura, filtro, setFiltro]);

  return [filtro, setFiltro];
}

// Marca/desmarca um valor de uma lista do rascunho.
function alternar(lista, valor) {
  const atual = lista || [];
  return atual.includes(valor) ? atual.filter((v) => v !== valor) : [...atual, valor];
}

// Uma caixinha do modal: rótulo à esquerda, contagem à direita.
function Caixa({ marcada, onChange, children, contagem, cor }) {
  return (
    <label className="cpf-caixa">
      <input type="checkbox" checked={marcada} onChange={onChange} />
      {cor && <span className="cpf-caixa__cor" style={{ background: cor }} />}
      <span className="cpf-caixa__rotulo">{children}</span>
      {contagem != null && <span className="cpf-caixa__n">{contagem}</span>}
    </label>
  );
}

// Uma seção do modal.
function Secao({ titulo, hint, children }) {
  return (
    <section className="cpf-secao">
      <h3>{titulo}</h3>
      {hint && <p className="cpf-hint">{hint}</p>}
      {children}
    </section>
  );
}

// Os tópicos, mais a faixa dos não classificados — que é um destino como
// qualquer outro para um documento, e portanto um recorte legítimo.
function SecaoDeTopicos({ indice, topicos, marcados, onAlternar }) {
  const { t } = useTranslation("results");
  return (
    <Secao titulo={t("corpus.filter.topics")} hint={t("corpus.filter.topicsHint")}>
      <div className="cpf-lista cpf-lista--topicos">
        {topicos.map((tp) => (
          <Caixa
            key={tp.n}
            marcada={marcados.includes(tp.n)}
            onChange={() => onAlternar(tp.n)}
            cor={indice.cor(tp.n)}
            contagem={tp.n_documents}
          >
            {indice.titulo(tp.n)}
          </Caixa>
        ))}
        <Caixa
          marcada={marcados.includes(TOPICO_OUTLIER)}
          onChange={() => onAlternar(TOPICO_OUTLIER)}
          cor={indice.cor(TOPICO_OUTLIER)}
        >
          {indice.rotulo(TOPICO_OUTLIER)}
        </Caixa>
      </div>
    </Secao>
  );
}

// Faixa de documentos por texto e diversidade de tópicos. Andam juntas
// porque as duas perguntam pelo FORMATO do texto, não pelo conteúdo.
function SecaoDeEstrutura({ rascunho, aplicar, maxDocs }) {
  const { t } = useTranslation("results");
  const numero = (v) => (v === "" ? null : Math.max(0, parseInt(v, 10) || 0));
  return (
    <>
      <Secao titulo={t("corpus.filter.docs")} hint={t("corpus.filter.docsHint")}>
        <div className="cpf-faixa">
          <label>
            {t("corpus.filter.docsMin")}
            <input
              type="number"
              min={0}
              max={maxDocs || undefined}
              value={rascunho.minDocs ?? ""}
              onChange={(e) => aplicar({ minDocs: numero(e.target.value) })}
            />
          </label>
          <label>
            {t("corpus.filter.docsMax")}
            <input
              type="number"
              min={0}
              max={maxDocs || undefined}
              value={rascunho.maxDocs ?? ""}
              onChange={(e) => aplicar({ maxDocs: numero(e.target.value) })}
            />
          </label>
          {maxDocs > 0 && <span className="cpf-hint">{t("corpus.filter.docsMaxHint", { n: maxDocs })}</span>}
        </div>
      </Secao>
      <Secao titulo={t("corpus.filter.diversity")}>
        <div className="cpf-lista">
          {[null, "single", "multi"].map((modo) => (
            <label key={modo ?? "any"} className="cpf-caixa">
              <input
                type="radio"
                name="cpf-diversidade"
                checked={(rascunho.diversity ?? null) === modo}
                onChange={() => aplicar({ diversity: modo })}
              />
              <span className="cpf-caixa__rotulo">
                {t(`corpus.filter.diversity${modo ? modo[0].toUpperCase() + modo.slice(1) : "Any"}`)}
              </span>
            </label>
          ))}
        </div>
      </Secao>
    </>
  );
}

// As variáveis de contexto, uma dobra por variável. Dobradas por padrão:
// um corpus com oito variáveis de dez valores abriria o modal com oitenta
// caixinhas, e nenhuma delas é a primeira pergunta de ninguém.
//
// A máscara de metadado troca o texto da caixa e NADA mais: ``val.value``
// segue sendo a chave que vai na consulta e que o backend casa por
// igualdade exata. Traduzir a chave esvaziaria o filtro em silêncio.
function SecaoDeVariaveis({ facetas, marcados, onAlternar }) {
  const { t } = useTranslation("results");
  const rotular = useMetadataLabel();
  const variaveis = facetas?.variables || [];
  if (variaveis.length === 0) return null;
  return (
    <Secao titulo={t("corpus.filter.variables")} hint={t("corpus.filter.variablesHint")}>
      {variaveis.map((v) => {
        const n = v.values.filter((val) => marcados.includes(val.value)).length;
        return (
          <details key={v.name} className="cpf-var" open={n > 0}>
            <summary>
              {v.name}
              {n > 0 && <span className="cpf-var__n">{n}</span>}
            </summary>
            <div className="cpf-lista">
              {v.values.map((val) => (
                <Caixa
                  key={val.value}
                  marcada={marcados.includes(val.value)}
                  onChange={() => onAlternar(val.value)}
                  contagem={val.n_texts}
                >
                  {rotular(val.value) === val.value
                    ? val.label || t("corpus.filter.present")
                    : rotular(val.value)}
                </Caixa>
              ))}
              {v.truncated && <p className="cpf-hint">{t("corpus.filter.truncated")}</p>}
            </div>
          </details>
        );
      })}
    </Secao>
  );
}

// O modal. ``onAplicar`` recebe o rascunho inteiro; fechar sem aplicar
// descarta.
//
// Vai em portal para o ``body``, como o modal de textos das redes: a aba
// mora dentro de colunas que criam contexto de empilhamento próprio, e ali
// o véu escuro ficava preso ABAIXO da topbar e da fileira de etapas — a
// tela escurecia por baixo dos cards, que continuavam acesos.
function FiltroDeCorpusModal({ facetas, indice, topicos, filtro, onAplicar, onClose }) {
  const { t } = useTranslation("results");
  const [rascunho, setRascunho] = React.useState(filtro);
  const aplicar = (campos) => setRascunho((r) => ({ ...r, ...campos }));

  useLayer(onClose);

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="modal-card cpf-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cpf-title"
      >
        <div className="modal-header">
          <h2 id="cpf-title" className="modal-title">{t("corpus.filter.title")}</h2>
        </div>
        <div className="modal-body cpf-body">
          <SecaoDeTopicos
            indice={indice}
            topicos={topicos}
            marcados={rascunho.topics || []}
            onAlternar={(n) => aplicar({ topics: alternar(rascunho.topics, n) })}
          />
          <SecaoDeEstrutura
            rascunho={rascunho}
            aplicar={aplicar}
            maxDocs={facetas?.max_docs ?? 0}
          />
          <SecaoDeVariaveis
            facetas={facetas}
            marcados={rascunho.meta || []}
            onAlternar={(v) => aplicar({ meta: alternar(rascunho.meta, v) })}
          />
        </div>
        <div className="modal-actions">
          <button className="btn ghost" onClick={() => setRascunho({ ...FILTRO_VAZIO })}>
            {t("corpus.filter.clear")}
          </button>
          <button className="btn ghost" onClick={onClose}>{t("corpus.filter.cancel")}</button>
          <button className="btn primary" onClick={() => onAplicar(rascunho)}>
            {t("corpus.filter.apply")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// O gatilho, com o ponto aceso quando há filtro — o mesmo sinal do botão
// de filtro das redes.
function BotaoDeFiltro({ ativo, onClick }) {
  const { t } = useTranslation("results");
  const titulo = ativo ? t("corpus.filter.openActive") : t("corpus.filter.open");
  return (
    <button
      type="button"
      className={"cpf-btn" + (ativo ? " is-ativo" : "")}
      title={titulo}
      aria-label={titulo}
      onClick={onClick}
    >
      <Icone nome="filtro" />
      {ativo && <span className="cpf-btn__dot" />}
    </button>
  );
}

export { BotaoDeFiltro, FILTRO_VAZIO, FiltroDeCorpusModal, filtroAtivo, useFiltroDeCorpus };
