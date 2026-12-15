// planos_em_cards.jsx · as abas "Mapa semântico" e "AC" da Etapa 08: os cards
// ("1 · 2D", "2 · 3D"), o "+" que cria um plano, o ⚙ e o gráfico em tela.
// Segue o ``TopicNetworks`` das
// redes: ``lado`` mora em ``vizConfigs``, no pai, e ``onLado`` recebe o lado
// novo ou uma função do lado atual para o novo.
//
// Só o plano ativo fica montado: cada figura ocupa contextos WebGL, e o
// navegador tem um teto deles. No pacote não há "+" nem exclusão: cada plano
// vem como foi gerado, e o ⚙ só tem a aparência.

import React, { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { imagemDoGrafico } from "./exports/imagem_plotly.js";
import { FORMATOS_DE_DADOS, MenuDeDownload } from "./exports/menu_de_download.jsx";
import { CardsDeRedes } from "./network/redes_cards.jsx";
import { ativarRede, atualizarRede, criarRede, excluirRede, redeAtiva } from "./network/redes_estado.js";
import { ConfigPrompt, ConfigTrigger, PanelSection, useCategoriasDasVariaveis } from "./orchestration/primitives.jsx";
import { PlanoConfig } from "./plano_config.jsx";
import { AC, MAPA, calculoDoPlano, dicaDoPlano } from "./planos_estado.js";
import { useDialogsOpcional } from "./ui_dialogs.jsx";
import { PlotlyAfc, PlotlySemanticMap } from "./viz.jsx";

// Pede confirmação e exclui o plano. Nada dele fica em disco: a projeção e o
// ajuste são do projeto, e o plano é só a config.
function useExcluirPlano(textos) {
  const { t } = useTranslation("network");
  const dialogs = useDialogsOpcional();
  return (plano) => {
    const titulo = t(`${textos}.deleteTitle`, { rede: plano.id });
    const mensagem = t(`${textos}.deleteMessage`);
    if (!dialogs) return Promise.resolve(window.confirm(`${titulo}\n\n${mensagem}`));
    return dialogs.confirm({
      title: titulo,
      message: mensagem,
      okLabel: t(`${textos}.delete`),
      cancelLabel: t("common:actions.cancel"),
      variant: "danger",
    });
  };
}

// A aba de um tipo. ``desenhar(ativo, config)`` devolve o gráfico;
// ``resumo(config)``, os recortes ao lado do título; ``arquivo``, a chave do
// nome da imagem em ``exports:files``; ``baixar(ativo, config, formato)``, os
// dados. ``titulos``: { secao, ajustar, vazio }.
function PlanosEmCards({ tipo, backend, availableTopics, metadataVariables = [], lado, onLado, help, titulos, resumo, arquivo, baixar, desenhar, onExcluido }) {
  const { t } = useTranslation("results");
  const { t: tn } = useTranslation("network");
  const [configOpen, setConfigOpen] = useState(false);
  const [criando, setCriando] = useState(false);
  const categorias = useCategoriasDasVariaveis(backend, configOpen);
  const confirmarExclusao = useExcluirPlano(tipo.textos);
  const doViewer = Boolean(backend.standalone);

  const ativo = redeAtiva(lado);
  const editando = Boolean(ativo) && !criando;
  const fechar = () => { setConfigOpen(false); setCriando(false); };
  const abrirNovo = () => { setCriando(true); setConfigOpen(true); };
  const aplicar = (config) => {
    if (editando) onLado((atual) => atualizarRede(atual, ativo.id, config));
    else onLado((atual) => criarRede(atual, config));
  };
  const excluir = async () => {
    fechar();
    const { id } = ativo;
    if (!(await confirmarExclusao(ativo))) return;
    onExcluido?.(id);
    onLado((atual) => excluirRede(atual, id));
  };
  // O objeto só muda com o conteúdo: cada render do pai cria um lado novo, e
  // a figura se remontaria à toa.
  const configJson = JSON.stringify(ativo?.config ?? null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const config = useMemo(() => ativo?.config ?? null, [configJson]);
  const dims = calculoDoPlano(tipo, config).n_dim;

  return (
    <PanelSection
      title={titulos.secao}
      help={help}
      hint={ativo ? resumo(config) : null}
      switcher={(
        <CardsDeRedes
          lado={lado}
          textos={tipo.textos}
          dica={(plano) => dicaDoPlano(tipo, plano, tn)}
          onAtivar={(id) => { fechar(); onLado((atual) => ativarRede(atual, id)); }}
          onNova={doViewer ? null : abrirNovo}
          onExcluir={ativo && !doViewer ? excluir : null}
        />
      )}
      action={(ativo || !doViewer) && (<>
        <ConfigTrigger
          open={configOpen}
          onToggle={() => {
            if (configOpen) fechar();
            else { setCriando(!ativo); setConfigOpen(true); }
          }}
          title={titulos.ajustar}
        >
          {(anchorRef) => (
            <PlanoConfig
              key={editando ? `p${ativo.id}.${configJson}` : "novo"}
              tipo={tipo}
              open={configOpen}
              anchorRef={anchorRef}
              config={editando ? config : null}
              onApply={aplicar}
              onClose={fechar}
              title={editando ? titulos.ajustar : tn(`${tipo.textos}.newTitle`)}
              nTopicos={availableTopics?.length ?? 0}
              metadataVariables={metadataVariables}
              categorias={categorias}
              standalone={doViewer}
            />
          )}
        </ConfigTrigger>
        {ativo && (
          <MenuDeDownload
            oQue={titulos.secao}
            imagem={imagemDoGrafico(t(`exports:files.${arquivo}`, { n: ativo.id, dims }))}
            dados={doViewer ? null : {
              formatos: FORMATOS_DE_DADOS,
              variasTabelas: true,
              baixar: (formato) => baixar(ativo, config, formato),
            }}
          />
        )}
      </>)}
    >
      {ativo ? desenhar(ativo, config) : !doViewer && (
        <ConfigPrompt onOpen={abrirNovo}>{titulos.vazio}</ConfigPrompt>
      )}
    </PanelSection>
  );
}

// Os mapas semânticos. Os dados dos já vistos ficam em ``dadosDosMapas``:
// trocar de card não repete a requisição nem sorteia outra amostra.
export function SemanticMaps({ backend, availableTopics, modelKey, ...resto }) {
  const { t } = useTranslation("results");
  const dadosDosMapas = useRef(new Map());
  return (
    <PlanosEmCards
      {...resto}
      tipo={MAPA}
      backend={backend}
      availableTopics={availableTopics}
      titulos={{ secao: t("tabs.semanticMap"), ajustar: t("sections.resultsMap.configure"), vazio: t("network:mapas.emptyPrompt") }}
      resumo={(c) => [
        c.documentos !== false && c.amostra < 1 ? t("sections.resultsMap.hint", { sample: Math.round(c.amostra * 100) }) : null,
        c.reduzir_extremos ? t("sections.resultsMap.hintExtremes") : null,
      ].filter(Boolean).join(" · ") || null}
      arquivo="resultsMapImage"
      baixar={(ativo, config, formato) => backend.api.downloadSemanticMapData(
        backend.project.id,
        calculoDoPlano(MAPA, config),
        { numero: ativo.id, reduzirExtremos: config.reduzir_extremos },
        formato,
      )}
      onExcluido={(id) => dadosDosMapas.current.delete(id)}
      desenhar={(ativo, config) => (
        <PlotlySemanticMap
          key={ativo.id}
          backend={backend}
          mapId={ativo.id}
          config={config}
          modelKey={modelKey}
          cache={dadosDosMapas.current}
          availableTopics={availableTopics}
        />
      )}
    />
  );
}

// As análises de correspondências.
export function CorrespondenceAnalyses({ backend, availableTopics, ...resto }) {
  const { t } = useTranslation("results");
  return (
    <PlanosEmCards
      {...resto}
      tipo={AC}
      backend={backend}
      availableTopics={availableTopics}
      titulos={{ secao: t("sections.afc.title"), ajustar: t("sections.afc.configure"), vazio: t("sections.afc.prompt") }}
      resumo={(c) => [
        t("sections.afc.hintPresence", { n: calculoDoPlano(AC, c).min_presenca_palavra }),
        c.reduzir_extremos ? t("sections.resultsMap.hintExtremes") : null,
      ].filter(Boolean).join(" · ")}
      arquivo="afcImage"
      baixar={(ativo, config, formato) => backend.api.downloadAfcData(backend.project.id, calculoDoPlano(AC, config), formato, ativo.id)}
      desenhar={(ativo, config) => (
        <PlotlyAfc key={ativo.id} backend={backend} acId={ativo.id} afcConfig={config} availableTopics={availableTopics} />
      )}
    />
  );
}
