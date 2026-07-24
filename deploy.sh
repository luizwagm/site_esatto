#!/usr/bin/env bash
# ==========================================================================
#  deploy.sh — atualiza o site Esatto Modelagem em produção sem risco ao conteúdo
#
#  Uso:  sudo ./deploy.sh
#
#  O banco data/site.db é TODO o conteúdo editável (textos, serviços, portfólio,
#  depoimentos, senha do painel). Ele vive só no servidor — não está no git. Por
#  isso o deploy tira o banco do caminho ANTES do pull e devolve depois: nem um
#  pull mal resolvido nem um commit antigo que apaga o arquivo o alcançam.
#
#  Detalhe do Esatto: "Publicar" regenera o index.html NO LUGAR. Então antes do
#  pull descartamos o index.html/config.js publicados (para o pull vir limpo) e,
#  depois de devolver o banco, rodamos --publicar para o HTML refletir o conteúdo
#  real do cliente.
#
#  Sequência: backup → inventário → parar → proteger → limpar output → pull →
#             devolver → publicar → subir → conferir. Falhou, restaura sozinho.
# ==========================================================================
set -uo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "$(readlink -f "$0")")" && pwd)}"
SERVICO="${SERVICO:-esatto.service}"
PORTA="${PORTA:-5182}"
BACKUP_DIR="${BACKUP_DIR:-$APP_DIR/backups}"
MANTER_BACKUPS=20
COFRE="/tmp/esatto-deploy-$$"

cd "$APP_DIR" || { echo "Diretório $APP_DIR não existe"; exit 1; }

azul()    { printf "\033[1;34m%s\033[0m\n" "$1"; }
verde()   { printf "\033[1;32m%s\033[0m\n" "$1"; }
amarelo() { printf "\033[1;33m%s\033[0m\n" "$1"; }
vermelho(){ printf "\033[1;31m%s\033[0m\n" "$1"; }

inventario() {
  [ -f data/site.db ] || { echo "SEM BANCO"; return; }
  node -e '
    const { DatabaseSync } = require("node:sqlite");
    try {
      const db = new DatabaseSync("data/site.db");
      const n = (t) => db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
      console.log(`${n("services")} serviços · ${n("portfolio")} portfólio · ${n("testimonials")} depoimentos · ${n("settings")} textos`);
    } catch (e) { console.log("BANCO ILEGÍVEL: " + e.message); }
  ' 2>/dev/null
}

restaurar_e_sair() {
  vermelho "$1"
  if [ -f "$COFRE/site.db" ]; then
    mkdir -p data && cp "$COFRE/site.db" data/site.db
    amarelo "Banco devolvido do cofre temporário."
  elif [ -f "${BACKUP:-}" ]; then
    mkdir -p data && cp "$BACKUP" data/site.db
    amarelo "Banco restaurado do backup: $BACKUP"
  fi
  systemctl start "$SERVICO" 2>/dev/null
  rm -rf "$COFRE"
  exit 1
}

# ----------------------------------------------------------- 1. backup
azul "1/8  Backup do banco"
mkdir -p "$BACKUP_DIR"
BACKUP="$BACKUP_DIR/site.db.$(date +%Y-%m-%d_%H%M%S)"
if [ -f data/site.db ]; then
  if command -v sqlite3 >/dev/null 2>&1; then sqlite3 data/site.db ".backup '$BACKUP'" || cp data/site.db "$BACKUP"; else cp data/site.db "$BACKUP"; fi
  verde "     $BACKUP ($(du -h "$BACKUP" | cut -f1))"
  ls -1t "$BACKUP_DIR"/site.db.* 2>/dev/null | tail -n +$((MANTER_BACKUPS + 1)) | xargs -r rm --
else
  amarelo "     ainda não existe banco (primeira instalação)"
fi

# -------------------------------------------------------- 2. inventário
azul "2/8  Conteúdo atual"
ANTES=$(inventario); echo "     $ANTES"

# ------------------------------------------------------------ 3. parar
azul "3/8  Parando o serviço"
systemctl stop "$SERVICO" 2>/dev/null; sleep 1
verde "     parado (o SQLite solta o arquivo antes de mexermos nele)"

# --------------------------------------------------------- 4. proteger
azul "4/8  Tirando banco e fotos do caminho do git"
mkdir -p "$COFRE"
[ -f data/site.db ] && mv data/site.db "$COFRE/site.db"
for wal in data/site.db-wal data/site.db-shm; do [ -f "$wal" ] && mv "$wal" "$COFRE/$(basename "$wal")"; done
[ -d assets/img/uploads ] && cp -r assets/img/uploads "$COFRE/uploads"
verde "     guardados em $COFRE"

# ------------------------------------- 5. limpar output e baixar a versão
azul "5/8  Baixando a versão nova"
# o index.html/config.js podem estar "sujos" com o conteúdo publicado; descarta
# para o pull não conflitar (o --publicar mais adiante os regenera do banco)
git checkout -- index.html assets/js/config.js 2>/dev/null
DE=$(git rev-parse --short HEAD)
if ! git pull --ff-only; then restaurar_e_sair "     git pull falhou — nada foi alterado."; fi
PARA=$(git rev-parse --short HEAD)
if [ "$DE" = "$PARA" ]; then amarelo "     já estava atualizado ($PARA)"; else verde "     $DE → $PARA"; git log --oneline "$DE..$PARA" | sed 's/^/       /'; fi

# --------------------------------------------------------- 6. devolver
azul "6/8  Devolvendo banco e fotos"
mkdir -p data assets/img/uploads
[ -f "$COFRE/site.db" ] && mv "$COFRE/site.db" data/site.db
for wal in site.db-wal site.db-shm; do [ -f "$COFRE/$wal" ] && mv "$COFRE/$wal" "data/$wal"; done
[ -d "$COFRE/uploads" ] && cp -rn "$COFRE/uploads/." assets/img/uploads/ 2>/dev/null
DONO=$(systemctl show "$SERVICO" -p User --value 2>/dev/null); [ -z "$DONO" ] && DONO="root"
GRUPO=$(systemctl show "$SERVICO" -p Group --value 2>/dev/null); [ -z "$GRUPO" ] && GRUPO="$DONO"
chown -R "$DONO:$GRUPO" data assets/img/uploads 2>/dev/null
chmod 755 data assets/img/uploads 2>/dev/null; [ -f data/site.db ] && chmod 644 data/site.db
verde "     de volta no lugar (dono: $DONO:$GRUPO)"

# ---------------------------------------------- 7. publicar e subir
azul "7/8  Regenerando o HTML a partir do banco e subindo"
sudo -u "$DONO" node server.js --publicar 2>/dev/null || node server.js --publicar 2>/dev/null || amarelo "     (não foi possível pré-publicar; o painel pode republicar depois)"
systemctl start "$SERVICO"; sleep 3

# ----------------------------------------------------------- 8. testar
azul "8/8  Conferindo"
DEPOIS=$(inventario)
echo "     antes : $ANTES"
echo "     depois: $DEPOIS"
if [ "$ANTES" != "$DEPOIS" ] && [ "$ANTES" != "SEM BANCO" ]; then
  restaurar_e_sair "     O CONTEÚDO MUDOU. Restaurando por segurança."
fi
OK=0
for _ in $(seq 1 10); do
  CODIGO=$(curl -s -o /dev/null -w "%{http_code}" "http://127.0.0.1:$PORTA/" || echo 000)
  [ "$CODIGO" = "200" ] && { OK=1; break; }; sleep 2
done
rm -rf "$COFRE"
if [ "$OK" = "1" ]; then
  echo; verde "Deploy concluído — site no ar."
  echo "  Backup desta atualização: $BACKUP"
else
  echo; vermelho "O site não respondeu (HTTP $CODIGO). Últimas linhas do log:"
  journalctl -u "$SERVICO" -n 25 --no-pager | sed 's/^/  /'
  echo; amarelo "O banco está intacto em data/site.db e no backup: $BACKUP"
  exit 1
fi
