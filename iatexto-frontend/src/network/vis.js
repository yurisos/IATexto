// vis.js — ponto único de importação da biblioteca vis-network.
//
// Os três módulos de rede obtêm ``Network`` e ``DataSet`` daqui em vez de
// importar a biblioteca cada um por si; o CSS do vis fica junto, para
// carregar uma vez só e não se repetir em três lugares. A rede sai daqui
// com a espessura mínima das ligações baixada (``piso_das_ligacoes.js``),
// com a massa de cada nó pelo tamanho dele (``massa_dos_nos.js``) e com
// camadas de desenho (``definirCamadas``).

import { DataSet as VisDataSet } from "vis-data";
import { Network } from "vis-network";
import "vis-network/styles/vis-network.css";
import { ligarMassasPeloTamanho } from "./massa_dos_nos.js";
import { baixarPisoDasLigacoes } from "./piso_das_ligacoes.js";

// O vis desenha os nós na ordem de ``body.nodeIndices``, que ele refaz
// percorrendo os nós pelo id: com ids numéricos a ordem é sempre a
// crescente, e a ordem de entrada no DataSet não conta. ``definirCamadas``
// recebe a camada de cada id (maior = por cima) e reordena a lista a cada
// vez que o vis a refaz. Os rótulos de fora do nó e os nós selecionados ou
// sob o mouse continuam por cima de tudo, como no vis.
class VisNetwork extends Network {
  constructor(container, data, options) {
    super(container, data, options);
    baixarPisoDasLigacoes(this);
    ligarMassasPeloTamanho(this);
  }

  definirCamadas(camadaDoNo) {
    this._camadaDoNo = camadaDoNo;
    this._updateVisibleIndices();
    this.redraw();
  }

  _updateVisibleIndices() {
    super._updateVisibleIndices?.();
    const camada = this._camadaDoNo;
    if (camada && Array.isArray(this.body?.nodeIndices)) {
      this.body.nodeIndices.sort((a, b) => camada(a) - camada(b));
    }
  }
}

export { VisDataSet, VisNetwork };
