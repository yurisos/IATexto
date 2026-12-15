// legenda_exibir.js — a legenda "Exibir" do mapa semântico dos resultados e
// da AC, a mesma nos dois: um item por classe (documentos, termos,
// variáveis, tópicos) e, recuados sob "Tópicos", os tópicos. Desligar uma
// classe a esconde inteira; desligar "Tópicos" também recolhe a lista; e
// desligar um tópico esconde só ele. Duplo clique isola o item entre os do
// mesmo nível; no que já está isolado, religa todos.
//
// Os itens são traces sem pontos, no fim da figura, e os traces de verdade
// ficam fora da legenda. O clique do Plotly é anulado e a visibilidade é
// aplicada aqui: o que cada item esconde (pontos, caixinhas, alvos do balão)
// quem sabe é o builder, em ``visibilidade``. Nada é gravado: a figura
// nasce com tudo ligado.

import { ehRotuloDePalavra } from "./rotulos.js";

// Espaço largo: o comum é colapsado pelo SVG.
const RECUO = " ";
const TAMANHO_DA_CLASSE = 10;
// O clique espera o duplo clique: redesenhar no primeiro atrasaria o segundo,
// e o Plotly leria dois cliques simples.
const ESPERA_DO_DUPLO_CLIQUE_MS = 300;
const TAMANHO_DO_TOPICO = 8;

// Item da legenda: um trace sem pontos, com o marcador que representa a
// classe ou o tópico.
function itemDaLegenda(em3d, nome, marker) {
  return {
    type: em3d ? "scatter3d" : "scattergl",
    x: [null],
    y: [null],
    ...(em3d ? { z: [null] } : {}),
    mode: "markers",
    name: nome,
    showlegend: true,
    hoverinfo: "skip",
    marker,
  };
}

// Acrescenta a legenda à figura. ``classes``: [{ chave, nome, marker }], na
// ordem; ``topicos``: [{ nome, cor }], que saem recuados sob a classe
// ``pai`` (a última). ``visibilidade(estado)`` recebe { classes: { chave:
// bool }, topicos: [bool] } e devolve { visiveis: Map(trace → bool),
// restyles: [[mudança, trace]], caixas: [bool] }.
export function comLegenda(fig, { em3d, classes, topicos, pai, visibilidade }) {
  const primeiro = fig.data.length;
  const itens = [
    ...classes.map((c) => ({ classe: c.chave, trace: itemDaLegenda(em3d, c.nome, { size: TAMANHO_DA_CLASSE, ...c.marker }) })),
    ...topicos.map((tp, k) => ({ topico: k, trace: itemDaLegenda(em3d, `${RECUO}${tp.nome}`, { size: TAMANHO_DO_TOPICO, color: tp.cor }) })),
  ];
  return {
    ...fig,
    data: [...fig.data, ...itens.map((i) => i.trace)],
    alvos: [...fig.alvos, ...itens.map(() => [null])],
    legenda: { primeiro, pai, itens: itens.map(({ classe, topico }) => ({ classe, topico })), visibilidade },
  };
}

// Tudo ligado.
export function estadoInicial(legenda) {
  return {
    classes: Object.fromEntries(legenda.itens.filter((i) => i.classe).map((i) => [i.classe, true])),
    topicos: legenda.itens.filter((i) => i.topico != null).map(() => true),
  };
}

// O estado depois do clique num item.
export function alternarItem(estado, item) {
  if (item.classe) return { ...estado, classes: { ...estado.classes, [item.classe]: !estado.classes[item.classe] } };
  return { ...estado, topicos: estado.topicos.map((v, k) => (k === item.topico ? !v : v)) };
}

// O estado depois do duplo clique: só o item, entre os do nível dele; se ele
// já estava sozinho, todos.
export function isolarItem(estado, item) {
  const isolar = (pares, alvo) => {
    const sozinho = pares.every(([k, v]) => v === (k === alvo));
    return pares.map(([k]) => [k, sozinho || k === alvo]);
  };
  if (item.classe) return { ...estado, classes: Object.fromEntries(isolar(Object.entries(estado.classes), item.classe)) };
  return { ...estado, topicos: isolar(estado.topicos.map((v, k) => [k, v]), item.topico).map(([, v]) => v) };
}

// Visibilidade dos traces e dos itens da legenda, na forma do ``restyle``:
// o item desligado fica esmaecido, e os tópicos somem com a classe deles.
export function restyleDoEstado(legenda, estado, visiveis) {
  const traces = [...visiveis.keys()];
  const visible = [...visiveis.values()];
  const showlegend = traces.map(() => false);
  legenda.itens.forEach((item, i) => {
    traces.push(legenda.primeiro + i);
    const ligado = item.classe ? estado.classes[item.classe] : estado.topicos[item.topico];
    visible.push(ligado ? true : "legendonly");
    showlegend.push(item.classe ? true : estado.classes[legenda.pai] !== false);
  });
  return { mudanca: { visible, showlegend }, traces };
}

// Junta os ``restyles`` (um trace cada) à mudança de todos: um trace sem valor
// num atributo leva ``undefined``, que o Plotly deixa como está.
function juntarRestyles({ mudanca, traces }, restyles) {
  const tudo = { ...mudanca };
  for (const [m, trace] of restyles) {
    for (const [atributo, [valor]] of Object.entries(m)) {
      tudo[atributo] ??= traces.map(() => undefined);
      tudo[atributo][traces.indexOf(trace)] = valor;
    }
  }
  return tudo;
}

// O enquadramento da tela em valores fixos: a margem direita (a largura da
// legenda), o intervalo dos eixos ainda automáticos e, no 3D, a proporção da
// cena, que o Plotly tira dos pontos visíveis, e a câmera, porque o zoom da
// roda não fica no layout. Sem isso, esconder um
// item encolhe a legenda ou tira os pontos da borda, e o plano inteiro muda
// de escala.
export function molduraFixa(gd) {
  const fl = gd._fullLayout;
  if (!fl?._size) return {};
  const [dono, prefixo, eixos] = fl.scene ? [fl.scene, "scene.", ["xaxis", "yaxis", "zaxis"]] : [fl, "", ["xaxis", "yaxis"]];
  const camera = fl.scene?._scene?.getCamera?.();
  const automaticos = eixos.filter((e) => dono[e]?.autorange && dono[e].range);
  return {
    "margin.r": Math.ceil(fl._size.r),
    ...Object.fromEntries(automaticos.map((e) => [`${prefixo}${e}.range`, [...dono[e].range]])),
    ...(fl.scene?.aspectratio ? { "scene.aspectmode": "manual", "scene.aspectratio": { ...fl.scene.aspectratio } } : {}),
    ...(camera ? { "scene.camera": camera } : {}),
  };
}

// Liga a legenda ao gráfico ``gd`` e devolve a função que desliga. Cada
// clique é uma chamada só ao Plotly, e portanto um redesenho. As
// caixinhas dos tópicos são anotações do layout (da cena, no 3D); os rótulos
// de termos e variáveis seguem o trace deles (``rotulos_na_tela.js``).
export function ligarLegenda(Plotly, gd, fig) {
  const { legenda } = fig;
  if (!legenda) return () => {};
  const chave = gd.layout?.scene ? "scene.annotations" : "annotations";
  const anotacoes = () => (gd.layout?.scene ? gd.layout.scene.annotations : gd.layout?.annotations) || [];
  const caixas = anotacoes().filter((a) => !ehRotuloDePalavra(a)).map((a) => ({ ...a }));
  let estado = estadoInicial(legenda);
  let caixasNaTela = caixas.map(() => true).join();
  const aplicar = async () => {
    const { visiveis, restyles = [], caixas: quais = [] } = legenda.visibilidade(estado);
    const mudanca = restyleDoEstado(legenda, estado, visiveis);
    const layout = molduraFixa(gd);
    const novas = caixas.map((_, k) => quais[k] !== false);
    if (novas.join() !== caixasNaTela) {
      caixasNaTela = novas.join();
      layout[chave] = caixas.filter((_, k) => novas[k]);
    }
    await Plotly.update(gd, juntarRestyles(mudanca, restyles), layout, mudanca.traces);
  };
  // Um clique de cada vez: o seguinte espera o anterior acabar de redesenhar.
  let fila = Promise.resolve();
  const mudar = (como, item) => {
    estado = como(estado, item);
    fila = fila.then(aplicar).catch(() => {});
  };
  // O clique simples à espera: { item, timer }.
  let pendente = null;
  const concluir = () => {
    if (!pendente) return;
    clearTimeout(pendente.timer);
    const { item } = pendente;
    pendente = null;
    mudar(alternarItem, item);
  };
  const itemDe = (ev) => legenda.itens[ev.curveNumber - legenda.primeiro];
  const aoClique = (ev) => {
    const item = itemDe(ev);
    if (pendente?.item !== item) concluir();
    clearTimeout(pendente?.timer);
    pendente = item ? { item, timer: setTimeout(concluir, ESPERA_DO_DUPLO_CLIQUE_MS) } : null;
    return false;
  };
  const aoDuplo = (ev) => {
    const item = itemDe(ev);
    clearTimeout(pendente?.timer);
    pendente = null;
    if (item) mudar(isolarItem, item);
    return false;
  };
  gd.on("plotly_legendclick", aoClique);
  gd.on("plotly_legenddoubleclick", aoDuplo);
  return () => {
    clearTimeout(pendente?.timer);
    gd.removeListener?.("plotly_legendclick", aoClique);
    gd.removeListener?.("plotly_legenddoubleclick", aoDuplo);
  };
}
