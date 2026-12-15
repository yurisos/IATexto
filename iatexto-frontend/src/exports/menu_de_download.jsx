// exports/menu_de_download.jsx — o ícone de download do cabeçalho de cada
// vista e o menu de formatos que ele abre. Também o botão de envio de
// arquivo dos imports.
//
// O menu agrupa por "Imagem" e "Dados". A imagem segue sempre a tela; os
// dados mostram "Como na tela / Completo" só quando a vista diz que os
// dois diferem. O ``.xlsx`` fica desabilitado quando as linhas passam do
// limite do Excel, com a dica apontando o CSV. Cada vista entrega só os
// formatos e a função que gera o arquivo; o resto é igual em todas.

import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { mensagemDeErro } from "../i18n/errors.js";
import i18n, { localeUi } from "../i18n/index.js";
import { IconDownload, IconRefresh, IconUpload } from "../icons.jsx";
import { Popover } from "../orchestration/primitives.jsx";
import { useDialogsOpcional } from "../ui_dialogs.jsx";
import { LIMITE_LINHAS_XLSX, cabeNoExcel, formatosPossiveis } from "./arquivos.js";

// Nome mostrado no item de cada formato. O título do grupo (Imagem, Dados)
// já diz o que é; o item leva só o formato.
const FORMATOS = {
  png: ".png",
  svg: ".svg",
  xlsx: ".xlsx",
  csv: ".csv",
  json: ".json",
  graphml: ".graphml",
  html: ".html",
  txt: ".txt",
  iramuteq: ".txt (Alceste/IRaMuTeQ)",
  zip: ".zip",
};

// Formatos dos dados de um gráfico: planilha, CSV e JSON. Uma
// tabela da tela sai só em planilha e CSV.
const FORMATOS_DE_DADOS = ["xlsx", "csv", "json"];
const FORMATOS_DE_TABELA = ["xlsx", "csv"];
// Conjunto de documentos: leitura, Alceste/IRaMuTeQ (bruto ou processado),
// script e código. Sem ``.xlsx``: a célula do Excel corta textos longos.
const FORMATOS_DE_DOCUMENTOS = ["html", "iramuteq", "iramuteqProcessado", "csv", "json"];
// A partir de quantos documentos o menu avisa o tamanho do arquivo.
const AVISO_DE_TAMANHO = 2000;
// Quantidade inicial do campo dos característicos.
const QUANTIDADE_PADRAO = 100;
// Depois de quantos ms sem o arquivo o ícone vira o ↻ girando: abaixo
// disso o "Salvar como" costuma abrir antes de o aviso fazer sentido.
const DEMORA_DO_DOWNLOAD = 1000;

// Verdadeiro quando ``ativo`` já dura mais que ``DEMORA_DO_DOWNLOAD``;
// volta a falso assim que ``ativo`` cai.
function useDownloadDemorado(ativo) {
  const [demorado, setDemorado] = useState(false);
  useEffect(() => {
    if (!ativo) {
      setDemorado(false);
      return undefined;
    }
    const timer = setTimeout(() => setDemorado(true), DEMORA_DO_DOWNLOAD);
    return () => clearTimeout(timer);
  }, [ativo]);
  return demorado;
}

// Ícone de download que, num arquivo demorado, vira o ↻ girando das
// etapas em execução, no mesmo quadro.
function IconeDeDownload({ size, demorado }) {
  if (!demorado) return <IconDownload size={size} />;
  return (
    <span className="download-girando">
      <IconRefresh size={size} />
    </span>
  );
}

// Um item do menu: só o formato. Enquanto o arquivo é gerado, o item pulsa
// e o balão diz "Gerando…". ``dica`` (só nos itens extras) vai ao lado.
function ItemDeFormato({ rotulo, dica, titulo, desabilitado, gerando, onClick }) {
  const { t } = useTranslation("common");
  return (
    <button
      type="button"
      className={"download-menu__item" + (gerando ? " is-gerando" : "")}
      disabled={desabilitado}
      title={gerando ? t("downloadMenu.generating") : titulo}
      aria-busy={gerando || undefined}
      onClick={onClick}
    >
      <span className="download-menu__ext">{rotulo}</span>
      {dica && <span className="download-menu__hint">{dica}</span>}
    </button>
  );
}

// Par "Como na tela / Completo" dos dados.
function SeletorDeModo({ modo, onModo }) {
  const { t } = useTranslation("common");
  const opcoes = [
    ["tela", t("downloadMenu.screen"), t("downloadMenu.screenTip")],
    ["completo", t("downloadMenu.full"), t("downloadMenu.fullTip")],
  ];
  return (
    <div className="section-switch download-menu__modes" role="tablist">
      {opcoes.map(([chave, rotulo, dica]) => (
        <button
          key={chave}
          type="button"
          role="tab"
          aria-selected={modo === chave}
          className={"section-switch__opt" + (modo === chave ? " is-active" : "")}
          title={dica}
          onClick={() => onModo(chave)}
        >
          {rotulo}
        </button>
      ))}
    </div>
  );
}

// Rótulo de um formato. Com várias tabelas, o CSV sai em ``.zip`` (um CSV
// por tabela, mais o ``sobre.csv``), e o item diz isso.
function descreverFormato(formato, variasTabelas) {
  if (formato === "csv" && variasTabelas) return { rotulo: ".csv (.zip)" };
  if (formato === "iramuteqProcessado") return { rotulo: i18n.t("common:downloadMenu.iramuteqProcessed") };
  return { rotulo: FORMATOS[formato] || `.${formato}` };
}

// Quantos documentos (ou textos) vão no arquivo: todos, ou o campo
// limitado ao total.
function quantosVao(documentos, todos, quantidade) {
  const total = documentos.total ?? 0;
  if (!documentos.comQuantidade || todos) return total;
  return Math.min(total, quantidade);
}

// Campo de quantidade dos característicos, com "Todos" ao lado.
function CampoDeQuantidade({ total, todos, onTodos, quantidade, onQuantidade }) {
  const { t } = useTranslation("common");
  return (
    <div className="download-menu__quantidade">
      <label>
        <span>{t("downloadMenu.amount")}</span>
        <input
          type="number"
          min={1}
          max={Math.max(1, total)}
          step={1}
          value={quantidade}
          disabled={todos}
          onChange={(e) => onQuantidade(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
        />
      </label>
      <label>
        <input type="checkbox" checked={todos} onChange={(e) => onTodos(e.target.checked)} />
        <span>{t("downloadMenu.all", { total: total.toLocaleString(localeUi()) })}</span>
      </label>
    </div>
  );
}

// Aviso "N documentos · ~X MB" a partir de ``AVISO_DE_TAMANHO``, com o MB
// pelo tamanho médio dos textos.
function AvisoDeTamanho({ n, bytesPorItem, unidade }) {
  const { t } = useTranslation("common");
  if (n < AVISO_DE_TAMANHO) return null;
  const mb = bytesPorItem ? (n * bytesPorItem) / 1e6 : null;
  const chave = unidade === "texts" ? "downloadMenu.sizeTexts" : "downloadMenu.sizeDocs";
  const texto = t(chave, { count: n, n: n.toLocaleString(localeUi()) });
  const tamanho = mb != null ? ` · ~${mb.toLocaleString(localeUi(), { maximumFractionDigits: mb < 10 ? 1 : 0 })} MB` : "";
  return <div className="download-menu__aviso">{texto + tamanho}</div>;
}

// ``variasTabelas`` vale para os dois modos ou, como ``{ tela, completo }``,
// para cada um (a lista de tópicos completa tem três abas; a da tela, uma).
function variasNoModo(variasTabelas, modo) {
  if (variasTabelas && typeof variasTabelas === "object") return Boolean(variasTabelas[modo]);
  return Boolean(variasTabelas);
}

/**
 * Ícone de download com o menu de formatos.
 *
 * ``imagem.resumo(ancora)``, opcional, devolve o tamanho do PNG (pixels e
 * tamanho impresso), mostrado sob o título do grupo.
 *
 * - ``oQue``: nome da vista, para a dica do ícone ("Baixar · Mapa").
 * - ``imagem``: ``{ formatos, baixar(formato, ancora) }`` ou nada; ``ancora``
 *   é o elemento do ícone, para achar o gráfico do bloco
 *   (``imagem_plotly.js``). ``controles(anchorRef)``, opcional, desenha
 *   ajustes da imagem acima dos formatos (escala do PNG das redes).
 * - ``dados``: ``{ formatos, baixar(formato, modo, ancora), completo, linhas,
 *   variasTabelas }``. ``completo`` liga o par tela/completo; ``linhas``
 *   (``{ tela, completo }``) decide se o ``.xlsx`` cabe no Excel.
 * - ``extras``: itens soltos no topo (``{ chave, rotulo, titulo, dica,
 *   baixar }``; ``titulo`` vai no balão),
 *   como o "Tudo (.zip)" das vistas com vários gráficos.
 * - ``documentos``: conjunto de documentos como ``{ formatos,
 *   baixar(formato, quantidade), total, bytesPorItem, unidade,
 *   comQuantidade }``. ``comQuantidade`` mostra o campo com "Todos"
 *   (``quantidade`` nula = todos); ``unidade`` é ``documents`` ou ``texts``
 *   (aba Corpus), para o aviso de tamanho.
 *
 * ``baixar`` pode devolver uma promise. O menu fecha no clique; se ela
 * passar de ``DEMORA_DO_DOWNLOAD``, o ícone gira (↻) até o arquivo sair.
 * Reaberto nesse meio-tempo, o menu mostra o item "Gerando…" e não aceita
 * outro clique. Erro vira aviso.
 * ``aguardando``: o ícone fica com a aparência de sempre, mas não abre o
 * menu (a vista ainda carrega). Diferente de ``disabled``, que o apaga.
 */
function MenuDeDownload({ oQue, imagem, dados: dadosPedidos, extras, documentos: documentosPedidos, size = 14, disabled = false, aguardando = false }) {
  const { t } = useTranslation("common");
  const dados = dadosPedidos && { ...dadosPedidos, formatos: formatosPossiveis(dadosPedidos.formatos) };
  const documentos = documentosPedidos && { ...documentosPedidos, formatos: formatosPossiveis(documentosPedidos.formatos) };
  const dialogs = useDialogsOpcional();
  const anchorRef = useRef(null);
  const [aberto, setAberto] = useState(false);
  const [modo, setModo] = useState("tela");
  const [gerando, setGerando] = useState(null);
  const [todos, setTodos] = useState((documentos?.total ?? 0) <= QUANTIDADE_PADRAO);
  const [quantidade, setQuantidade] = useState(QUANTIDADE_PADRAO);

  const demorado = useDownloadDemorado(Boolean(gerando));
  const titulo = demorado
    ? t("downloadMenu.generating")
    : oQue ? t("downloadMenu.triggerOf", { what: oQue }) : t("downloadMenu.trigger");
  const modoEfetivo = dados?.completo ? modo : "tela";
  const linhas = dados?.linhas?.[modoEfetivo];

  const executar = async (chave, acao) => {
    if (gerando) return;
    setGerando(chave);
    setAberto(false);
    try {
      await acao();
    } catch (erro) {
      dialogs?.toast({ kind: "error", title: t("downloadMenu.failed"), message: mensagemDeErro(erro) });
    } finally {
      setGerando(null);
    }
  };

  const itemDeDados = (formato) => {
    const { rotulo } = descreverFormato(formato, variasNoModo(dados.variasTabelas, modoEfetivo));
    const foraDoExcel = formato === "xlsx" && !cabeNoExcel(linhas);
    const chave = `dados:${formato}`;
    return (
      <ItemDeFormato
        key={formato}
        rotulo={rotulo}
        titulo={foraDoExcel ? t("downloadMenu.excelLimit", { limit: LIMITE_LINHAS_XLSX.toLocaleString(localeUi()) }) : undefined}
        desabilitado={foraDoExcel || Boolean(gerando)}
        gerando={gerando === chave}
        onClick={() => executar(chave, () => dados.baixar(formato, modoEfetivo, anchorRef.current))}
      />
    );
  };

  const nDocumentos = documentos ? quantosVao(documentos, todos, quantidade) : 0;
  const itemDeDocumentos = (formato) => {
    const { rotulo } = descreverFormato(formato, false);
    const chave = `documentos:${formato}`;
    const pedida = !documentos.comQuantidade || todos ? null : nDocumentos;
    return (
      <ItemDeFormato
        key={formato}
        rotulo={rotulo}
        desabilitado={Boolean(gerando) || nDocumentos === 0}
        gerando={gerando === chave}
        onClick={() => executar(chave, () => documentos.baixar(formato, pedida))}
      />
    );
  };

  const itemDeImagem = (formato) => {
    const { rotulo } = descreverFormato(formato, false);
    const chave = `imagem:${formato}`;
    return (
      <ItemDeFormato
        key={formato}
        rotulo={rotulo}
        desabilitado={Boolean(gerando)}
        gerando={gerando === chave}
        onClick={() => executar(chave, () => imagem.baixar(formato, anchorRef.current))}
      />
    );
  };

  return (
    <span ref={anchorRef} className="download-trigger-wrap">
      <button
        type="button"
        className={"config-trigger download-trigger" + (aberto ? " open" : "")}
        title={titulo}
        aria-label={titulo}
        aria-expanded={aberto}
        aria-busy={demorado || undefined}
        disabled={disabled}
        onClick={() => {
          if (aguardando) return;
          if (!aberto && documentos) setTodos((documentos.total ?? 0) <= QUANTIDADE_PADRAO);
          setAberto(!aberto);
        }}
      >
        <IconeDeDownload size={size} demorado={demorado} />
      </button>
      <Popover open={aberto} onClose={() => setAberto(false)} anchorRef={anchorRef} minWidth={160}>
        <div className="download-menu">
          {extras?.length > 0 && (
            <div className="download-menu__group">
              {extras.map((extra) => (
                <ItemDeFormato
                  key={extra.chave}
                  rotulo={extra.rotulo}
                  dica={extra.dica}
                  titulo={extra.titulo}
                  desabilitado={Boolean(gerando)}
                  gerando={gerando === `extra:${extra.chave}`}
                  onClick={() => executar(`extra:${extra.chave}`, extra.baixar)}
                />
              ))}
            </div>
          )}
          {imagem?.formatos?.length > 0 && (
            <div className="download-menu__group">
              <div className="popover-caption">{t("downloadMenu.image")}</div>
              {imagem.controles?.(anchorRef)}
              {imagem.resumo && <div className="download-menu__aviso">{imagem.resumo(anchorRef.current)}</div>}
              <div className="download-menu__formats">{imagem.formatos.map(itemDeImagem)}</div>
            </div>
          )}
          {documentos?.formatos?.length > 0 && (
            <div className="download-menu__group">
              <div className="popover-caption">{t("downloadMenu.documents")}</div>
              {documentos.comQuantidade && (
                <CampoDeQuantidade
                  total={documentos.total ?? 0}
                  todos={todos}
                  onTodos={setTodos}
                  quantidade={quantidade}
                  onQuantidade={setQuantidade}
                />
              )}
              <AvisoDeTamanho n={nDocumentos} bytesPorItem={documentos.bytesPorItem} unidade={documentos.unidade} />
              <div className="download-menu__formats">{documentos.formatos.map(itemDeDocumentos)}</div>
            </div>
          )}
          {dados?.formatos?.length > 0 && (
            <div className="download-menu__group">
              <div className="popover-caption">{t("downloadMenu.data")}</div>
              {dados.completo && <SeletorDeModo modo={modo} onModo={setModo} />}
              <div className="download-menu__formats">{dados.formatos.map(itemDeDados)}</div>
            </div>
          )}
        </div>
      </Popover>
    </span>
  );
}

/**
 * Ícone de envio de arquivo, para todo import. ``aceita`` vai para o
 * ``accept`` do seletor; ``onArquivo`` recebe o ``File`` escolhido.
 * ``abrir``, no lugar dos dois, é para quem já tem o próprio seletor (a
 * importação de tópicos externos, que abre um modal com o arquivo).
 */
function BotaoDeEnvio({ aceita, onArquivo, abrir, titulo, size = 14, disabled = false }) {
  const { t } = useTranslation("common");
  const inputRef = useRef(null);
  const rotulo = titulo || t("downloadMenu.upload");
  return (
    <>
      <button
        type="button"
        className="config-trigger download-trigger"
        title={rotulo}
        aria-label={rotulo}
        disabled={disabled}
        onClick={() => (abrir ? abrir() : inputRef.current?.click())}
      >
        <IconUpload size={size} />
      </button>
      {!abrir && <input
        ref={inputRef}
        type="file"
        accept={aceita}
        style={{ display: "none" }}
        onChange={(e) => {
          const arquivo = e.target.files?.[0];
          e.target.value = "";
          if (arquivo) onArquivo(arquivo);
        }}
      />}
    </>
  );
}

export {
  BotaoDeEnvio,
  FORMATOS_DE_DADOS,
  FORMATOS_DE_DOCUMENTOS,
  FORMATOS_DE_TABELA,
  IconeDeDownload,
  MenuDeDownload,
  useDownloadDemorado,
};
