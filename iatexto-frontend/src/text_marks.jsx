// text_marks.jsx — marcação inline dos textos representativos.
//
// Uma convenção só, usada na aba de textos representativos e nos modais
// que as redes abrem: χ² em negrito, similaridade em itálico, TF-IDF
// sublinhado. Estavam duplicadas em dois arquivos e já haviam divergido —
// a aba coloria por convergência de marcas e o modal não.
//
// São duas decisões independentes, e por isso dois controles:
//
//   MARCAR    quais sinais aparecem, cada um com o seu traço tipográfico.
//   DESTACAR  se a convergência ganha cor de fundo — uma marca é um tom
//             leve, três são um tom forte. É o que mostra de relance onde
//             os três critérios concordam.
//
// Nos modais de termo e de ligação a cor também vale: o termo procurado
// troca o fundo por um contorno quando ela está ligada (``estiloDeSpan``),
// para o fundo colorido continuar dizendo uma coisa só.
//
// A preferência é uma só, guardada por projeto: quem ajusta a leitura na
// aba quer a mesma leitura no modal que abriu em seguida.

import React from "react";
import { useTranslation } from "react-i18next";

// Rótulos via i18n no ponto de render — nenhuma string traduzida em
// constante de módulo, para re-render na troca de idioma. A ordem segue
// a das colunas do Perfil do tópico: N-TF-IDF, N-Simi, χ².
const MARCAS = [
  ["tfidf", "textMarks.tfidf"],
  ["simi", "textMarks.simi"],
  ["chi2", "textMarks.chi2"],
];

const MARCACAO_PADRAO = { chi2: true, simi: true, tfidf: true, destacar: true };

// Opacidade do fundo por número de marcas ativas no trecho.
const ALFA_POR_CONVERGENCIA = { 1: 0.3, 2: 0.45, 3: 0.6 };
const ALFA_DO_ALVO = 0.35;
// Ocorrência do par sem o outro termo por perto, no modal de coocorrência
// com janela (``target_far``): o mesmo fundo, bem mais leve.
const ALFA_DO_ALVO_LONGE = 0.12;
// Busca, e também o termo de um chip de especificidade ativo: os dois são
// "termo procurado".
const FUNDO_DA_BUSCA = "rgba(255,210,0,0.55)";

// Emoji (pictograma ou bandeira) no início do trecho, e o tamanho com que
// ele sai no meio do texto.
const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator})/u;
const EMOJIS = /((?:\p{Extended_Pictographic}|\p{Regional_Indicator})(?:[\u{1F3FB}-\u{1F3FF}\uFE0F\u{E0020}-\u{E007F}]|\u200D(?:\p{Extended_Pictographic}))*)/u;
const TAMANHO_DO_EMOJI = "1.15em";

function ehEmoji(texto) {
  return Boolean(texto) && EMOJI.test(texto) && !/^[©®™]/.test(texto);
}

// O trecho com cada emoji num ``span`` um pouco maior. Texto sem
// emoji volta como veio, sem elemento nenhum.
function ComEmojis({ texto }) {
  if (!texto || !EMOJIS.test(texto)) return texto ?? "";
  const partes = texto.split(new RegExp(EMOJIS.source, "gu"));
  return partes.map((parte, i) =>
    i % 2 === 1 && !/^[©®™]/.test(parte)
      ? <span key={i} className="emoji-no-texto">{parte}</span>
      : parte,
  );
}

function comAlfa(cor, alfa) {
  const h = String(cor || "#5a7a8c").replace("#", "");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alfa})`;
}

function ler(chave) {
  try {
    const guardado = JSON.parse(localStorage.getItem(chave));
    return guardado && typeof guardado === "object"
      ? { ...MARCACAO_PADRAO, ...guardado }
      : { ...MARCACAO_PADRAO };
  } catch {
    return { ...MARCACAO_PADRAO };
  }
}

// Preferência de leitura, por projeto.
function useMarcacao(projectId) {
  const chave = `iatexto.marcacao.${projectId}`;
  const [estado, setEstado] = React.useState(() => ({ chave, marcacao: ler(chave) }));
  if (estado.chave !== chave) setEstado({ chave, marcacao: ler(chave) });

  React.useEffect(() => {
    if (!projectId) return;
    try {
      localStorage.setItem(estado.chave, JSON.stringify(estado.marcacao));
    } catch {}
  }, [projectId, estado]);

  const alternar = React.useCallback((campo) => {
    setEstado((atual) => ({
      ...atual,
      marcacao: { ...atual.marcacao, [campo]: !atual.marcacao[campo] },
    }));
  }, []);

  return [estado.marcacao, alternar];
}

// Estilo de um trecho. Devolve ``null`` quando não há nada a marcar, para
// o chamador render um span cru.
//
// Silenciar uma marca também esmaece a convergência: se o usuário desligou
// o TF-IDF, um trecho que só o tinha deixa de contar para a cor.
//
// ``target`` é o termo procurado nos modais de termo e de ligação.
// ``target_far`` é a ocorrência de um dos dois termos do modal de
// coocorrência que não tem o outro a até ``janela`` termos. Com a cor por
// convergência ligada, o fundo já é dela: o alvo ganha contorno na cor do
// tópico (cheio; tracejado para ``target_far``), e um fundo só não diz
// duas coisas. Com ela desligada, o alvo volta a ser fundo (leve para
// ``target_far``).
//
// O emoji (``texto`` é um emoji) recebe só o fundo: negrito, itálico e
// sublinhado não aparecem num glifo colorido.
// Fica um pouco maior que o texto ao redor.
function estiloDeSpan(marcas, marcacao, cor, { comCor = true, texto = "" } = {}) {
  const lista = Array.isArray(marcas) ? marcas : [];
  const alvo = lista.includes("target");
  const alvoLonge = lista.includes("target_far");
  const busca = lista.includes("search");
  const ativas = lista.filter((m) => marcacao[m]);
  if (!ativas.length && !alvo && !alvoLonge && !busca) return null;

  const convergencia = comCor && marcacao.destacar;
  let fundo = "transparent";
  let contorno;
  if (convergencia && ativas.length) {
    fundo = comAlfa(cor, ALFA_POR_CONVERGENCIA[ativas.length] || 0);
  }
  if (convergencia && (alvo || alvoLonge)) {
    contorno = `1.5px ${alvo ? "solid" : "dashed"} ${cor}`;
  } else if (alvo) {
    fundo = comAlfa(cor, ALFA_DO_ALVO);
  } else if (alvoLonge) {
    fundo = comAlfa(cor, ALFA_DO_ALVO_LONGE);
  }
  if (busca) fundo = FUNDO_DA_BUSCA;

  const pintado = fundo !== "transparent" || Boolean(contorno);
  const traco = !ehEmoji(texto);
  return {
    fontWeight: traco && ativas.includes("chi2") ? 700 : "inherit",
    fontStyle: traco && ativas.includes("simi") ? "italic" : "normal",
    textDecoration: traco && ativas.includes("tfidf") ? "underline" : "none",
    ...(traco ? {} : { fontSize: TAMANHO_DO_EMOJI }),
    background: fundo,
    outline: contorno,
    outlineOffset: contorno ? -1 : undefined,
    padding: pintado ? "1px 2px" : undefined,
    borderRadius: pintado ? 2 : undefined,
  };
}

// Os controles, na mesma linha. Ficam no cabeçalho — fora do que rola —
// porque são o que se ajusta ENQUANTO se lê: descer três textos e ter de
// voltar ao topo para desligar o itálico é o que os tornava inúteis.
// Nas consultas sem recorte de tópico (aba Corpus geral) o backend manda
// ``dict_palavra_token`` vazio: nenhum span recebe chi2/simi/tfidf, e os
// três botões de "destacar" não mudam nada na tela. ``oculto`` some com o
// controle inteiro nesse caso — controle que não faz nada é ruído.
function ControlesDeMarcacao({ marcacao, onAlternar, comCor = true, oculto = false }) {
  const { t } = useTranslation("results");
  if (oculto) return null;
  return (
    <div className="marcacao">
      <span className="marcacao__rotulo">{t("textMarks.highlightLabel")}</span>
      {comCor && (
        <input
          type="checkbox"
          className="marcacao__cor"
          checked={Boolean(marcacao.destacar)}
          onChange={() => onAlternar("destacar")}
          title={t("textMarks.highlightTitle")}
          aria-label={t("textMarks.highlightAria")}
        />
      )}
      {MARCAS.map(([chave, chaveDoNome]) => (
        <button
          key={chave}
          type="button"
          className={"chip" + (marcacao[chave] ? " selected" : "")}
          onClick={() => onAlternar(chave)}
          aria-pressed={Boolean(marcacao[chave])}
        >
          {marcacao[chave] ? "✓ " : ""}{t(chaveDoNome)}
        </button>
      ))}
    </div>
  );
}

export { ComEmojis, ControlesDeMarcacao, MARCACAO_PADRAO, ehEmoji, estiloDeSpan, useMarcacao };
