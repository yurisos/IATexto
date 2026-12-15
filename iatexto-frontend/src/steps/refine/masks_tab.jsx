// refine/masks_tab.jsx — aba "Máscaras" da Etapa 07
//
// Uma máscara é um conjunto nomeado de rótulos alternativos para a mesma
// análise — dois idiomas, dois sistemas de categorização. Ela vive em
// disco, não no modelo, e exibir uma máscara é pôr uma camada por cima dos
// rótulos do Original: reversível por construção.
//
// Esta aba é o ÚNICO lugar onde se edita máscara, e nada aqui refita o
// modelo nem muda os rótulos do Original (que se editam em Tópicos e
// Fusão).
//
// Abrir uma máscara para editar não é exibi-la: a aberta é estado de tela
// (``refineState.maskOpen``) e a exibida é a ativa do projeto, trocada só
// pelo interruptor "exibir nos resultados" (ou pela pílula da Etapa 08).
// Traduzir uma segunda máscara não troca o que os resultados mostram. Por
// isso também criar não ativa.
//
// Cada máscara tem até quatro escopos, um por subaba, e só o escopo
// aberto ocupa a tela, em altura cheia. A busca, o filtro por estado e o
// limpar valem para o escopo aberto; salvar grava todos.
//
// O que se digita e não se grava fica em ``refineState.maskEdits``, por
// cima do que está em disco (ver ``drafts.js``): trocar de aba, de
// máscara ou de etapa não perde a edição em curso.

import React from "react";
import { useTranslation } from "react-i18next";

import { avisarMascaraMudou } from "../../mask_bus.js";
import { Icone } from "../../network/chrome.jsx";
import { BotaoDeEnvio } from "../../exports/menu_de_download.jsx";
import { IconDownload } from "../../icons.jsx";
import { Toggle } from "../../orchestration/primitives.jsx";
import { numeroDeExibicao } from "../../topicos.js";
import {
  comEdicao,
  comEdicoes,
  contarEdicoes,
  edicoesDa,
  mesclar,
  renomearEdicoes,
  semEdicoes,
} from "./drafts.js";
import {
  BotaoIcone,
  LabelGrid,
  MenuMais,
  PlayIcon,
  RefinePane,
  cleanLabelsStr,
  edicaoPendente,
  noteStyle,
  palavrasDo,
} from "./shared.jsx";
import { MetadataScope, contarModalidades, useMetadataLabels } from "./metadata_scope.jsx";
import { limparComEsc } from "../../shortcuts.js";
import { VocabularyScope, contarTermos, useVocabularyCore } from "./vocabulary_scope.jsx";
import {
  interpretarCsv,
  interpretarLinhas,
  linhasDeMetadados,
  linhasDeTopicos,
  linhasDeVocabulario,
  nomeDeArquivo,
} from "./mask_sheet.js";

const ESCOPOS_EDITAVEIS = ["topics", "pre_fusion", "vocabulary", "metadata"];
const RASCUNHO_VAZIO = { topics: {}, pre_fusion: {}, vocabulary: {}, metadata: {} };
const FILTROS = ["all", "pending", "done"];

// Rascunho a partir das respostas de ``getMaskScope``, na ordem dos
// escopos editáveis.
function rascunhoDe(respostas) {
  return Object.fromEntries(
    ESCOPOS_EDITAVEIS.map((escopo, i) => [escopo, (respostas[i] && respostas[i].labels) || {}]),
  );
}

// O filtro por estado num valor: pendente é sem rótulo, feito é com.
function passaNoFiltro(filtro, valor) {
  if (filtro === "pending") return !(valor || "").trim();
  if (filtro === "done") return !!(valor || "").trim();
  return true;
}

// Tópicos que casam a busca (número, palavras, rótulo em vigor ou o da
// máscara) e o filtro por estado.
function filtrarTopicos(topicos, valores, busca, filtro) {
  const alvo = busca.trim().toLowerCase();
  return topicos.filter((tp) => {
    const rotulo = valores[tp.n] || "";
    if (!passaNoFiltro(filtro, rotulo)) return false;
    if (!alvo) return true;
    return (
      String(numeroDeExibicao(tp.n)).includes(alvo) ||
      palavrasDo(tp).toLowerCase().includes(alvo) ||
      String(tp.label || "").toLowerCase().includes(alvo) ||
      rotulo.toLowerCase().includes(alvo)
    );
  });
}

// A máscara aberta: a escolhida na tela, se ainda existe; senão a exibida;
// senão a primeira. Nula só quando o projeto não tem máscara nenhuma.
function mascaraAberta(lista, escolhida, exibida) {
  const nomes = lista.map((m) => m.name);
  if (escolhida && nomes.includes(escolhida)) return escolhida;
  if (exibida && nomes.includes(exibida)) return exibida;
  return nomes[0] || null;
}

// Cards das máscaras ao lado do título, e o card "+" que cria. O card leva
// as marcas da máscara: olho para a exibida nos resultados, • para edição
// não salva, ⚠ para defasada. A cobertura de tópicos vai no tooltip.
function CardsDeMascara({ lista, aberta, exibida, maskEdits, totalTopicos, disabled, onAbrir, itensDeCriar }) {
  const { t } = useTranslation("modeling");
  const titulo = (m) =>
    [
      t("refine.masks.cardCoverage", { count: (m.coverage && m.coverage.topics) || 0, total: totalTopicos }),
      m.name === exibida && t("refine.masks.shownTitle"),
      maskEdits[m.name] && t("refine.masks.unsavedTitle"),
      m.stale && t("refine.masks.staleTitle"),
    ]
      .filter(Boolean)
      .join("\n");
  return (
    <div className="section-switch" role="tablist">
      {lista.map((m) => (
        <button
          key={m.name}
          type="button"
          role="tab"
          aria-selected={m.name === aberta}
          className={"section-switch__opt mask-card" + (m.name === aberta ? " is-active" : "")}
          title={titulo(m)}
          disabled={disabled}
          onClick={() => m.name !== aberta && onAbrir(m.name)}
        >
          {m.name === exibida && <Icone nome="olho" size={11} />}
          {m.name}
          {maskEdits[m.name] && " •"}
          {m.stale && " ⚠"}
        </button>
      ))}
      <MenuMais
        titulo={t("refine.masks.newTitle")}
        disabled={disabled}
        gatilho={{ className: "section-switch__opt", label: "+" }}
        itens={itensDeCriar}
      />
    </div>
  );
}

// Linha das abas de escopo com as ferramentas à direita: busca, filtro por
// estado e, no vocabulário, a ordem. "Limpar" mora no menu da barra.
function EscoposEFerramentas({ escopos, escopo, nomes, cobertura, totais, edicoes, busca, setBusca, filtro, ordem, update }) {
  const { t } = useTranslation("modeling");
  return (
    <div className="mask-scopes">
      {escopos.map((e) => (
        <button
          key={e}
          type="button"
          className={"mask-scope-tab" + (e === escopo ? " active" : "")}
          onClick={() => update({ maskScope: e })}
        >
          {nomes[e]}
          <span className="mask-scope-count mono">
            {cobertura(e)}/{totais[e]}
          </span>
          {Object.keys(edicoes[e] || {}).length > 0 && <span className="r7-tab-mark mono">•</span>}
        </button>
      ))}
      <span className="refine-pane-gap" />
      <div className="mask-toolbar">
        <div className="search-field">
          <span>⌕</span>
          <input
            type="text"
            value={busca}
            data-find
            placeholder={t(escopo === "vocabulary" ? "refine.masks.searchVocabulary" : "refine.masks.searchPlaceholder")}
            onChange={(e) => setBusca(e.target.value)}
            onKeyDown={limparComEsc(busca, () => setBusca(""))}
          />
        </div>
        <div className="segmented segmented--small">
          {FILTROS.map((f) => (
            <button key={f} className={filtro === f ? "active" : ""} onClick={() => update({ maskFilter: f })}>
              {t(`refine.masks.filter.${f}`)}
            </button>
          ))}
        </div>
        {escopo === "vocabulary" && (
          <label className="refine-chip">
            {t("refine.masks.vocabulary.orderLabel")}
            <select value={ordem} onChange={(e) => update({ vocabOrder: e.target.value })}>
              <option value="topic">{t("refine.masks.vocabulary.order.topic")}</option>
              <option value="alpha">{t("refine.masks.vocabulary.order.alpha")}</option>
              <option value="n">{t("refine.masks.vocabulary.order.n")}</option>
            </select>
          </label>
        )}
      </div>
    </div>
  );
}

// Aba inteira: cards das máscaras, abas de escopo e o editor do escopo
// aberto da máscara aberta.
function MasksTab({ backend, dialogs, rs, topicList, refineState, update, pending, masksDoc, onMaskResponse }) {
  const { t } = useTranslation("modeling");
  const exibida = (masksDoc && masksDoc.active) || null;
  const lista = (masksDoc && masksDoc.masks) || [];
  const aberta = mascaraAberta(lista, refineState.maskOpen, exibida);
  const resumo = lista.find((m) => m.name === aberta) || null;
  const defasada = !!(resumo && resumo.stale);
  const originais = rs.original_labels || {};
  const rotuloDoOriginal = (tp) => originais[tp.n] ?? tp.label;

  const { inventario, erro: erroInventario } = useMetadataLabels(backend);
  const totalModalidades = contarModalidades(inventario);

  // A auditoria da máscara de vocabulário lê o que está GRAVADO, então
  // recarrega a cada gravação — daí o contador de versão.
  const [versao, setVersao] = React.useState(0);
  const { nucleo, auditoria, erro: erroNucleo } = useVocabularyCore(backend, aberta, versao);

  const [salvo, setSalvo] = React.useState(RASCUNHO_VAZIO);
  const maskEdits = refineState.maskEdits || {};
  const edicoes = edicoesDa(maskEdits, aberta);
  const draft = mesclar(salvo, edicoes);
  const naoSalvas = aberta ? contarEdicoes(salvo, edicoes) : 0;
  const [busca, setBusca] = React.useState("");
  const [ocupado, setOcupado] = React.useState(false);
  const [erro, setErro] = React.useState(null);
  const [aviso, setAviso] = React.useState(null);

  const escopos = ESCOPOS_EDITAVEIS.filter((e) => e !== "pre_fusion" || rs.fusion_applied);
  const escopo = escopos.includes(refineState.maskScope) ? refineState.maskScope : "topics";
  const filtro = FILTROS.includes(refineState.maskFilter) ? refineState.maskFilter : "all";

  // O filtro e a busca leem uma foto do rascunho, não o rascunho vivo: com
  // "pendentes", a primeira letra digitada tirava o campo da lista, e a
  // seguinte caía no campo de baixo. A foto se refaz quando o recorte muda
  // (filtro, busca, escopo, máscara) e quando o disco muda (salvar, trocar).
  const [congelado, setCongelado] = React.useState(draft);
  React.useEffect(() => {
    setCongelado(draft);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtro, busca, escopo, aberta, salvo]);

  // Os rótulos da máscara aberta só existem em disco — abrir outra relê
  // os escopos editáveis.
  React.useEffect(() => {
    setErro(null);
    setAviso(null);
    if (!aberta) {
      setSalvo(RASCUNHO_VAZIO);
      return undefined;
    }
    let cancelado = false;
    Promise.all(
      ESCOPOS_EDITAVEIS.map((e) => backend.api.getMaskScope(backend.project.id, aberta, e)),
    )
      .then((respostas) => {
        if (!cancelado) setSalvo(rascunhoDe(respostas));
      })
      .catch((e) => {
        if (!cancelado) setErro(e.message || String(e));
      });
    return () => {
      cancelado = true;
    };
  }, [aberta, backend.project.id]);

  // Envelope comum das chamadas de máscara: a resposta de toda rota que
  // muta traz o conjunto e o snapshot de refino, então o chamador só
  // repassa para cima.
  const executar = async (fn, mensagem) => {
    setOcupado(true);
    setErro(null);
    setAviso(null);
    try {
      const res = await fn();
      if (res && res.masks) {
        onMaskResponse(res);
        avisarMascaraMudou();
      }
      if (mensagem) setAviso(mensagem);
      return res;
    } catch (e) {
      setErro(e.message || String(e));
      return null;
    } finally {
      setOcupado(false);
    }
  };

  // Nome já usado é erro do backend (``maskNameTaken``); a validação
  // local só evita a ida e volta no caso óbvio do campo vazio.
  const pedirNome = (titulo, padrao) =>
    dialogs.prompt({
      title: titulo,
      label: t("refine.masks.nameLabel"),
      defaultValue: padrao || "",
      validate: (v) => (v ? null : t("refine.masks.nameEmpty")),
    });

  // Cria sem exibir e abre a nova. O nome volta normalizado do servidor,
  // então a aberta é procurada na lista da resposta.
  const criarEAbrir = async (nome, origem) => {
    const res = await executar(() => backend.api.createMask(backend.project.id, nome, origem, false));
    if (!res) return null;
    const nomes = ((res.masks && res.masks.masks) || []).map((m) => m.name);
    const criada = nomes.includes(nome.trim()) ? nome.trim() : nomes[nomes.length - 1];
    update({ maskOpen: criada });
    return criada;
  };

  const criar = async (origem) => {
    const nome = await pedirNome(
      origem ? t("refine.masks.duplicateTitle", { name: origem }) : t("refine.masks.newTitle"),
      origem ? t("refine.masks.copyOf", { name: origem }) : "",
    );
    if (nome) await criarEAbrir(nome, origem);
  };

  // Máscara nova já com os rótulos do Original, como rascunho: o ponto de
  // partida de quem vai traduzir.
  const criarComOsAtuais = async () => {
    const nome = await pedirNome(t("refine.masks.newTitle"), "");
    if (!nome) return;
    const criada = await criarEAbrir(nome, null);
    if (criada) {
      const atuais = Object.fromEntries(topicList.map((tp) => [tp.n, rotuloDoOriginal(tp)]));
      update({ maskOpen: criada, maskEdits: comEdicoes(maskEdits, criada, "topics", atuais) });
    }
  };

  const renomear = async () => {
    const nome = await pedirNome(t("refine.masks.renameTitle", { name: aberta }), aberta);
    if (!nome || nome === aberta) return;
    const res = await executar(() => backend.api.patchMask(backend.project.id, aberta, { name: nome }));
    if (res) update({ maskOpen: nome.trim(), maskEdits: renomearEdicoes(maskEdits, aberta, nome.trim()) });
  };

  const excluir = async () => {
    const ok = await dialogs.confirm({
      title: t("refine.masks.deleteTitle", { name: aberta }),
      message: t("refine.masks.deleteMessage"),
      okLabel: t("refine.masks.deleteOk"),
      variant: "danger",
    });
    if (!ok) return;
    const res = await executar(() => backend.api.deleteMask(backend.project.id, aberta));
    if (res) update({ maskOpen: null, maskEdits: semEdicoes(maskEdits, aberta) });
  };

  const exibir = (ligado) =>
    executar(() => backend.api.setActiveMask(backend.project.id, ligado ? aberta : null));

  // Salvar grava os escopos editáveis de uma vez, num pedido só — é o
  // gesto que tira a marca de defasagem, e deixar um escopo para trás faria
  // a marca voltar na próxima leitura. Pré-fusão só existe depois da fusão.
  const salvar = async () => {
    if (!aberta) return;
    await executar(async () => {
      const gravados = { ...RASCUNHO_VAZIO };
      for (const e of escopos) gravados[e] = cleanLabelsStr(draft[e]);
      const res = await backend.api.patchMask(backend.project.id, aberta, {
        scopes: Object.fromEntries(escopos.map((e) => [e, gravados[e]])),
      });
      setSalvo(gravados);
      update({ maskEdits: semEdicoes(maskEdits, aberta) });
      setVersao((v) => v + 1);
      return res;
    }, t("refine.masks.savedAll", { count: naoSalvas, name: aberta }));
  };

  // Limpar marca cada campo preenchido como apagado: só gravar tira os
  // rótulos do disco. ``alvos`` é o escopo aberto ou todos.
  const limparEscopos = (alvos) => {
    let novas = maskEdits;
    for (const e of alvos) {
      const apagados = Object.fromEntries(Object.keys(draft[e] || {}).map((k) => [k, ""]));
      novas = comEdicoes(novas, aberta, e, apagados);
    }
    update({ maskEdits: novas });
  };

  const limparTudo = async () => {
    const ok = await dialogs.confirm({
      title: t("refine.masks.clearAllTitle", { name: aberta }),
      message: t("refine.masks.clearAllMessage"),
      okLabel: t("refine.masks.clearAllOk"),
      variant: "danger",
    });
    if (ok) limparEscopos(escopos);
  };

  // Copia o Original para os campos vazios. Com a máscara exibida, o
  // rótulo em vigor do tópico já é o dela, então o do Original vem à parte.
  const preencherComOsAtuais = () => {
    const vazios = {};
    for (const tp of topicList) if (!(draft.topics[tp.n] || "").trim()) vazios[tp.n] = rotuloDoOriginal(tp);
    update({ maskEdits: comEdicoes(maskEdits, aberta, "topics", vazios) });
  };

  const exportar = async () => {
    await executar(async () => {
      const linhas = [
        ...linhasDeTopicos("topic", topicList, draft.topics),
        ...(rs.fusion_applied
          ? linhasDeTopicos("pre_fusion", rs.pre_fusion_topics || [], draft.pre_fusion)
          : []),
        ...linhasDeVocabulario(nucleo, draft.vocabulary),
        ...linhasDeMetadados(inventario, draft.metadata),
      ];
      await backend.api.downloadMaskSheet(backend.project.id, linhas, nomeDeArquivo(backend.project.name, aberta, t("exports:files.mask")));
      return null;
    }, t("refine.masks.exported", { name: aberta }));
  };

  // Importar grava direto, escopo por escopo: o arquivo é o lote, e
  // deixá-lo como rascunho esconderia os escopos que a tela não mostra.
  const importar = async (arquivo) => {
    if (!aberta || !arquivo) return;
    let lido = null;
    try {
      lido = /\.xlsx$/i.test(arquivo.name)
        ? interpretarLinhas((await backend.api.readMaskSheet(backend.project.id, arquivo)).linhas)
        : interpretarCsv(await arquivo.text());
    } catch {
      lido = null;
    }
    if (!lido) {
      setErro(t("refine.masks.importBadFormat"));
      return;
    }
    const entradas = Object.entries(lido.escopos);
    if (!entradas.length) {
      setErro(t("refine.masks.importEmpty"));
      return;
    }
    const total = entradas.reduce((n, [, rotulos]) => n + Object.keys(rotulos).length, 0);
    await executar(async () => {
      const res = await backend.api.patchMask(backend.project.id, aberta, { scopes: lido.escopos });
      const recarregado = await Promise.all(
        ESCOPOS_EDITAVEIS.map((e) => backend.api.getMaskScope(backend.project.id, aberta, e)),
      );
      setSalvo(rascunhoDe(recarregado));
      update({ maskEdits: semEdicoes(maskEdits, aberta) });
      setVersao((v) => v + 1);
      return res;
    }, t("refine.masks.imported", { count: total, skipped: lido.ignoradas }));
  };

  const setRotulo = (e, n, valor) => update({ maskEdits: comEdicao(maskEdits, aberta, e, n, valor) });
  const cobertura = (e) => (resumo && resumo.coverage && resumo.coverage[e]) || 0;
  const desabilitado = ocupado || pending.labels || pending.exclude;

  const totais = {
    topics: topicList.length,
    pre_fusion: (rs.pre_fusion_topics || []).length,
    vocabulary: contarTermos(nucleo, draft.vocabulary),
    metadata: totalModalidades,
  };
  const nomesDeEscopo = {
    topics: t("refine.masks.scopeTopics"),
    pre_fusion: t("refine.masks.scopePreFusion"),
    vocabulary: t("refine.masks.scopeVocabulary"),
    metadata: t("refine.masks.scopeMetadata"),
  };

  // Limpar a seção aberta pede confirmação com o nome dela e quantos
  // rótulos saem: o item fica num menu, e "escopo" não dizia qual.
  const nomeDaSecao = (nomesDeEscopo[escopo] || "").toLocaleLowerCase();
  const preenchidosNaSecao = Object.values(draft[escopo] || {}).filter((v) => (v || "").trim()).length;
  const limparSecao = async () => {
    const ok = await dialogs.confirm({
      title: t("refine.masks.clearScopeTitle", { scope: nomeDaSecao }),
      message: t("refine.masks.clearScopeMessage", {
        count: preenchidosNaSecao,
        scope: nomeDaSecao,
        name: aberta,
      }),
      okLabel: t("refine.masks.clearScopeOk"),
      variant: "danger",
    });
    if (ok) limparEscopos([escopo]);
  };

  const itensDeCriar = [
    { label: t("refine.masks.newEmpty"), onClick: () => criar(null) },
    { label: t("refine.masks.createFromCurrent"), onClick: criarComOsAtuais },
  ];

  const help = {
    what: t("refine.help.masks.what"),
  };

  // Sem máscara nenhuma: só o convite a criar a primeira.
  if (!aberta) {
    return (
      <RefinePane
        title={t("refine.masks.title")}
        help={help}
        actions={
          <MenuMais
            titulo={t("refine.masks.newTitle")}
            disabled={desabilitado}
            gatilho={{ className: "btn primary compact", label: `+ ${t("refine.masks.newButton")}` }}
            itens={itensDeCriar}
          />
        }
        success={aviso}
        error={erro}
        draft=""
      >
        <div style={noteStyle}>{t("refine.masks.none")}</div>
      </RefinePane>
    );
  }

  const pendente = edicaoPendente({
    count: naoSalvas,
    busy: ocupado && naoSalvas > 0,
    disabled: desabilitado,
    applyLabel: t("refine.masks.save"),
    onApply: salvar,
    onDiscard: () => update({ maskEdits: semEdicoes(maskEdits, aberta) }),
    t,
  });

  const info = (
    <>
      <Toggle
        value={exibida === aberta}
        onChange={exibir}
        name={t("refine.masks.showToggle")}
        onLabel={t("refine.masks.shownOn")}
        offLabel={t("refine.masks.shownOff")}
        disabled={desabilitado}
      />
      {defasada && (
        <span className="mask-stale" title={t("refine.masks.staleNote")}>
          {" · "}⚠ {t("refine.masks.staleShort")}
        </span>
      )}
      {pendente.info && " · "}
      {pendente.info}
    </>
  );

  // Defasada sem edição ainda pede o Salvar: gravar é a revisão que tira a
  // marca.
  const acaoSalvar =
    pendente.acao ||
    (defasada && (
      <button className="btn primary compact" onClick={salvar} disabled={desabilitado}>
        <PlayIcon />{t("refine.masks.save")}
      </button>
    ));

  const actions = (
    <>
      {acaoSalvar}
      <BotaoDeEnvio
        aceita=".xlsx,.csv"
        titulo={t("refine.masks.importTip")}
        disabled={desabilitado}
        onArquivo={importar}
      />
      <button
        type="button"
        className="config-trigger download-trigger"
        title={t("refine.masks.exportTip")}
        aria-label={t("refine.masks.exportTip")}
        disabled={desabilitado}
        onClick={exportar}
      >
        <IconDownload size={14} />
      </button>
      <MenuMais
        disabled={desabilitado}
        titulo={t("refine.masks.menuTitle")}
        itens={[
          { label: t("refine.masks.rename"), onClick: renomear },
          { label: t("refine.masks.duplicate"), onClick: () => criar(aberta) },
          { label: t("refine.masks.fillFromCurrent"), onClick: preencherComOsAtuais },
          {
            label: t("refine.masks.clearScopeNamed", { scope: nomeDaSecao }),
            onClick: limparSecao,
            danger: true,
            disabled: !preenchidosNaSecao,
          },
          { label: t("refine.masks.clearAll"), onClick: limparTudo, danger: true },
        ]}
      />
      <BotaoIcone icone="excluir" titulo={t("refine.masks.delete")} onClick={excluir} disabled={desabilitado} />
    </>
  );

  const comum = { disabled: desabilitado, onSubmit: salvar };

  return (
    <RefinePane
      title={t("refine.masks.title")}
      help={help}
      switcher={
        <CardsDeMascara
          lista={lista}
          aberta={aberta}
          exibida={exibida}
          maskEdits={maskEdits}
          totalTopicos={topicList.length}
          disabled={desabilitado}
          onAbrir={(nome) => update({ maskOpen: nome })}
          itensDeCriar={itensDeCriar}
        />
      }
      info={info}
      actions={actions}
      success={aviso}
      error={erro}
      draft={JSON.stringify(edicoes)}
      head={
        <EscoposEFerramentas
          escopos={escopos}
          escopo={escopo}
          nomes={nomesDeEscopo}
          cobertura={cobertura}
          totais={totais}
          edicoes={edicoes}
          busca={busca}
          setBusca={setBusca}
          filtro={filtro}
          ordem={refineState.vocabOrder || "topic"}
          update={update}
        />
      }
    >
      {escopo === "topics" && (
        <LabelGrid
          topics={filtrarTopicos(topicList, congelado.topics, busca, filtro)}
          values={draft.topics}
          onChange={(n, v) => setRotulo("topics", n, v)}
          {...comum}
        />
      )}
      {escopo === "pre_fusion" && (
        <LabelGrid
          topics={filtrarTopicos(rs.pre_fusion_topics || [], congelado.pre_fusion, busca, filtro)}
          values={draft.pre_fusion}
          onChange={(n, v) => setRotulo("pre_fusion", n, v)}
          {...comum}
        />
      )}
      {escopo === "vocabulary" && (
        <VocabularyScope
          backend={backend}
          nucleo={nucleo}
          auditoria={auditoria}
          erro={erroNucleo}
          busca={busca}
          filtro={filtro}
          ordem={refineState.vocabOrder || "topic"}
          topicList={topicList}
          values={draft.vocabulary}
          filterValues={congelado.vocabulary}
          onChange={(termo, valor) => setRotulo("vocabulary", termo, valor)}
          {...comum}
        />
      )}
      {escopo === "metadata" && (
        <MetadataScope
          inventario={inventario}
          erro={erroInventario}
          busca={busca}
          filtro={filtro}
          values={draft.metadata}
          filterValues={congelado.metadata}
          onChange={(chave, valor) => setRotulo("metadata", chave, valor)}
          {...comum}
        />
      )}
    </RefinePane>
  );
}

export { MasksTab, filtrarTopicos, passaNoFiltro };
