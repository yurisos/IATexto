// lemma_dict_edit.jsx — o editor do dicionário de lemas do projeto.
//
// O dicionário do usuário é um **overlay** sobre a fonte escolhida: o que
// ele escrever aqui ganha, o resto continua vindo do IRaMuTeQ ou do
// simplemma.
//
// Três decisões de arquitetura que a tela precisa respeitar:
//
// 1. **Uma aba por idioma.** Corrigir "genes" em português não pode mexer no
//    francês. O arquivo é ``{lingua: {forma: lema}}``; a aba ``*`` só
//    aparece em projeto antigo, cujo dicionário era plano e valia para todos.
// 2. **Nunca carregar o dicionário inteiro.** Um idioma pode ter dezenas de
//    milhares de pares. A busca e a paginação são do servidor, e a tela
//    segura uma página por vez.
// 3. **Escrita por diff.** Cada edição manda só o par que mudou
//    (``PATCH {upsert, remove}``), nunca o arquivo. Salvar é imediato — não
//    há botão de confirmar, porque não há rascunho a perder.
//
// Editar invalida o pré-processamento, como o upload já fazia: o resultado
// na tela deixa de corresponder ao dicionário em vigor.

import { useCallback, useEffect, useRef, useState } from "react";
import { useLayer } from "./layers.js";
import { Trans, useTranslation } from "react-i18next";
import { Pager, PAGE_SIZES_TABELA, PAGE_SIZE_TABELA } from "./orchestration/primitives.jsx";
import { BotaoDeEnvio } from "./exports/menu_de_download.jsx";
import { IconDownload } from "./icons.jsx";
import { ROTULOS_FONTE_LEMA, nomeIdioma } from "./lang_select.jsx";
import { limparComEsc } from "./shortcuts.js";

const TAMANHOS_PAGINA = PAGE_SIZES_TABELA;

// Linha editável. O lema é gravado no blur ou no Enter — não a cada tecla,
// que seria um PATCH por caractere.
//
// Token vazio é DESCARTE, e por isso a linha o mostra como ``∅`` em vez de um
// campo em branco: campo vazio lê como "ainda não preenchi", e a diferença
// entre as duas leituras é uma palavra que some do corpus. Escrever no campo
// volta a linha ao modo normal.
function LinhaLema({ forma, lema, divergente, multi, onGravar, onRemover }) {
  const { t } = useTranslation("lang");
  const [valor, setValor] = useState(lema);
  useEffect(() => setValor(lema), [lema, forma]);
  const descartada = lema === "";

  const gravar = () => {
    const limpo = valor.trim().toLowerCase();
    if (limpo !== lema) onGravar(forma, limpo);
    else setValor(lema);
  };

  return (
    <tr>
      <td style={{ fontFamily: "var(--mono)" }}>
        {forma}
        {divergente && (
          <span
            title={t("lemmaDict.divergentFormTitle")}
            style={{ color: "var(--warn)", marginLeft: 6, cursor: "help" }}
          >
            ⚠
          </span>
        )}
      </td>
      <td>
        {descartada ? (
          <span
            className="mono"
            style={{ fontSize: 12, color: "var(--ink-3)", cursor: "help" }}
            title={t("lemmaDict.discardedBadgeTitle", { form: forma, context: multi })}
          >
            {t("lemmaDict.discardedBadge")}
          </span>
        ) : (
          <input
            className="input mono"
            style={{ width: "100%", fontSize: 12 }}
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            onBlur={gravar}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") { e.preventDefault(); setValor(lema); }
            }}
          />
        )}
      </td>
      <td style={{ width: 28, textAlign: "right" }}>
        <button
          type="button"
          className="chip"
          title={t("lemmaDict.removeEntryTitle", { form: forma })}
          onClick={() => onRemover(forma)}
        >
          ×
        </button>
      </td>
    </tr>
  );
}

// Formulário de nova entrada, no topo da tabela.
//
// Consulta a fonte enquanto o usuário digita a forma. Sem isso o editor é
// cego: ele mostra só as correções do projeto, então quem abre um projeto
// novo vê uma tabela vazia e conclui que não há dicionário nenhum — quando na
// verdade a fonte embarcada está ativa com dezenas de milhares de entradas.
// Ver o lema atual é o que permite decidir se vale sobrescrever.
function NovaEntrada({ backend, lingua, chaveConfig, onAdicionar }) {
  const { t } = useTranslation("lang");
  const jobId = backend?.project?.id;
  const [forma, setForma] = useState("");
  const [lema, setLema] = useState("");
  const [atual, setAtual] = useState(null);
  const refForma = useRef(null);

  // ``chaveConfig`` está nas dependências porque o lookup roda a cadeia
  // inteira no servidor: ligar a stemização muda o token que ele devolve, e
  // sem isso a linha "hoje X vira Y" continuava mostrando o lema.
  useEffect(() => {
    const chave = forma.trim().toLowerCase();
    if (!jobId || !chave || lingua === "*") {
      setAtual(null);
      return undefined;
    }
    let vivo = true;
    const timer = setTimeout(() => {
      // O endpoint relê ``session.state``; o flush garante que ele veja a
      // configuração da tela, e não a de antes do último toggle.
      Promise.resolve(backend.syncState ? backend.syncState() : null)
        .catch(() => null)
        .then(() => (vivo ? backend.api.lookupLemma(jobId, lingua, chave) : null))
        .then((res) => vivo && res && setAtual(res))
        .catch(() => vivo && setAtual(null));
    }, 250);
    return () => {
      vivo = false;
      clearTimeout(timer);
    };
  }, [jobId, lingua, forma, chaveConfig]);

  // Grava um par e limpa o formulário. ``token`` vem do campo no caso normal
  // e da própria forma em "não reduzir" — os dois são a mesma escrita, e só
  // o valor muda.
  const gravar = (token) => {
    const f = forma.trim().toLowerCase();
    if (!f) return;
    onAdicionar(f, token);
    setForma("");
    setLema("");
    setAtual(null);
    refForma.current?.focus();
  };

  const adicionar = () => {
    const l = lema.trim().toLowerCase();
    if (!l) return;
    gravar(l);
  };

  return (
    <div>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <input
          ref={refForma}
          className="input mono"
          style={{ width: 150, fontSize: 12 }}
          placeholder={t("lemmaDict.formPlaceholder")}
          value={forma}
          onChange={(e) => setForma(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && adicionar()}
        />
        <span style={{ color: "var(--ink-4)" }}>→</span>
        <input
          className="input mono"
          style={{ width: 150, fontSize: 12 }}
          placeholder={atual?.token || t("lemmaDict.tokenPlaceholder")}
          value={lema}
          onChange={(e) => setLema(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && adicionar()}
        />
        <button
          type="button"
          className="chip selected"
          disabled={!forma.trim() || !lema.trim()}
          onClick={adicionar}
        >
          {atual?.sobrescrito ? t("lemmaDict.replaceEntry") : t("lemmaDict.addEntry")}
        </button>
        {/* O destino que não se escreve: a própria forma. Existir como botão
            é o que o torna descobrível — ninguém adivinha que separar uma
            forma do grupo em que a fonte a colocou se faz digitando a forma
            nela mesma. */}
        <span style={{ fontSize: 11, color: "var(--ink-4)" }}>{t("lemmaDict.orSeparator")}</span>
        <button
          type="button"
          className="chip"
          disabled={!forma.trim()}
          title={t("lemmaDict.keepButtonTitle")}
          onClick={() => gravar(forma.trim().toLowerCase())}
        >
          {t("lemmaDict.keepButton")}
        </button>
      </div>
      {/* Três estados, e a saída de cada um é diferente: descarte se desfaz
          apagando a linha, stopword da lista se desfaz em "palavras a
          preservar", e o caso normal só mostra o token da fonte. Sem separar
          os dois primeiros, a tela mandava mexer em preservar para desfazer
          algo que o próprio usuário tinha escrito aqui. */}
      {atual && (atual.token || atual.stopword) && (
        <div style={{ fontSize: 11, color: "var(--ink-4)", marginTop: 4 }}>
          {atual.descartada ? (
            <Trans
              t={t}
              i18nKey="lemmaDict.rowDiscarded"
              values={{ form: atual.forma }}
              components={{ code: <code /> }}
            />
          ) : atual.stopword ? (
            <Trans
              t={t}
              i18nKey="lemmaDict.currentStopword"
              values={{ form: atual.forma }}
              components={{ code: <code />, strong: <strong /> }}
            />
          ) : (
            <>
              <Trans
                t={t}
                i18nKey="lemmaDict.currentToken"
                values={{ form: atual.forma, token: atual.token }}
                components={{ code: <code /> }}
              />
              {atual.token === atual.forma ? t("lemmaDict.notReduced") : ""}
            </>
          )}
          {atual.sobrescrito ? t("lemmaDict.alreadyOverridden") : ""}
        </div>
      )}
    </div>
  );
}

export function LemmaDictModal({
  backend,
  idiomas,
  dictUsuario,
  formasDivergentes,
  fonteLema,
  lematizando,
  stemizando,
  minusculizando,
  onMudou,
  onFechar,
}) {
  const { t } = useTranslation("lang");
  const rotuloFonte =
    ROTULOS_FONTE_LEMA[fonteLema] || fonteLema || t("lemmaDict.chosenSourceFallback");
  // As técnicas de normalização lexical em vigor, na ordem em que rodam. O
  // texto da tela falava só em "lematização" mesmo com a stemização ligada —
  // e nesse caso é o Snowball que decide o token final, não o lematizador.
  const tecnicas = [
    lematizando ? t("lemmaDict.techLemmatization", { source: rotuloFonte }) : null,
    stemizando ? t("lemmaDict.techStemming") : null,
  ].filter(Boolean);
  const jobId = backend?.project?.id;
  const porIdioma = dictUsuario?.byLanguage || {};
  // A aba ``*`` só existe em projeto salvo antes de o dicionário ser por
  // idioma. Não é oferecida para criar — só para editar o que já está lá.
  const abas = [...idiomas, ...(porIdioma["*"] ? ["*"] : [])];
  // Contexto do i18next para as frases que dizem "neste idioma": vazio em
  // corpus monolíngue, onde a ressalva seria ruído.
  const multi = idiomas.length > 1 ? "multi" : undefined;

  const [aba, setAba] = useState(abas[0] || "*");
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(0);
  const [porPagina, setPorPagina] = useState(PAGE_SIZE_TABELA);
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(null);
  const [baixando, setBaixando] = useState(false);
  // O dicionário de normalização é o RESULTADO da etapa, não a configuração:
  // só existe depois que o pré-processamento roda.
  const preprocessPronto = (backend?.project?.backend?.completedStages || []).includes(
    "preprocess"
  );

  const carregar = useCallback(() => {
    if (!jobId || !aba) return;
    backend.api
      .listLemmaDict(jobId, aba, pagina, porPagina, busca.trim())
      .then(setDados)
      .catch(() => setDados({ total: 0, rows: [] }));
  }, [jobId, aba, pagina, porPagina, busca]);

  useEffect(carregar, [carregar]);

  useLayer(onFechar);

  // Toda escrita passa por aqui: manda o diff, recarrega a página e avisa
  // quem está de fora para atualizar a contagem e as divergências.
  const aplicar = (upsert, remove) => {
    if (!jobId) return;
    setErro(null);
    backend.api
      .patchLemmaDict(jobId, aba, upsert, remove)
      .then((estado) => {
        onMudou?.(estado);
        carregar();
      })
      .catch((err) => setErro(err?.message || t("lemmaDict.saveFailed")));
  };

  const enviarArquivo = (file) => {
    if (!jobId || !file) return;
    setErro(null);
    backend.api
      .uploadLemmaDict(jobId, file, aba)
      .then((estado) => {
        onMudou?.(estado);
        setPagina(0);
        carregar();
      })
      .catch((err) => setErro(err?.message || t("lemmaDict.uploadFailed")));
  };

  // O arquivo é o resultado da etapa, então é o backend que o monta e o
  // ``downloadAsFile`` que o entrega com o nome que o servidor escolheu.
  const baixarNormalizacao = () => {
    if (!jobId) return;
    setErro(null);
    setBaixando(true);
    backend.api
      .downloadNormalizationDict(jobId)
      .catch((err) =>
        setErro(err?.message || t("lemmaDict.downloadFailed"))
      )
      .finally(() => setBaixando(false));
  };

  const limparIdioma = () => {
    if (!jobId) return;
    backend.api.deleteLemmaDictLang(jobId, aba).then((estado) => {
      onMudou?.(estado);
      setPagina(0);
      carregar();
    });
  };

  const linhas = dados?.rows || [];
  const total = dados?.total || 0;

  return (
    <div
      style={{
        position: "fixed",
        top: "var(--topbar-h)",
        right: 0,
        bottom: 0,
        left: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 300,
        background: "rgba(0,0,0,0.3)",
        backdropFilter: "blur(2px)",
      }}
      onClick={onFechar}
    >
      <div
        style={{
          background: "var(--surface)",
          border: "1px solid var(--line-strong)",
          borderRadius: "var(--radius-md)",
          width: "var(--modal-g)",
          maxHeight: "82vh",
          display: "flex",
          flexDirection: "column",
          boxShadow: "0 8px 32px rgba(26,20,22,0.2)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            padding: "12px 16px",
            borderBottom: "1px solid var(--line)",
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          <span
            style={{
              flex: 1,
              fontFamily: "var(--mono)",
              fontSize: 11,
              textTransform: "uppercase",
              letterSpacing: "0.1em",
              color: "var(--ink-3)",
              fontWeight: 600,
            }}
          >
            {t("lemmaDict.title")}
          </span>
          {/* Baixa o dicionário forma→token que a análise produziu. Fica aqui,
              e não no menu de exportações, porque é a mesma matéria da tela e
              porque volta por este mesmo modal: o arquivo sai no formato que o
              "enviar arquivo" aceita, então é assim que a normalização de um
              projeto viaja para outro. O envio fica ao lado, com o ícone de
              todo import. */}
          <BotaoDeEnvio
            aceita=".json,.csv,.tsv,.txt"
            titulo={t("lemmaDict.uploadTitle", { context: multi })}
            onArquivo={enviarArquivo}
          />
          <button
            type="button"
            className="config-trigger download-trigger"
            onClick={baixarNormalizacao}
            disabled={!preprocessPronto || baixando}
            title={
              preprocessPronto
                ? t("lemmaDict.downloadDictTitle")
                : t("lemmaDict.downloadDictUnavailable")
            }
          >
            <IconDownload size={14} />
          </button>
        </div>

        <div style={{ padding: "10px 16px", borderBottom: "1px solid var(--line)" }}>
          <p style={{ fontSize: 11, color: "var(--ink-4)", margin: "0 0 8px" }}>
            {tecnicas.length > 0 ? (
              <>
                <Trans
                  t={t}
                  i18nKey="lemmaDict.intro"
                  values={{ techniques: tecnicas.join(` ${t("lemmaDict.techniquesJoin")} `) }}
                  components={{ strong: <strong /> }}
                />
                <br />
                <Trans
                  t={t}
                  i18nKey="lemmaDict.introDestinations"
                  components={{ strong: <strong />, code: <code /> }}
                />
              </>
            ) : (
              t("lemmaDict.noTechniques")
            )}
          </p>
          {/* As correções são gravadas em minúscula e casadas SEM CAIXA: a
              ocorrência capitalizada da mesma palavra também é pega, e o
              token sai com a caixa dela. Dizer isso evita o usuário achar
              que precisa cadastrar as duas grafias. */}
          {!minusculizando && (
            <p style={{ fontSize: 11, color: "var(--ink-4)", margin: "0 0 8px" }}>
              <Trans t={t} i18nKey="lemmaDict.lowercaseOff" components={{ code: <code /> }} />
            </p>
          )}

          {abas.length > 1 && (
            <div className="chips" style={{ gap: 4, marginBottom: 8 }}>
              {abas.map((lg) => (
                <button
                  type="button"
                  key={lg}
                  className={"chip" + (aba === lg ? " selected" : "")}
                  onClick={() => {
                    setAba(lg);
                    setPagina(0);
                  }}
                  title={
                    lg === "*"
                      ? t("lemmaDict.tabLegacyTitle")
                      : t("lemmaDict.tabTitle", { language: nomeIdioma(lg) })
                  }
                >
                  {lg === "*" ? t("lemmaDict.tabNoLanguage") : nomeIdioma(lg)}
                  {porIdioma[lg] ? (
                    <span style={{ color: "var(--ink-4)", marginLeft: 4, fontSize: 10 }}>
                      {porIdioma[lg]}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          )}

          <NovaEntrada
            backend={backend}
            lingua={aba}
            chaveConfig={`${lematizando ? fonteLema : "-"}|${stemizando ? "stem" : "-"}`}
            onAdicionar={(f, l) => aplicar({ [f]: l }, [])}
          />

          <div
            style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}
          >
            <input
              type="search"
              className="input mono"
              style={{ width: 180, fontSize: 12 }}
              data-find
              placeholder={t("lemmaDict.searchPlaceholder")}
              value={busca}
              onChange={(e) => {
                setBusca(e.target.value);
                setPagina(0);
              }}
              onKeyDown={limparComEsc(busca, () => {
                setBusca("");
                setPagina(0);
              })}
            />
            {total > 0 && (
              <button
                type="button"
                className="chip"
                onClick={limparIdioma}
                title={t("lemmaDict.clearLanguageTitle", { count: total, context: multi })}
              >
                {t("lemmaDict.clearLanguage", { context: multi })}
              </button>
            )}
          </div>
          {erro && (
            <div style={{ fontSize: 11, color: "var(--warn)", marginTop: 6 }}>{erro}</div>
          )}
        </div>

        <div className="app-table-wrap" style={{ flex: 1, overflowY: "auto" }}>
          <table className="app-table app-table--zebra">
            <thead>
              <tr>
                <th>{t("lemmaDict.colForm")}</th>
                <th>{t("lemmaDict.colToken")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {linhas.map((linha) => (
                <LinhaLema
                  key={linha.forma}
                  forma={linha.forma}
                  lema={linha.lema}
                  divergente={!!formasDivergentes?.has(linha.forma)}
                  multi={multi}
                  onGravar={(f, l) => aplicar({ [f]: l }, [])}
                  onRemover={(f) => aplicar({}, [f])}
                />
              ))}
            </tbody>
          </table>
          {linhas.length === 0 && (
            <div
              style={{
                padding: 18,
                fontFamily: "var(--mono)",
                fontSize: 12,
                color: "var(--ink-4)",
                fontStyle: "italic",
              }}
            >
              {busca
                ? t("lemmaDict.emptySearch", { query: busca })
                : tecnicas.length > 0
                  ? t("lemmaDict.emptyNoEntries", {
                      techniques: tecnicas.join(t("lemmaDict.techJoiner")),
                      context: multi,
                    })
                  : t("lemmaDict.emptyNoCorrections", { context: multi })}
            </div>
          )}
        </div>

        {total > porPagina && (
          <Pager
            className="pager--modal"
            total={total}
            page={pagina}
            pageSize={porPagina}
            onPage={setPagina}
            onPageSize={(n) => {
              setPorPagina(n);
              setPagina(0);
            }}
            pageSizes={TAMANHOS_PAGINA}
          />
        )}

        <div
          style={{
            padding: "8px 16px",
            borderTop: "1px solid var(--line)",
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          <span style={{ fontSize: 11, color: "var(--ink-4)", flex: 1 }}>
            {t("lemmaDict.footerAutoSave")}
          </span>
          <button type="button" className="chip" onClick={onFechar}>
            {t("lemmaDict.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
