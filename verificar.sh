#!/usr/bin/env bash
# ==========================================================================
#  verificar.sh — só olha, não altera nada.
#  Rode ANTES do deploy para saber em que estado a produção está.
# ==========================================================================
APP_DIR="${APP_DIR:-$(cd "$(dirname "$(readlink -f "$0")")" && pwd)}"
SERVICO="${SERVICO:-esatto.service}"
PORTA="${PORTA:-5182}"
cd "$APP_DIR" || exit 1

echo "===================== ESTADO DA PRODUÇÃO ====================="
echo
echo "Commit atual : $(git rev-parse --short HEAD 2>/dev/null) — $(git log -1 --format=%s 2>/dev/null)"
echo "Node         : $(node -v)"
echo "Serviço      : $(systemctl is-active "$SERVICO" 2>/dev/null)"
printf "Site         : HTTP %s\n" "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORTA/")"
echo

echo "--- O banco corre risco no próximo pull? ---"
if git ls-files --error-unmatch data/site.db >/dev/null 2>&1; then
  echo "  ATENÇÃO: data/site.db ainda é RASTREADO neste commit."
  echo "  Um git pull simples pode apagá-lo. Use ./deploy.sh, que o protege."
else
  echo "  OK: data/site.db não é rastreado — o git não mexe nele."
fi
echo

echo "--- Permissão de escrita no banco ---"
DONO_SVC=$(systemctl show "$SERVICO" -p User --value 2>/dev/null); [ -z "$DONO_SVC" ] && DONO_SVC="root"
echo "  serviço roda como : $DONO_SVC"
echo "  dono de data/     : $(stat -c '%U:%G %a' data 2>/dev/null || echo '—')"
echo "  dono do site.db   : $(stat -c '%U:%G %a' data/site.db 2>/dev/null || echo '—')"
if sudo -u "$DONO_SVC" test -w data 2>/dev/null && sudo -u "$DONO_SVC" test -w data/site.db 2>/dev/null; then
  echo "  resultado         : OK, o serviço consegue gravar"
else
  echo "  resultado         : SEM PERMISSÃO — o painel não vai salvar nada"
  echo "                      corrija com: sudo chown -R $DONO_SVC: data assets/img/uploads"
fi
echo

echo "--- Conteúdo do banco ---"
if [ -f data/site.db ]; then
  echo "  arquivo: $(du -h data/site.db | cut -f1)"
  node -e '
    const { DatabaseSync } = require("node:sqlite");
    const crypto = require("node:crypto");
    try {
      const db = new DatabaseSync("data/site.db");
      const n = (t) => db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
      for (const t of ["services","portfolio","testimonials","settings"])
        console.log("  " + t.padEnd(13) + n(t));
      console.log("  integridade  " + db.prepare("PRAGMA integrity_check").get().integrity_check);
      const h = db.prepare("SELECT value FROM settings WHERE key=?").get("admin_password_hash")?.value || "";
      const [, N, r, p, salt, dk] = h.split("$");
      const padrao = h.startsWith("scrypt$") && dk && crypto.scryptSync("esatto-admin", Buffer.from(salt,"hex"), dk.length/2, {N:+N,r:+r,p:+p}).toString("hex")===dk;
      console.log("  senha painel " + (!h.startsWith("scrypt$") ? "formato ANTIGO (sha256) — migra no 1º login" : padrao ? "AINDA E A PADRAO — troque no painel" : "trocada, ok"));
    } catch (e) { console.log("  ERRO ao ler: " + e.message); }
  ' 2>/dev/null
else
  echo "  data/site.db NÃO EXISTE (será criado no 1º boot)"
fi
echo

echo "--- Backups guardados ---"
LISTA=$(ls -1t backups/site.db.* 2>/dev/null | head -5)
if [ -n "$LISTA" ]; then echo "$LISTA" | sed 's/^/  /'; else echo "  nenhum ainda (o primeiro sai no próximo deploy)"; fi
echo
echo "=============================================================="
