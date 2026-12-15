// communities.js — nome das comunidades das redes da Etapa 08 (Resultados).
//
// "Comunidade 3" não diz nada. O rótulo automático diz do que ela é
// feita, lido dos próprios nós: na rede de tópicos, os números dos
// tópicos que ela reúne — ``1.2.6.8``; nas redes de palavras, as três
// primeiras letras de cada palavra — ``dro.fam.vic``. Três letras porque
// o rótulo cabe numa linha do painel e ainda se reconhece de relance, e
// dez palavras porque a partir daí ele deixa de ser um nome e vira uma
// lista.
//
// As palavras entram por CENTRALIDADE, não por ordem no grafo: o que
// caracteriza a comunidade são os núcleos dela, e a ordem do grafo
// mudaria o sentido do rótulo sem aviso.
//
// Renomear sobrepõe o automático e fica guardado na pasta do projeto, por
// rede, junto da disposição dos nós (``layout_store.js``): é texto que o
// usuário escreveu, e tem de viajar com o projeto.
//
// O nome se guarda pela ASSINATURA da comunidade — a versão do modelo mais
// os membros exatos —, nunca pelo número. O número sai da detecção de
// comunidades e muda quando a rede é refeita: guardado por ele, o nome que
// o usuário deu pulava para outra comunidade. Pela assinatura, ele só vale
// enquanto a comunidade tiver exatamente os mesmos membros no mesmo
// modelo; refazer ou refinar o modelo zera os nomes, e mexer nos
// parâmetros da rede preserva os das comunidades que não mudaram.
// O rótulo, renomeado ou não, é o que vai para os arquivos exportados —
// o backend não recalcula nada, senão haveria dois nomes possíveis para a
// mesma comunidade e o do arquivo não seria o da tela.

import React from "react";
import { numeroDeExibicao } from "../topicos.js";

import i18n from "../i18n/index.js";
import { guardarRotulos, lerRotulos, useLayoutsDaRede } from "./layout_store.js";

const LIMITE_DE_PARTES = 10;
const LETRAS_DA_PALAVRA = 3;
const SEM_NOMES = {};

// Junta as partes com ponto, cortando no limite. As reticências dizem
// que há mais — sem elas o rótulo mentiria por omissão.
function juntar(partes) {
  const cortado = partes.slice(0, LIMITE_DE_PARTES).join(".");
  return partes.length > LIMITE_DE_PARTES ? `${cortado}…` : cortado;
}

// O número que o analista lê. O id da comunidade é dado — chave dos nomes
// gravados, dos filtros e da cor — e segue 0-based; só a tela e os
// arquivos exportados contam a partir de 1, como os tópicos.
function numeroDaComunidade(id) {
  return Number(id) + 1;
}

// Peso do nó para a ordem do rótulo: a medida escolhida no painel, e a
// contagem quando o nó não a tem.
function pesoDoNo(no, medida) {
  const valor = no?.[medida];
  return typeof valor === "number" ? valor : Number(no?.count ?? 0);
}

// Índices dos nós de cada comunidade. Nó sem comunidade não entra: ele
// não foi classificado.
function membrosPorComunidade(nos) {
  const mapa = new Map();
  (nos || []).forEach((no, indice) => {
    if (no?.community == null) return;
    if (!mapa.has(no.community)) mapa.set(no.community, []);
    mapa.get(no.community).push(indice);
  });
  return mapa;
}

// O rótulo de UMA comunidade. Tópico e palavra são regras diferentes
// porque o número do tópico já é um nome e a palavra não.
function rotuloDaComunidade(nos, indices, medida) {
  const membros = indices.map((i) => nos[i]).filter(Boolean);
  const topicos = membros.filter((no) => no.kind === "topic" && no.topic_n != null);
  if (topicos.length) {
    return juntar(
      topicos
        .map((no) => no.topic_n)
        .sort((a, b) => a - b)
        .map((n) => String(numeroDeExibicao(n))),
    );
  }
  const palavras = membros
    .filter((no) => no.word)
    .sort((a, b) => pesoDoNo(b, medida) - pesoDoNo(a, medida))
    .map((no) => String(no.word).slice(0, LETRAS_DA_PALAVRA).toLowerCase());
  return juntar(palavras);
}

// Identidade de um nó que não depende da posição dele no grafo: tipo e id
// na rede de tópicos, a própria palavra nas redes de palavras.
function chaveDoNo(no) {
  return no?.kind ? `${no.kind}:${no.id}` : `w:${no?.word}`;
}

// Dois hashes de 32 bits do mesmo texto: 64 bits bastam para que duas
// comunidades diferentes não se confundam, e o arquivo guarda uma chave
// curta em vez da lista de membros.
function hashDuplo(texto) {
  let a = 5381;
  let b = 52711;
  for (let i = 0; i < texto.length; i += 1) {
    const c = texto.charCodeAt(i);
    a = ((a * 33) ^ c) >>> 0;
    b = ((b * 31) + c) >>> 0;
  }
  return `${a.toString(36)}${b.toString(36)}`;
}

// Prefixo da versão do modelo nas assinaturas desta rede.
function prefixoDaVersao(data) {
  return `${data?.model_version ?? ""}|`;
}

// Assinatura de cada comunidade da rede, ``Map(id → assinatura)``: a
// versão do modelo e o hash dos membros ordenados.
function assinaturasDasComunidades(data) {
  const nos = data?.nodes || [];
  const prefixo = prefixoDaVersao(data);
  const assinaturas = new Map();
  membrosPorComunidade(nos).forEach((indices, id) => {
    const membros = indices.map((i) => chaveDoNo(nos[i])).sort();
    assinaturas.set(id, prefixo + hashDuplo(membros.join("\u001f")));
  });
  return assinaturas;
}

// Só as entradas da versão do modelo dada: o resto descreve comunidades de
// um modelo que já não existe e sai na próxima gravação.
function daVersao(gravados, prefixo) {
  return Object.fromEntries(Object.entries(gravados).filter(([chave]) => chave.startsWith(prefixo)));
}

// Rótulo automático de cada comunidade da rede. O nome de reserva vem do
// ``i18n`` do módulo porque a assinatura é consumida fora desta pasta —
// não há como receber ``t`` sem tocar nos chamadores.
function rotulosAutomaticos(data, medida) {
  const nos = data?.nodes || [];
  const rotulos = {};
  membrosPorComunidade(nos).forEach((indices, id) => {
    rotulos[id] =
      rotuloDaComunidade(nos, indices, medida) ||
      i18n.t("netui:communities.fallbackName", { id: numeroDaComunidade(id) });
  });
  return rotulos;
}

// Rótulos em uso, com os renomeados sobrepondo os automáticos. Guarda só
// o que o usuário digitou: o automático se recalcula da rede, e gravá-lo
// congelaria em disco um nome que a rede seguinte desmentiria. Sem
// projeto, os nomes valem só nesta sessão.
//
// Os nomes se guardam por assinatura e saem daqui por id, que é o que as
// telas usam; ``assinatura(id)`` serve ao filtro de comunidades ocultas,
// que se guarda do mesmo jeito.
function useRotulosDeComunidade(escopo, backend, data, medida) {
  const projectId = backend?.project?.id;
  const pronta = useLayoutsDaRede(backend, escopo);
  const [, setVersao] = React.useState(0);
  const semProjetoRef = React.useRef(SEM_NOMES);
  const nomesAtuais = React.useCallback(
    () => (projectId ? lerRotulos(projectId, escopo) : semProjetoRef.current),
    [projectId, escopo],
  );
  const gravados = pronta ? nomesAtuais() : SEM_NOMES;

  const assinaturas = React.useMemo(() => assinaturasDasComunidades(data), [data]);
  const assinatura = React.useCallback((id) => assinaturas.get(id), [assinaturas]);
  const nomes = React.useMemo(() => {
    const porId = {};
    assinaturas.forEach((chave, id) => {
      if (gravados[chave] != null) porId[id] = gravados[chave];
    });
    return porId;
  }, [assinaturas, gravados]);

  const automaticos = React.useMemo(() => rotulosAutomaticos(data, medida), [data, medida]);
  const rotulos = React.useMemo(() => ({ ...automaticos, ...nomes }), [automaticos, nomes]);

  // Apagar o campo é o mesmo que restaurar: um nome vazio não é um nome,
  // e obrigar a achar outro botão para desfazer seria armadilha. Digitar
  // exatamente o rótulo automático também não é renomear — sem isto,
  // abrir e fechar a edição sem tocar em nada deixava a comunidade
  // marcada como renomeada, com um botão de desfazer que não desfaz nada.
  const renomear = React.useCallback(
    (id, nome) => {
      const chave = assinaturas.get(id);
      if (!chave) return;
      const limpo = String(nome ?? "").trim();
      const proprio = limpo && limpo !== automaticos[id];
      const atuais = nomesAtuais();
      if (proprio && atuais[chave] === limpo) return;
      if (!proprio && atuais[chave] == null) return;
      const proximos = daVersao(atuais, prefixoDaVersao(data));
      if (proprio) proximos[chave] = limpo;
      else delete proximos[chave];
      if (projectId) guardarRotulos(projectId, escopo, proximos);
      else semProjetoRef.current = proximos;
      setVersao((v) => v + 1);
    },
    [assinaturas, automaticos, nomesAtuais, data, projectId, escopo],
  );

  const restaurar = React.useCallback((id) => renomear(id, ""), [renomear]);

  return { rotulos, automaticos, renomeados: nomes, renomear, restaurar, assinatura };
}

export {
  assinaturasDasComunidades,
  numeroDaComunidade,
  prefixoDaVersao,
  rotulosAutomaticos,
  useRotulosDeComunidade,
};
