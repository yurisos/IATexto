// external_topics.jsx — importação de tópicos externos para a coerência.
//
// Um conjunto de tópicos produzido fora do app sobre o mesmo banco (as
// classes do IRaMuTeQ, listas de um LDA rodado em R) vira mais um
// vocabulário da matriz de coerência, a fonte ``ext:<id>``. O modal mostra
// a prévia que o backend calcula sem gravar nada: o formato detectado,
// cada termo original ao lado do termo em que o pré-processamento do
// projeto o transforma, e a cobertura. Termos que não entram na medição
// (apagados como stopword, ausentes do corpus, de mais de uma palavra)
// aparecem riscados, com o motivo no ``title``.
//
// Importar só grava e deixa o conjunto escolhido no seletor Vocabulário:
// a avaliação continua sendo um clique em "Avaliar", como para os
// vocabulários internos.

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { mensagemDeErro } from "./i18n/errors.js";
import { useLayer } from "./layers.js";
import { Field } from "./orchestration/wizard_ui.jsx";
import { Pager, PAGE_SIZES_TABELA, PAGE_SIZE_TABELA, StatusNote } from "./orchestration/primitives.jsx";

const FORMATOS = ["iramuteq", "csv_largo", "csv_longo", "txt"];

// Códigos que só relatam a projeção de um conjunto externo (cobertura e o
// que ficou de fora, por motivo): vão juntos numa nota informativa, sem
// tom de alerta, porque não dizem nada sobre a origem do arquivo.
const INFORMES_DA_PROJECAO = new Set([
  "externalCoverage",
  "externalTermsStopwords",
  "externalTermsOutside",
  "externalTermsNgrams",
]);

// Termos mostrados por tópico na prévia; o resto conta no "+N".
const TERMOS_NA_PREVIA = 8;

const ACEITOS = ".csv,.tsv,.txt";

const pct = (v) => `${Math.round((v ?? 0) * 100)}%`;


// Um termo da prévia: "original → termo avaliado" quando a projeção o
// mudou, só o original quando ficou igual, riscado quando não entra.
function TermoProjetado({ termo }) {
  const { t } = useTranslation("results");
  if (termo.status !== "ok") {
    return (
      <span
        className="ext-termo ext-termo--fora"
        title={t(`coherence.external.status.${termo.status}`)}
      >
        {termo.original}
      </span>
    );
  }
  return (
    <span className="ext-termo">
      {termo.original === termo.token ? termo.original : `${termo.original} → ${termo.token}`}
    </span>
  );
}


// Tabela da prévia: tópico, primeiros termos e cobertura, paginada.
function TabelaDaPrevia({ topicos }) {
  const { t } = useTranslation("results");
  const [pagina, setPagina] = useState(0);
  const [porPagina, setPorPagina] = useState(PAGE_SIZE_TABELA);
  const visiveis = topicos.slice(pagina * porPagina, (pagina + 1) * porPagina);
  return (
    <>
      <div className="app-table-wrap">
        <table className="app-table app-table--zebra">
          <thead>
            <tr>
              <th>{t("coherence.external.colTopic")}</th>
              <th>{t("coherence.external.colTerms")}</th>
              <th style={{ textAlign: "right" }}>{t("coherence.external.colCoverage")}</th>
            </tr>
          </thead>
          <tbody>
            {visiveis.map((tp) => (
              <tr key={tp.n}>
                <td style={{ whiteSpace: "nowrap", fontFamily: "var(--mono)" }}>
                  {tp.rotulo || tp.n}
                </td>
                <td>
                  <span className="ext-termos">
                    {tp.termos.slice(0, TERMOS_NA_PREVIA).map((termo, i) => (
                      <TermoProjetado key={i} termo={termo} />
                    ))}
                    {tp.termos.length > TERMOS_NA_PREVIA && (
                      <span className="ext-termo--mais">
                        +{tp.termos.length - TERMOS_NA_PREVIA}
                      </span>
                    )}
                  </span>
                </td>
                <td style={{ textAlign: "right", fontFamily: "var(--mono)" }}>
                  {pct(tp.cobertura)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {topicos.length > porPagina && (
        <Pager
          total={topicos.length}
          page={pagina}
          pageSize={porPagina}
          onPage={setPagina}
          onPageSize={(n) => {
            setPorPagina(n);
            setPagina(0);
          }}
          pageSizes={PAGE_SIZES_TABELA}
        />
      )}
    </>
  );
}


// Avisos de uma prévia ou rodada: os informes da projeção numa nota só,
// depois de ``inicio`` quando houver; os demais, um aviso cada.
function NotasDeAvisos({ avisos, inicio = null, style }) {
  const informes = [];
  const outros = [];
  for (const aviso of avisos || []) {
    const informe = aviso && typeof aviso === "object" && INFORMES_DA_PROJECAO.has(aviso.code);
    (informe ? informes : outros).push(aviso);
  }
  const texto = [inicio, ...informes.map(mensagemDeErro)].filter(Boolean).join(" ");
  return (
    <>
      {texto && (
        <StatusNote kind="info" mono={false} style={style}>
          {texto}
        </StatusNote>
      )}
      {outros.map((aviso, i) => (
        <StatusNote key={i} kind="warn" mono={false} style={style}>
          {typeof aviso === "string" ? aviso : mensagemDeErro(aviso)}
        </StatusNote>
      ))}
    </>
  );
}


// Estado da prévia: a contagem e a cobertura, seguidas do que ficou de
// fora, numa nota só. A linha já traz a cobertura; o informe dela sai.
function EstadoDaPrevia({ previa }) {
  const { t } = useTranslation("results");
  const linha = t("coherence.external.status.line", {
    count: previa.topicos.length,
    coverage: pct(previa.cobertura),
  });
  const avisos = (previa.avisos || []).filter((a) => a.code !== "externalCoverage");
  return <NotasDeAvisos avisos={avisos} inicio={`${linha}.`} style={{ marginBottom: 8 }} />;
}


// Campos do modal: formato, nome e aproveitamento.
function CamposDaImportacao({ formato, onFormato, nome, onNome, aproveitamento, onAproveitamento, ocupado }) {
  const { t } = useTranslation("results");
  return (
    <div className="ext-campos">
      <Field
        label={t("coherence.external.format")}
        help={{ what: t("coherence.external.help.format.what")  }}
      >
        <select
          className="select"
          value={formato || ""}
          disabled={ocupado}
          onChange={(e) => onFormato(e.target.value)}
        >
          {FORMATOS.map((f) => (
            <option key={f} value={f}>{t(`coherence.external.formats.${f}`)}</option>
          ))}
        </select>
      </Field>
      <Field label={t("coherence.external.name")}>
        <input
          className="input"
          value={nome}
          maxLength={80}
          onChange={(e) => onNome(e.target.value)}
        />
      </Field>
      <Field
        label={t("coherence.external.classified")}
        help={{
          what: t("coherence.external.help.classified.what"),
        }}
      >
        <input
          className="input mono"
          type="number"
          min={0}
          max={100}
          step="0.1"
          value={aproveitamento}
          placeholder={t("coherence.external.optional")}
          onChange={(e) => onAproveitamento(e.target.value)}
        />
      </Field>
    </div>
  );
}


// Prévia do arquivo, refeita a cada troca de formato. ``formato`` nulo é
// a detecção automática, e o detectado volta na resposta.
function usePrevia(api, jobId, arquivo, formato) {
  const [previa, setPrevia] = useState(null);
  const [erro, setErro] = useState(null);
  const [carregando, setCarregando] = useState(true);
  useEffect(() => {
    let cancelado = false;
    setCarregando(true);
    setErro(null);
    api
      .previewExternalTopics(jobId, arquivo, formato)
      .then((res) => { if (!cancelado) setPrevia(res); })
      .catch((err) => {
        if (cancelado) return;
        setPrevia(null);
        setErro(err.message || String(err));
      })
      .finally(() => { if (!cancelado) setCarregando(false); });
    return () => { cancelado = true; };
  }, [arquivo, formato]);
  return { previa, erro, carregando };
}


// O modal (porte M). ``onImportado`` recebe o resumo do conjunto gravado.
function ImportarTopicosExternosModal({ api, jobId, arquivo, onImportado, onClose }) {
  const { t } = useTranslation("results");
  const [formato, setFormato] = useState(null);
  const [nome, setNome] = useState(null);
  const [aproveitamento, setAproveitamento] = useState("");
  const [gravando, setGravando] = useState(false);
  const [erroGravar, setErroGravar] = useState(null);
  const { previa, erro, carregando } = usePrevia(api, jobId, arquivo, formato);

  useLayer(onClose);

  const nomeEfetivo = nome ?? previa?.nome_sugerido ?? "";
  const formatoEfetivo = formato ?? previa?.formato ?? null;
  const podeImportar = !!previa && !carregando && !gravando;

  const importar = () => {
    if (!podeImportar) return;
    setGravando(true);
    setErroGravar(null);
    api
      .importExternalTopics(jobId, arquivo, {
        nome: nomeEfetivo.trim(),
        formato: formatoEfetivo,
        aproveitamento,
      })
      .then((resumo) => onImportado(resumo))
      .catch((err) => setErroGravar(err.message || String(err)))
      .finally(() => setGravando(false));
  };

  const aoTeclar = (e) => {
    if (e.key !== "Enter" || e.target.tagName === "SELECT" || e.target.tagName === "BUTTON") return;
    e.preventDefault();
    importar();
  };

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="modal-card ext-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ext-title"
        onKeyDown={aoTeclar}
      >
        <div className="modal-header">
          <h2 id="ext-title" className="modal-title">{t("coherence.external.title")}</h2>
          <div className="ext-arquivo">{arquivo.name}</div>
        </div>
        <div className="modal-body ext-body">
          <CamposDaImportacao
            formato={formatoEfetivo}
            onFormato={setFormato}
            nome={nomeEfetivo}
            onNome={setNome}
            aproveitamento={aproveitamento}
            onAproveitamento={setAproveitamento}
            ocupado={carregando}
          />
          {carregando && <div className="nota-painel nota-painel--compacta">{t("coherence.external.reading")}</div>}
          {erro && <StatusNote kind="error" style={{ marginBottom: 8 }}>⚠ {erro}</StatusNote>}
          {previa && !carregando && (
            <>
              <EstadoDaPrevia previa={previa} />
              <TabelaDaPrevia topicos={previa.topicos} />
            </>
          )}
          {erroGravar && <StatusNote kind="error" style={{ marginTop: 8 }}>⚠ {erroGravar}</StatusNote>}
        </div>
        <div className="modal-actions">
          <button className="btn ghost" onClick={onClose}>{t("common:actions.cancel")}</button>
          <button className="btn primary" disabled={!podeImportar} onClick={importar}>
            {gravando ? t("coherence.external.importing") : t("coherence.external.import")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}


// Gatilho da importação: o ``input`` de arquivo oculto que o item do menu
// "⋯" dispara, e o modal com o arquivo escolhido. ``abrirRef`` recebe a
// função que abre o seletor de arquivo.
function ImportadorDeTopicosExternos({ api, jobId, abrirRef, onImportado }) {
  const [arquivo, setArquivo] = useState(null);
  const [input, setInput] = useState(null);
  useEffect(() => {
    if (abrirRef) abrirRef.current = () => input && input.click();
  }, [input, abrirRef]);
  return (
    <>
      <input
        ref={setInput}
        type="file"
        accept={ACEITOS}
        style={{ display: "none" }}
        onChange={(e) => {
          const escolhido = e.target.files && e.target.files[0];
          e.target.value = "";
          if (escolhido) setArquivo(escolhido);
        }}
      />
      {arquivo && (
        <ImportarTopicosExternosModal
          api={api}
          jobId={jobId}
          arquivo={arquivo}
          onClose={() => setArquivo(null)}
          onImportado={(resumo) => {
            setArquivo(null);
            onImportado(resumo);
          }}
        />
      )}
    </>
  );
}


// Uma linha da lista de conjuntos, com o excluir à vista e a confirmação
// na própria linha (o que sai das duas etapas é dito antes).
function LinhaDoConjunto({ conjunto, aberto, onAbrir, onExcluir, excluindo }) {
  const { t } = useTranslation("results");
  const [confirmando, setConfirmando] = useState(false);
  return (
    <>
      <tr className={aberto ? "is-aberto" : ""}>
        <td>
          <button type="button" className="link-acao" onClick={onAbrir}>{conjunto.nome}</button>
        </td>
        <td>{t(`coherence.external.formats.${conjunto.formato}`)}</td>
        <td className="ext-arquivo-celula">{conjunto.arquivo}</td>
        <td style={{ textAlign: "right", fontFamily: "var(--mono)" }}>{conjunto.n_topicos}</td>
        <td style={{ textAlign: "right", fontFamily: "var(--mono)" }}>
          {conjunto.cobertura == null ? "·" : pct(conjunto.cobertura)}
        </td>
        <td style={{ textAlign: "right", fontFamily: "var(--mono)" }}>
          {conjunto.aproveitamento == null ? "·" : `${conjunto.aproveitamento}%`}
        </td>
        <td style={{ textAlign: "right" }}>
          <button
            type="button"
            className="btn ghost compact ext-excluir"
            disabled={excluindo}
            onClick={() => setConfirmando(true)}
          >
            {t("coherence.external.delete")}
          </button>
        </td>
      </tr>
      {confirmando && (
        <tr>
          <td colSpan={7}>
            <div className="ext-confirmar">
              <span>{t("coherence.external.deleteConfirm", { name: conjunto.nome })}</span>
              <button type="button" className="btn ghost compact" onClick={() => setConfirmando(false)}>
                {t("common:actions.cancel")}
              </button>
              <button
                type="button"
                className="btn danger compact"
                disabled={excluindo}
                onClick={() => {
                  setConfirmando(false);
                  onExcluir();
                }}
              >
                {t("coherence.external.delete")}
              </button>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}


// Prévia de um conjunto salvo, com a projeção recalculada agora.
function PreviaDoConjunto({ api, jobId, extId }) {
  const { t } = useTranslation("results");
  const [previa, setPrevia] = useState(null);
  const [erro, setErro] = useState(null);
  useEffect(() => {
    let cancelado = false;
    setPrevia(null);
    setErro(null);
    api
      .getExternalTopics(jobId, extId)
      .then((res) => { if (!cancelado) setPrevia(res); })
      .catch((err) => { if (!cancelado) setErro(err.message || String(err)); });
    return () => { cancelado = true; };
  }, [extId]);
  if (erro) return <StatusNote kind="error">⚠ {erro}</StatusNote>;
  if (!previa) return <div className="nota-painel nota-painel--compacta">{t("coherence.external.reading")}</div>;
  return (
    <div className="ext-previa-salva">
      <EstadoDaPrevia previa={previa} />
      <TabelaDaPrevia topicos={previa.topicos} />
    </div>
  );
}


// Modal "Gerenciar" (porte M): a lista dos conjuntos do projeto; clicar
// num nome abre a prévia dele, com a projeção de agora. ``onExcluido``
// recebe a resposta da exclusão (lista restante, matrizes e curvas).
function GerenciarTopicosExternosModal({ api, jobId, conjuntos, onExcluido, onClose }) {
  const { t } = useTranslation("results");
  const [aberto, setAberto] = useState(null);
  const [excluindo, setExcluindo] = useState(false);
  const [erro, setErro] = useState(null);
  const [lista, setLista] = useState(conjuntos);

  useLayer(onClose);

  useEffect(() => {
    let cancelado = false;
    api
      .listExternalTopics(jobId)
      .then((res) => { if (!cancelado) setLista(res || []); })
      .catch(() => {});
    return () => { cancelado = true; };
  }, []);

  const excluir = (conjunto) => {
    setExcluindo(true);
    setErro(null);
    api
      .deleteExternalTopics(jobId, conjunto.id)
      .then((res) => {
        setLista(res.conjuntos || []);
        if (aberto === conjunto.id) setAberto(null);
        onExcluido(res);
      })
      .catch((err) => setErro(err.message || String(err)))
      .finally(() => setExcluindo(false));
  };

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="modal-card ext-modal" role="dialog" aria-modal="true" aria-labelledby="ext-ger-title">
        <div className="modal-header">
          <h2 id="ext-ger-title" className="modal-title">{t("coherence.external.manageTitle")}</h2>
        </div>
        <div className="modal-body ext-body">
          {lista.length === 0 ? (
            <div className="nota-painel nota-painel--compacta">{t("coherence.external.none")}</div>
          ) : (
            <div className="app-table-wrap">
              <table className="app-table">
                <thead>
                  <tr>
                    <th>{t("coherence.external.name")}</th>
                    <th>{t("coherence.external.format")}</th>
                    <th>{t("coherence.external.file")}</th>
                    <th style={{ textAlign: "right" }}>{t("coherence.external.colTopics")}</th>
                    <th style={{ textAlign: "right" }}>{t("coherence.external.colCoverage")}</th>
                    <th style={{ textAlign: "right" }}>{t("coherence.external.classifiedShort")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {lista.map((c) => (
                    <LinhaDoConjunto
                      key={c.id}
                      conjunto={c}
                      aberto={aberto === c.id}
                      excluindo={excluindo}
                      onAbrir={() => setAberto(aberto === c.id ? null : c.id)}
                      onExcluir={() => excluir(c)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {erro && <StatusNote kind="error" style={{ marginTop: 8 }}>⚠ {erro}</StatusNote>}
          {aberto && <PreviaDoConjunto api={api} jobId={jobId} extId={aberto} />}
        </div>
        <div className="modal-actions">
          <button className="btn primary" onClick={onClose}>{t("coherence.external.close")}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}


export { GerenciarTopicosExternosModal, ImportadorDeTopicosExternos, ImportarTopicosExternosModal, NotasDeAvisos };
