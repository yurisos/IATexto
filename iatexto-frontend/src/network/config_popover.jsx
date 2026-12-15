// config_popover.jsx — menu de configuração das três redes.
//
// Antes cada rede tinha o seu: a de tópicos abria um popover ancorado no ⚙
// e as de palavras substituíam o grafo por um formulário de largura total,
// tirando a rede de vista justamente enquanto se ajustavam os parâmetros.
// Hoje as três usam o ``ConfigPopover`` dos primitivos; aqui ficam só o
// que é próprio das redes — a largura e os rótulos das ações.

import React from "react";
import { useTranslation } from "react-i18next";

import { ConfigPopover, ConfigPrompt, SliderField } from "../orchestration/primitives.jsx";
import { RESOLUCAO } from "./limites.js";

// Os menus das redes têm colunas e até catorze campos; é a maior largura
// entre os menus do app, e igual nas três. Medida EXATA, não piso: as
// colunas se ajustam a ela, e não o contrário — foi assim que o menu de
// tópicos chegou a ocupar quase a tela inteira, já que cada subgrade de
// mín./máx. empurrava a largura natural do balão para cima.
const NETWORK_CONFIG_WIDTH = 640;

// Medida dos menus de TRÊS colunas (conteúdo, construção, aparência).
// Com os 640 acima, cada coluna ficava estreita a ponto de quebrar
// "Ligações complementares" em duas linhas.
const NETWORK_CONFIG_WIDTH_3COL = 780;

// ``title`` troca o título padrão (a rede nova pelo "+" tem o seu).
function NetworkConfigPopover({ open, onClose, anchorRef, onSubmit, children, width = NETWORK_CONFIG_WIDTH, title }) {
  const { t } = useTranslation("netui");
  return (
    <ConfigPopover
      open={open}
      onClose={onClose}
      anchorRef={anchorRef}
      title={title ?? t("config.networkConfig")}
      submitLabel={t("config.generateNetwork")}
      width={width}
      fixarLargura
      onSubmit={onSubmit}
    >
      {children}
    </ConfigPopover>
  );
}

function NetworkConfigPrompt({ children, onOpen }) {
  const { t } = useTranslation("netui");
  return (
    <ConfigPrompt onOpen={onOpen} label={t("config.configureAndGenerate")}>
      {children}
    </ConfigPrompt>
  );
}

// Método e resolução das comunidades, iguais nas três redes (ver
// ``networks/comunidades.py``). Aparece com "Identificar comunidades"
// ligado; quem chama decide quando.
function BlocoDeComunidades({ metodo, resolucao, onMetodo, onResolucao, inputSt, labelSt }) {
  const { t } = useTranslation("network");
  return (
    <div style={{ marginBottom: 8 }}>
      <span style={labelSt}>{t("form.communityMethod")}</span>
      <select style={{ ...inputSt, display: "block", marginBottom: 6 }} value={metodo} onChange={(e) => onMetodo(e.target.value)}>
        <option value="louvain">Louvain</option>
        <option value="leiden">Leiden</option>
        <option value="greedy_modularity">Greedy Modularity</option>
      </select>
      <SliderField
        label={t("form.resolution")}
        value={resolucao ?? RESOLUCAO.padrao}
        onChange={onResolucao}
        min={RESOLUCAO.min}
        max={RESOLUCAO.max}
        step={0.1}
        float
      />
    </div>
  );
}

// Campo que pode estar no automático (``automaticos.js``): o valor
// calculado aparece esmaecido até o usuário escolher um número.
function ComAutomatico({ automatico, children }) {
  return <div className={automatico ? "campo-automatico" : undefined}>{children}</div>;
}

export { BlocoDeComunidades, ComAutomatico, NETWORK_CONFIG_WIDTH, NETWORK_CONFIG_WIDTH_3COL, NetworkConfigPopover, NetworkConfigPrompt };
