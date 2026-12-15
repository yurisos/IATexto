// step_corpus.jsx — Etapa 01 do assistente (Corpus + variáveis de metadados integradas).
//
// Inclui a seção "Variáveis detectadas", com a tabela das variáveis de uma
// planilha. Para corpora .txt/.docx sem colunas detectadas a seção não
// aparece.

import React, { useLayoutEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { useDialogs } from "../ui_dialogs.jsx";
import { HeaderStats, Kv, KvGrupo, SideAid, StepHeader, TextoB } from "../orchestration/wizard_ui.jsx";
import { StepSplit } from "../split.jsx";
import { HelpTip, StatusNote } from "../orchestration/primitives.jsx";
import { localeUi } from "../i18n/index.js";
import { rotuloDoFormato } from "../formatos_de_data.js";
import { IconUpload } from "../icons.jsx";

// A partir de quantas modalidades a Etapa 01 sugere rever a tipagem de
// uma variável categórica. Não é limite: a variável segue nos testes. Acima
// de cinquenta categorias ela já não se lê numa legenda, e quase sempre é
// identificador ou texto livre.
const MAX_MODALIDADES_SEM_AVISO = 50;

// Motivos (``coluna_texto_motivo`` do LoadStage) em que o backend escolheu
// a coluna de texto sozinho, sem honrar uma escolha do usuário.
const MOTIVOS_AUTOMATICOS = new Set(["mais palavras", "última coluna"]);

// As fontes de texto juntas no topo da lista (papel "texto" e códigos
// ``-*``, mesmo excluídos), na ordem em que já estavam; as demais em
// seguida, também sem reordenar.
function comTextosNoTopo(variaveis) {
  const fonte = (v) => v.type === "texto" || v.source === "code";
  return [...variaveis.filter(fonte), ...variaveis.filter((v) => !fonte(v))];
}

// Seta de upload da área de arquivo: o ícone de todo import do app.
function UploadIcon() {
  return <IconUpload size={22} />;
}

// A partir de quantas variáveis a tabela se divide em duas colunas.
const MIN_VARIAVEIS_DUAS_COLUNAS = 4;

// Largura mínima de cada tabela e o vão entre elas; espelham o
// ``.meta-table-cols`` do styles.css.
const LARGURA_MIN_TABELA = 300;
const VAO_TABELAS = 16;

// Largura do elemento, acompanhada por ResizeObserver. Devolve [ref de
// callback, largura]; a largura é null até a primeira medida.
function useLarguraDoElemento() {
  const [no, setNo] = useState(null);
  const [largura, setLargura] = useState(null);
  useLayoutEffect(() => {
    if (!no) return undefined;
    setLargura(no.clientWidth);
    const obs = new ResizeObserver(() => setLargura(no.clientWidth));
    obs.observe(no);
    return () => obs.disconnect();
  }, [no]);
  return [setNo, largura];
}

// Fatias da lista de variáveis, uma por coluna, como pares [índice inicial,
// fatia]: metade em cada coluna (a primeira leva a sobra), ou uma só com
// poucas variáveis ou sem largura para duas (uma tabela só, com um único
// cabeçalho, em vez de duas empilhadas).
function colunasDeVariaveis(variaveis, cabemDuas) {
  if (!cabemDuas || variaveis.length < MIN_VARIAVEIS_DUAS_COLUNAS) return [[0, variaveis]];
  const meio = Math.ceil(variaveis.length / 2);
  return [[0, variaveis.slice(0, meio)], [meio, variaveis.slice(meio)]];
}

/* ============== ETAPA 01 — BANCO DE DADOS ============== */
function StepCorpus({ state, setState, backend }) {
  const { t } = useTranslation("preparation");
  const dialogs = useDialogs();
  const fileInput = useRef();
  const corpus = state.corpus;
  const meta = state.metadata;
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadError, setUploadError] = useState(null);
  const [refTabelas, larguraTabelas] = useLarguraDoElemento();
  // Drag & drop. Alternado pelos eventos de arraste na dropzone
  // para o destaque da borda; limpo no leave/drop.
  const [dragActive, setDragActive] = useState(false);

  // Colunas não-texto detectadas na planilha enviada — elas viram a
  // semente para ``state.metadata.variables``. Para corpora .txt/.docx
  // o meta da planilha é null, então esta lista fica vazia e a seção
  // de variáveis nunca é renderizada.
  // ``detectedCols`` já vem sem a coluna de corpus (é
  // ``metadata_columns`` do backend). O filtro extra cobre
  // ``spreadsheetMeta`` gravado por versões anteriores, que guardavam
  // todas as colunas do DataFrame — inclusive a canônica ``Texto``.
  const detectedCols = (corpus.spreadsheetMeta?.detectedCols || []).filter(
    (c) => c !== "Texto" && c !== corpus.spreadsheetMeta?.textColumn,
  );
  // Códigos ``-*`` de um corpus do IRaMuTeQ, ativos e excluídos. Cada um é
  // uma fonte de texto na lista, que só pode ser texto ou excluído.
  const textCodes = backend.project.backend?.textCodes || corpus.spreadsheetMeta?.textCodes || [];
  const hasDetected = detectedCols.length > 0 || textCodes.length > 1;

  // Colunas que viraram corpus, detectadas automaticamente ou escolhidas
  // pelo usuário; o backend devolve sempre as que estão valendo, na ordem
  // da planilha. Vêm a cada PATCH (não só no upload) porque marcar uma
  // variável como "texto" re-roda o carregamento e o snapshot do upload
  // fica obsoleto. Com duas ou mais, os textos são empilhados.
  const backendStatus = backend.project.backend || {};
  const textColumn = backendStatus.textColumn || corpus.spreadsheetMeta?.textColumn || null;
  const textColumns =
    backendStatus.textColumns || corpus.spreadsheetMeta?.textColumns || (textColumn ? [textColumn] : []);
  const empilhado = textColumns.length >= 2;
  const nDescartados = backendStatus.nTextosDescartados || 0;
  const descartadosPorFonte = Object.entries(backendStatus.nDiscardedBySource || {})
    .filter(([, n]) => n > 0)
    .map(([fonte, n]) => `${fonte}: ${n.toLocaleString(localeUi())}`)
    .join(" · ");
  const nFontesDeTexto = meta.variables.filter((v) => v.type === "texto").length;
  // A única fonte de texto que resta não muda de papel nem sai da lista:
  // sem ela o backend voltaria à detecção automática em silêncio.
  const ultimaFonte = (v) => v.type === "texto" && nFontesDeTexto === 1;

  // Aviso de cardinalidade. Não bloqueia nada: um identificador é uma
  // variável legítima (a entrevista de cada segmento, por exemplo). O aviso
  // só lembra que, sem interesse na associação, o papel descritiva serve.
  // Só vale para "categórica", que é o único tipo que entra nos testes.
  const modalidadesDe = (v) => corpus.spreadsheetMeta?.modalities?.[v.column ?? v.name];
  const excedeModalidades = (v) =>
    v.type === "categórica" && (modalidadesDe(v) || 0) > MAX_MODALIDADES_SEM_AVISO;

  // Formato de data da coluna tipada como temporal, detectado no upload
  // (``iatexto/datas.py``). Só informa, não bloqueia: o formato
  // e quantos valores ele lê, e os avisos de dia/mês ambíguo, falta de ano
  // e valores não lidos. Projeto enviado antes da detecção não a tem
  // guardada, e fica sem a linha até o arquivo ser reenviado.
  const linhasDoFormato = (v) => {
    const d = v.type === "temporal" ? corpus.spreadsheetMeta?.dateFormats?.[v.column ?? v.name] : null;
    if (!d) return [];
    const exemplos = (d.nao_lidos || []).join(", ");
    if (!d.formato) return [{ aviso: true, texto: t("corpus.dateFormat.none", { exemplos }) }];
    const numero = (n) => n.toLocaleString(localeUi());
    const linhas = [{
      aviso: false,
      texto: t("corpus.dateFormat.recognized", {
        formato: rotuloDoFormato(t, d.formato),
        lidos: numero(d.lidos),
        total: numero(d.total),
      }),
    }];
    if (d.ambiguo) {
      linhas.push({ aviso: true, texto: t("corpus.dateFormat.ambiguous", { alternativa: rotuloDoFormato(t, d.alternativa) }) });
    }
    if (d.sem_ano) linhas.push({ aviso: true, texto: t("corpus.dateFormat.noYear") });
    if (d.lidos < d.total) linhas.push({ aviso: true, texto: t("corpus.dateFormat.unread", { exemplos }) });
    return linhas;
  };

  // Monta a lista de variáveis a partir do que o backend reporta: as
  // colunas de corpus em primeiro lugar, já rotuladas "texto", e as
  // colunas de contexto em seguida. Rótulo renomeado e papel escolhido
  // são preservados casando pela coluna original.
  //
  // As colunas de corpus entram na lista de propósito, e no topo: é assim
  // que o usuário confere quais colunas foram escolhidas e troca por
  // outras, sem precisar de um aviso à parte. Elas não constam em
  // ``metadataColumns`` justamente por terem virado o texto, então são
  // acrescentadas aqui. Num corpus do IRaMuTeQ com códigos, as fontes são
  // os códigos, e um código que o usuário excluiu continua excluído.
  const buildVariables = (textCols, contextCols, atuais, codigos = []) => {
    const byColumn = new Map((atuais || []).map((v) => [v.column ?? v.name, v]));
    const doTexto = codigos.length
      ? codigos.map((c) => {
          const old = byColumn.get(c);
          const tipo = old?.source === "code" && old.type === "excluído" ? "excluído" : "texto";
          return { ...(old || { name: c }), column: c, type: tipo, source: "code" };
        })
      : textCols.map((c) => ({ ...(byColumn.get(c) || { name: c }), column: c, type: "texto" }));
    return [
      ...doTexto,
      ...contextCols
        .filter((c) => !textCols.includes(c))
        .map((c) => {
          const old = byColumn.get(c);
          return old && old.type !== "texto"
            ? { ...old, column: c }
            : { name: c, column: c, type: "categórica" };
        }),
    ];
  };

  // Auto-popula ``state.metadata.variables`` quando um upload de
  // planilha retorna colunas detectadas E nenhuma variável foi
  // definida ainda. Os tipos (categórica / temporal / linguística /
  // tópico) são PAPÉIS, não classificações de conteúdo: adivinhá-los
  // pelo nome da coluna é pouco confiável. O default é "categórica", e o
  // usuário marca os papéis explicitamente. A exceção é o papel "texto":
  // esse o backend já resolveu, e a linha entra na lista com ele
  // preenchido.
  React.useEffect(() => {
    if (!hasDetected) return;
    if (meta.variables.length > 0) return;
    const vars = buildVariables(textColumns, detectedCols, [], textCodes);
    setState({ ...state, metadata: { ...meta, variables: vars } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasDetected, detectedCols.join("|"), textCodes.join("|")]);

  // Reconcilia a lista quando as colunas de corpus mudam SEM novo upload.
  // O caso que sobra é o backend ter decidido uma coluna que o front não
  // marcou (detecção automática, ou a escolha não existe mais no arquivo):
  // ela é promovida a "texto". Nada é rebaixado aqui, porque quem tira uma
  // coluna do texto é o usuário, e a lista já reflete a escolha dele antes
  // do PATCH voltar.
  //
  // Só promove quando o backend ignorou a escolha do usuário por inteiro
  // (nenhuma das fontes marcadas aparece na resposta). Se alguma aparece,
  // a resposta é de um PATCH anterior à última edição: com um arquivo
  // grande o load leva segundos, e promover ali trazia de volta, como
  // "texto", a coluna que o usuário tinha acabado de excluir.
  //
  // Importante: isto NÃO é ``buildVariables`` contra a lista bruta de
  // colunas do backend. Aquela reconstrução é correta só no re-upload,
  // onde o arquivo é genuinamente outro. Aqui o arquivo é o mesmo, e usar
  // ``metadataColumns`` como fonte reintroduzia como "categórica" qualquer
  // variável que o usuário já tinha excluído da análise.
  //
  // Só com as fontes que o BACKEND informa (``backendStatus.textColumns``).
  // O fallback ``spreadsheetMeta.textColumns`` é o retrato do upload e
  // nunca se atualiza: num projeto em que a coluna foi trocada depois do
  // upload, aberto antes de o backend carregar o contexto (lista vem com
  // ``textColumns: null``), ele "provava" que a escolha fora ignorada, a
  // coluna antiga era promovida a texto e o PATCH refazia a carga,
  // invalidando o pipeline inteiro.
  //
  // E só quando o BACKEND decidiu sozinho (motivo "mais palavras" ou
  // "última coluna": a escolha não existe no arquivo). Com motivo
  // "escolha do usuário", a carga honrou o que lhe foi pedido; se a lista
  // difere, a resposta é só anterior à última edição (um ``refresh`` no
  // meio de uma carga lenta, por exemplo) e promover desfaria a edição.
  // Diferente da guarda acima, este sinal não depende de qual resposta
  // chega primeiro.
  const fontesDoBackend = backendStatus.textColumns || [];
  const backendDecidiuSozinho = MOTIVOS_AUTOMATICOS.has(backendStatus.textColumnReason);
  React.useEffect(() => {
    if (!backendDecidiuSozinho || !fontesDoBackend.length || !meta.variables.length) return;
    const marcadas = new Set(
      meta.variables.filter((v) => v.type === "texto" || v.source === "code").map((v) => v.column ?? v.name),
    );
    const faltando = fontesDoBackend.filter((c) => !marcadas.has(c));
    if (!faltando.length) return;
    const escolhaAceita = meta.variables.some(
      (v) => v.type === "texto" && v.source !== "code" && fontesDoBackend.includes(v.column ?? v.name),
    );
    if (escolhaAceita) return;
    const promovidas = faltando.map((c) => {
      const atual = meta.variables.find((v) => (v.column ?? v.name) === c);
      const codigo = textCodes.includes(c) ? { source: "code" } : {};
      return { ...(atual || { name: c }), column: c, type: "texto", ...codigo };
    });
    const resto = meta.variables.filter((v) => !faltando.includes(v.column ?? v.name));
    setState({ ...state, metadata: { ...meta, variables: comTextosNoTopo([...promovidas, ...resto]) } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fontesDoBackend.join("|"), backendDecidiuSozinho]);

  // Marcar uma variável como "texto" acrescenta uma fonte: com duas ou
  // mais, cada célula vira um texto (empilhamento). As linhas de texto
  // ficam juntas no topo, e a promovida vai para lá na hora; a
  // reconciliação faria isso sozinha, mas só depois do PATCH.
  // Ligar ou desligar o modo multilíngue (variável linguística) troca o
  // padrão dos vetores de termos do SBERT: em corpus multilíngue os
  // contextuais aproximam os termos pelo idioma dos documentos, então o
  // padrão vira "isolados". A Etapa 05 segue permitindo a outra opção.
  const comVariaveis = (variables) => {
    const ehMultilingue = (vs) => vs.some((v) => v.type === "linguística");
    const depois = ehMultilingue(variables);
    const embed = ehMultilingue(meta.variables) === depois
      ? state.embed
      : { ...state.embed, sbertWordVectors: depois ? "isolated" : "contextual" };
    return { ...state, embed, metadata: { ...meta, variables } };
  };
  const updateVar = (i, patch) => {
    const variables = meta.variables.map((v, idx) => (idx === i ? { ...v, ...patch } : v));
    setState(comVariaveis(comTextosNoTopo(variables)));
  };
  const removeVar = (i) => {
    setState(comVariaveis(meta.variables.filter((_, idx) => idx !== i)));
  };

  // Remover o arquivo tira o corpus do projeto inteiro, não só da lista:
  // o backend apaga o arquivo e o pipeline derivado, e aqui saem junto as
  // colunas detectadas e as variáveis, que descreviam o arquivo antigo.
  // Sem isso a seção de variáveis seguia na tela e o próximo envio
  // herdava rótulos e papéis do banco anterior. Pede confirmação sempre;
  // a mensagem cita as etapas só quando há alguma além do carregamento.
  const removeFile = async (entry) => {
    if (uploading) return;
    const ran = (backendStatus.completedStages || []).some((stage) => stage !== "load");
    const ok = await dialogs.confirm({
      title: t("corpus.removeTitle"),
      message: t(ran ? "corpus.removeMessageRan" : "corpus.removeMessage", { name: entry.name }),
      okLabel: t("common:actions.remove"),
      cancelLabel: t("common:actions.cancel"),
      variant: "danger",
    });
    if (!ok) return;
    try {
      await backend.api.deleteCorpus(backend.project.id);
    } catch (err) {
      dialogs.toast({ kind: "error", title: t("corpus.removeFailedTitle"), message: err.message || String(err) });
      return;
    }
    setUploadError(null);
    setState({
      ...state,
      corpus: { ...corpus, files: [], spreadsheetMeta: null },
      metadata: { ...meta, variables: [] },
    });
    backend.refresh && backend.refresh();
  };

  const triggerFilePicker = () => {
    if (uploading) return;
    fileInput.current && fileInput.current.click();
  };

  // Handler de drop. Imita o caminho do seletor de arquivos:
  // sintetiza um objeto parecido com um evento para que handleFileChosen
  // possa permanecer inalterado.
  const handleDrop = (event) => {
    event.preventDefault();
    setDragActive(false);
    if (uploading) return;
    const files = Array.from(event.dataTransfer?.files || []);
    if (!files.length) return;
    handleFileChosen({ target: { files, value: "" } });
  };

  // Recarregar: relê do disco o arquivo do corpus (Electron, com o caminho
  // guardado) e o envia de novo pelo mesmo caminho do upload, que refaz a
  // detecção de colunas. O envio zera as etapas executadas, por isso pede
  // confirmação quando há alguma além do carregamento. Sem caminho
  // conhecido (navegador, projeto anterior, arquivo movido), abre o
  // seletor.
  const reloadFile = async (entry) => {
    if (uploading) return;
    const bridge = window.iatexto;
    if (!entry.path || !bridge?.readCorpusFile) {
      triggerFilePicker();
      return;
    }
    const ran = (backendStatus.completedStages || []).some((stage) => stage !== "load");
    if (ran) {
      const ok = await dialogs.confirm({
        title: t("corpus.reloadTitle"),
        message: t("corpus.reloadMessage", { name: entry.name }),
        okLabel: t("corpus.reload"),
        cancelLabel: t("common:actions.cancel"),
      });
      if (!ok) return;
    }
    const read = await bridge.readCorpusFile(entry.path);
    if (read.error) {
      dialogs.toast({ kind: "warning", title: t("corpus.reloadMissingTitle"), message: t("corpus.reloadMissing", { path: entry.path }) });
      triggerFilePicker();
      return;
    }
    const file = new File([read.data], read.name);
    handleFileChosen({ target: { files: [file], value: "" } }, entry.path);
  };

  const handleFileChosen = async (event, sourcePath = null) => {
    const files = Array.from(event.target.files || []);
    event.target.value = ""; // reseta para que o mesmo arquivo possa ser escolhido de novo depois
    if (!files.length) return;

    // O endpoint /corpus do backend aceita UM arquivo por chamada.
    // Para o assistente lidar com seleção de múltiplos arquivos no
    // futuro, precisaríamos de suporte a zip ou uploads em lote — por
    // ora, pega o primeiro e avisa se o usuário escolheu mais.
    if (files.length > 1) {
      dialogs.toast({
        kind: "warning",
        title: t("corpus.multiFilesTitle"),
        message: t("corpus.multiFilesMessage", { name: files[0].name }),
      });
    }
    const file = files[0];

    setUploading(true);
    setProgress(0);
    setUploadError(null);

    try {
      const response = await backend.api.uploadCorpus(
        backend.project.id,
        file,
        (p) => setProgress(p),
      );

      // Constrói uma entrada CorpusFile a partir da resposta. ``words``
      // é a contagem de segmentos (que é 0 até o pré-processamento
      // rodar); para a visão da Etapa 01 aproximamos com a contagem de
      // textos.
      const ext = file.name.split(".").pop().toLowerCase();
      const sizeMB = file.size / (1024 * 1024);
      const newFile = {
        name: file.name,
        size: sizeMB,
        words: response.n_textos,
        lang: state.preproc.stopwordsLang || "",
        ext,
        path: sourcePath || window.iatexto?.filePath?.(file) || null,
      };

      // Cabeçalhos .txt no formato do IRaMuTeQ também produzem colunas de
      // metadados. ``response.metadata_columns`` é populado para QUALQUER
      // upload que gere colunas não-Texto, então alimentamos
      // spreadsheetMeta independentemente da extensão do arquivo, desde
      // que haja colunas a exibir. O formato da resposta é a fonte da
      // verdade.
      const fontesDeTexto = response.text_columns_source?.length
        ? response.text_columns_source
        : response.text_column_source
          ? [response.text_column_source]
          : [];
      const codigos = response.text_codes || [];
      const hasMetadataColumns =
        (Array.isArray(response.metadata_columns) && response.metadata_columns.length > 0) ||
        fontesDeTexto.length > 1 ||
        codigos.length > 1;
      const newCorpus = Object.assign({}, corpus, {
        files: [newFile], // modelo de arquivo único — substitui, não anexa
        // Nome da fonte dos blocos sem -*, no idioma do upload. Fica fixo no
        // projeto, porque é o nome da variável e da binária.
        noCodeName: response.no_code_name || null,
        spreadsheetMeta: hasMetadataColumns
          ? {
              filename: file.name,
              rows: response.n_textos,
              // Nome de ORIGEM da coluna de corpus, não o canônico
              // ``Texto``: é ele que casa com uma entrada real de
              // ``metadata.variables`` quando o backend ainda não
              // respondeu (projeto reaberto, backend reiniciado).
              textColumn: response.text_column_source || null,
              textColumns: fontesDeTexto,
              textCodes: codigos,
              detectedCols: response.metadata_columns || [],
              // Contado uma vez pelo backend, no upload. Guardado aqui
              // porque num projeto reaberto recontar custaria ler o
              // parquet do corpus só para desenhar um aviso.
              modalities: response.metadata_modalities || {},
              // Formato de data detectado por coluna, para a linha sob a
              // coluna tipada como temporal.
              dateFormats: response.metadata_date_formats || {},
            }
          : null,
      });

      // Um novo envio refaz a atribuição de variáveis: preservar a lista
      // anterior com colunas diferentes deixaria o estado inconsistente
      // (colunas inexistentes na lista, colunas novas sem entrada).
      //
      // Reconcilia por COLUNA ORIGINAL (``v.column ?? v.name``): preserva
      // rótulo renomeado e tipo quando a mesma coluna CSV reaparece.
      // Colunas que sumiram do arquivo somem do estado também. As colunas
      // que o backend resolveu como corpus encabeçam a lista, já com o
      // papel "texto" — elas não vêm em ``metadata_columns`` porque
      // não são metadado.
      const reconciledVars = buildVariables(
        fontesDeTexto,
        response.metadata_columns || [],
        state.metadata.variables || [],
        codigos,
      );
      const newMetadata = { ...state.metadata, variables: reconciledVars };

      setState(Object.assign({}, state, { corpus: newCorpus, metadata: newMetadata }));
      backend.refresh && backend.refresh();
    } catch (err) {
      console.error("Upload failed:", err);
      setUploadError(err.message || String(err));
    } finally {
      setUploading(false);
      setProgress(0);
    }
  };

  // A contagem do backend tem precedência sobre a guardada no upload:
  // trocar a coluna de corpus re-roda o load e muda quantos textos
  // existem (colunas parcialmente preenchidas descartam linhas).
  const totalWords =
    backendStatus.nTextos ?? corpus.files.reduce((a, f) => a + f.words, 0);
  const rotulosDasFontes = textColumns.map(
    (c) => meta.variables.find((v) => (v.column ?? v.name) === c)?.name || c,
  );
  const contextVars = meta.variables.filter((v) => v.type !== "texto" && v.source !== "code");

  return (
    <>
      <div className="panel-main panel-main--fixed">
        <StepHeader
          kicker={t("corpus.kicker")}
          about={<Trans t={t} i18nKey="corpus.about" components={{ b: <strong />, c: <code /> }} />}
          context={
            corpus.files.length > 0 ? (
              <HeaderStats
                items={[
                  {
                    id: "texts",
                    node: <TextoB k="preparation:corpus.hdr.texts" v={{ count: totalWords, n: totalWords.toLocaleString(localeUi()) }} />,
                    title: t("corpus.hdr.textsTip"),
                  },
                  {
                    id: "vars",
                    prio: 2,
                    node: <TextoB k="preparation:corpus.hdr.variables" v={{ count: contextVars.length, n: contextVars.length }} />,
                    title: t("corpus.hdr.variablesTip"),
                  },
                  nDescartados > 0 && {
                    id: "empty",
                    prio: 1,
                    node: (
                      <TextoB
                        k={empilhado ? "preparation:corpus.hdr.emptyCells" : "preparation:corpus.hdr.emptyRows"}
                        v={{ count: nDescartados, n: nDescartados.toLocaleString(localeUi()) }}
                      />
                    ),
                    title: empilhado
                      ? t("corpus.hdr.emptyCellsTip", { detail: descartadosPorFonte })
                      : t("corpus.hdr.emptyRowsTip"),
                  },
                ]}
              />
            ) : (
              t("corpus.noFileLoaded")
            )
          }
        />

        <div className="step-body step-body--fill">
          {/* Importação com o primeiro terço, variáveis com os outros
              dois: o arquivo ocupa pouco, e uma planilha pode trazer
              dezenas de variáveis. Sem planilha a coluna de variáveis some
              e a importação ocupa a largura toda. */}
          <StepSplit chave="corpus-arquivo">

            {/* Coluna esquerda — dropzone, arquivo, import de config */}
            <div className="step-split-cfg">
              {/* Dropzone único: o backend decide a função de importação pela
                  extensão (.txt/.docx → texto, .csv/.xlsx/.json →
                  planilha). */}

              {/* Título com o mesmo cabeçalho das variáveis ao lado; os
                  formatos aceitos ficam no balão, não na área de upload. */}
              <div className="subsection-header" style={{ marginBottom: 12 }}>
                <div className="embed-col-title" style={{ marginTop: 0 }}>
                  <HelpTip
                    title={t("corpus.fileHelp.title")}
                    content={{ what: t("corpus.fileHelp.what")  }}
                  />
                </div>
              </div>

              <input
                ref={fileInput}
                type="file"
                accept=".txt,.docx,.json,.csv,.xlsx"
                style={{ display: "none" }}
                onChange={handleFileChosen}
              />

              {/* Responde a dragover/drop além de click; ``dragActive`` muda
                  a borda durante o hover do drop. */}
              <div
                className={"dropzone" + (dragActive ? " drag-active" : "")}
                onClick={triggerFilePicker}
                onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                style={uploading ? { cursor: "wait" } : {}}
              >
                <div className="dropzone-icon"><UploadIcon /></div>
                <div className="hint">
                  {uploading
                    ? t("corpus.uploading", { pct: Math.round(progress * 100) })
                    : t("corpus.dropzoneHint")}
                </div>
              </div>
              {uploadError && (
                <StatusNote kind="error" style={{ marginTop: 14 }}>
                  ⚠ {uploadError}
                </StatusNote>
              )}

              {/* Um card por arquivo: nome na primeira linha (quebra à
                  vontade), tamanho e textos na segunda. Substitui o aviso
                  "N linhas detectadas", que repetia nome e contagem. */}
              {corpus.files.length > 0 && (
                <div className="file-list">
                  {corpus.files.map((f, i) => (
                    <div className="file-row" key={i}>
                      <div className="file-icon">{f.ext.toUpperCase()}</div>
                      <div className="file-info">
                        <div className="name">{f.name}</div>
                        <div className="file-meta">
                          {f.size.toLocaleString(localeUi(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB
                          {" · "}
                          {t("corpus.fileTexts", { count: f.words, n: f.words.toLocaleString(localeUi()) })}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="reload"
                        onClick={() => reloadFile(f)}
                        disabled={uploading}
                        title={f.path ? t("corpus.reloadHint", { path: f.path }) : t("corpus.reloadPick")}
                        aria-label={t("corpus.reload")}
                      >
                        ↻
                      </button>
                      <div
                        className="rm"
                        role="button"
                        onClick={() => removeFile(f)}
                        title={t("corpus.remove")}
                        aria-label={t("corpus.remove")}
                      >
                        ×
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Coluna direita — variáveis a tipificar (com rolagem interna).
                Aparece SÓ quando o upload é uma planilha com colunas além
                da coluna de texto. Para .txt/.docx puros, esta seção é
                suprimida (sem variáveis a exibir).
                A primeira linha é a coluna de corpus, já como "texto":
                é por ela que o usuário confere a escolha do sistema e a
                troca. Categóricas alimentam χ² e AFC nos resultados;
                temporais liberam a série temporal; linguísticas ativam o
                modo multilíngue; tópico permite a modelagem
                supervisionada. */}
            {hasDetected && meta.variables.length > 0 && (
              <div className="step-split-view">
                <div className="subsection-header" style={{ marginBottom: 12, flexShrink: 0 }}>
                  <div className="embed-col-title" style={{ marginTop: 0 }}>{t("corpus.variablesTitle")}</div>
                  {/* A lista dos tipos vivia aqui em cinco linhas fixas;
                      migrou para a ajuda do cabeçalho "Tipo", onde cabe com
                      mais detalhe e sem custar altura à tabela. */}
                </div>
                {/* Preenche o que sobra da coluna e rola por dentro. Com
                    ``maxHeight`` em vh a tabela estourava a coluna e as
                    últimas variáveis ficavam cortadas. */}
                <div style={{ flex: 1, minHeight: 0, overflowY: "auto", paddingRight: 6 }}>
                  {/* Duas tabelas lado a lado, cada uma com metade das
                      variáveis em ordem; com poucas variáveis fica uma só,
                      na metade esquerda. Coluna estreita vira uma tabela
                      só, com um cabeçalho. */}
                  <div className="meta-table-cols" ref={refTabelas}>
                    {colunasDeVariaveis(
                      meta.variables,
                      larguraTabelas == null || larguraTabelas >= 2 * LARGURA_MIN_TABELA + VAO_TABELAS,
                    ).map(([inicio, fatia]) => (
                      <table className="meta-table" key={inicio}>
                        <thead>
                          <tr>
                            <th style={{ width: 32 }}>#</th>
                            <th>{t("corpus.colVariable")}</th>
                            <th style={{ width: 160 }}>
                              <HelpTip
                                title={t("corpus.typeHelp.title")}
                                content={{
                                  what: t("corpus.typeHelp.what"),
                                }}
                              />
                            </th>
                            <th style={{ width: 40 }}></th>
                          </tr>
                        </thead>
                        <tbody>
                          {fatia.map((v, j) => {
                            const i = inicio + j;
                            return (
                              <tr key={i}>
                                <td>{String(i + 1).padStart(2, "0")}</td>
                                <td className="name">
                                  <input
                                    className="input mono"
                                    value={v.name}
                                    onChange={(e) => updateVar(i, { name: e.target.value })}
                                    style={{ padding: "4px 6px", fontSize: 12 }}
                                  />
                                </td>
                                <td>
                                  <select
                                    className="mini"
                                    value={v.type}
                                    disabled={ultimaFonte(v)}
                                    title={
                                      ultimaFonte(v)
                                        ? t("corpus.lastTextSource")
                                        : v.source === "code"
                                          ? t("corpus.codeSource")
                                          : undefined
                                    }
                                    onChange={(e) => updateVar(i, { type: e.target.value })}
                                  >
                                    {v.source === "code" ? (
                                      <>
                                        <option value="texto">{t("corpus.varTypes.text")}</option>
                                        <option value="excluído">{t("corpus.varTypes.excluded")}</option>
                                      </>
                                    ) : (
                                      <>
                                        <option value="categórica">{t("corpus.varTypes.categorical")}</option>
                                        <option value="descritiva">{t("corpus.varTypes.descriptive")}</option>
                                        <option value="temporal">{t("corpus.varTypes.temporal")}</option>
                                        <option value="linguística">{t("corpus.varTypes.linguistic")}</option>
                                        <option value="tópico">{t("corpus.varTypes.topic")}</option>
                                        <option value="texto">{t("corpus.varTypes.text")}</option>
                                      </>
                                    )}
                                  </select>
                                  {excedeModalidades(v) && (
                                    <div className="meta-warn">
                                      {t("corpus.tooManyModalities", {
                                        count: modalidadesDe(v),
                                      })}
                                    </div>
                                  )}
                                  {linhasDoFormato(v).map(({ aviso, texto }) => (
                                    <div
                                      key={texto}
                                      className="meta-warn"
                                      style={aviso ? undefined : { color: "var(--ink-3)" }}
                                    >
                                      {texto}
                                    </div>
                                  ))}
                                </td>
                                {/* A última linha de texto não é removível: sem
                                    coluna de corpus não há análise, e apagá-la
                                    só devolveria a escolha à detecção
                                    automática por um caminho obscuro. Para
                                    trocar, marque outra variável como texto
                                    antes. */}
                                <td
                                  style={{
                                    textAlign: "center",
                                    cursor: ultimaFonte(v) || v.source === "code" ? "default" : "pointer",
                                    color: "var(--ink-4)",
                                  }}
                                  onClick={() => !ultimaFonte(v) && v.source !== "code" && removeVar(i)}
                                >
                                  {ultimaFonte(v) || v.source === "code" ? "" : "×"}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    ))}
                  </div>
                  {/* Não há como adicionar variável à mão: sem coluna real no
                      DataFrame ela não teria dados. */}
                </div>
              </div>
            )}

          </StepSplit>
        </div>
      </div>

      <SideAid>
        <div className="side-block">
          <h4>{t("corpus.summaryTitle")}</h4>
          <Kv k={t("corpus.kv.documents")} v={corpus.files.length} />
          {rotulosDasFontes.length > 0 && (
            <Kv
              k={t("corpus.kv.textSources", { count: rotulosDasFontes.length })}
              v={rotulosDasFontes.join(" · ")}
              stack
            />
          )}
          <Kv k={t("corpus.kv.detectedTexts")} v={totalWords.toLocaleString(localeUi())} />
          {nDescartados > 0 && (
            <Kv
              k={t(empilhado ? "corpus.kv.cellsWithoutText" : "corpus.kv.rowsWithoutText")}
              v={nDescartados.toLocaleString(localeUi())}
              title={empilhado ? descartadosPorFonte : undefined}
            />
          )}
          {/* Categóricas sempre; os outros tipos só quando ≥1, para o
              Resumo não poluir em projetos típicos. */}
          {hasDetected && (
            <KvGrupo titulo={t("corpus.kv.variables")} valor={contextVars.length}>
              <Kv k={t("corpus.kv.categorical")} v={meta.variables.filter((v) => v.type === "categórica").length} />
              {[
                ["descritiva", "descriptive"],
                ["temporal", "temporal"],
                ["linguística", "linguistic"],
                ["tópico", "topics"],
              ].map(([tipo, chave]) => {
                const n = meta.variables.filter((v) => v.type === tipo).length;
                return n > 0 && <Kv key={tipo} k={t(`corpus.kv.${chave}`)} v={n} />;
              })}
            </KvGrupo>
          )}
        </div>
      </SideAid>
    </>
  );
}

export { StepCorpus };
