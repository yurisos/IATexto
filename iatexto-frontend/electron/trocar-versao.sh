#!/bin/sh
# trocar-versao.sh — troca da versão do IATexto no mac e no Linux, com o
# app fechado. Mesmos passos do trocar-versao.ps1 (ver lá):
#   espera o app sair; move ``userdata/`` (só no Linux: no mac os dados já
#   ficam fora do app); renomeia a atual para a "versão anterior" e a nova
#   para o caminho da atual; abre a nova e espera a marca; sem marca,
#   desfaz tudo e reabre a anterior com IATEXTO_ATUALIZACAO_FALHOU.
#
# Argumentos: ATUAL NOVA ANTERIOR EXE APP_PID MARCA LOG VERSAO MOVER_DADOS(0/1)

ATUAL=$1
NOVA=$2
ANTERIOR=$3
EXE=$4
APP_PID=$5
MARCA=$6
LOG=$7
VERSAO=$8
MOVER_DADOS=$9
FEITOS=""

# Linha com hora no log da troca.
registrar() {
  echo "$(date '+%Y-%m-%d %H:%M:%S') $1" >>"$LOG"
}

# Move ou renomeia, tentando de novo por até um minuto.
mover() {
  i=0
  while [ $i -lt 60 ]; do
    if mv "$1" "$2" 2>>"$LOG"; then
      registrar "movido: $1 -> $2"
      return 0
    fi
    i=$((i + 1))
    sleep 1
  done
  registrar "falhou ao mover $1 -> $2"
  return 1
}

# Desfaz os passos feitos, na ordem inversa, e reabre a versão anterior.
desfazer() {
  registrar "desfazendo:$FEITOS"
  case "$FEITOS" in *nova*) mover "$ATUAL" "$NOVA" ;; esac
  case "$FEITOS" in *anterior*) mover "$ANTERIOR" "$ATUAL" ;; esac
  case "$FEITOS" in *dados*) mover "$NOVA/userdata" "$ATUAL/userdata" ;; esac
  IATEXTO_ATUALIZACAO_FALHOU="$VERSAO" nohup "$ATUAL/$EXE" >/dev/null 2>&1 &
  registrar "versão anterior reaberta"
  exit 1
}

registrar "troca para $VERSAO em $ATUAL"
i=0
while kill -0 "$APP_PID" 2>/dev/null; do
  i=$((i + 1))
  if [ $i -gt 120 ]; then
    registrar "o app não fechou em 2 minutos; nada foi trocado"
    exit 1
  fi
  sleep 1
done

# mv numa pasta que já existe põe uma DENTRO da outra: nunca juntar duas
# userdata (o app põe a do destino de lado antes).
if [ "$MOVER_DADOS" = "1" ] && [ -d "$ATUAL/userdata" ] && [ -e "$NOVA/userdata" ]; then
  registrar "a pasta de destino já tem userdata; nada foi trocado"
  desfazer
fi
if [ "$MOVER_DADOS" = "1" ] && [ -d "$ATUAL/userdata" ]; then
  mover "$ATUAL/userdata" "$NOVA/userdata" || desfazer
  FEITOS="$FEITOS dados"
fi
if [ -e "$ANTERIOR" ] && ! rm -rf "$ANTERIOR" 2>>"$LOG"; then
  ANTERIOR="$ANTERIOR $(date '+%Y%m%d-%H%M%S')"
fi
mover "$ATUAL" "$ANTERIOR" || desfazer
FEITOS="$FEITOS anterior"
mover "$NOVA" "$ATUAL" || desfazer
FEITOS="$FEITOS nova"

IATEXTO_MARCA_ATUALIZACAO="$MARCA" nohup "$ATUAL/$EXE" >/dev/null 2>&1 &
NOVO=$!
registrar "versão nova aberta (pid $NOVO); esperando a marca"
while [ ! -f "$MARCA" ]; do
  if ! kill -0 "$NOVO" 2>/dev/null; then
    registrar "a versão nova fechou sem responder"
    desfazer
  fi
  sleep 1
done
registrar "versão nova respondeu; troca concluída"
exit 0
