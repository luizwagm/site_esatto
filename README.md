# Esatto Modelagem — site + gerenciador

Site institucional/comercial da **Esatto Modelagem** (modelagem de roupas B2B,
Caruaru-PE), com painel próprio para o cliente editar o conteúdo.

- **Domínio:** esattomodelagem.com.br
- **Porta interna:** 5182 · **Serviço:** `esatto.service`
- **Stack:** Node puro (`node:http` + `node:sqlite`) — **zero dependências**.
  Exige **Node ≥ 22.5** (é a versão que traz `node:sqlite`).

## Como funciona

O banco `data/site.db` é a fonte da verdade do conteúdo. O botão **Publicar** do
painel regenera o `index.html` (preenchendo os marcadores `<!--#CHAVE-->`) e o
`assets/js/config.js`. O visitante recebe HTML pronto, com o SEO embutido.

Para republicar sem abrir o painel (usado no deploy):

```bash
node server.js --publicar
```

## Segurança

- Senha do painel em **scrypt** com salt individual; bancos antigos (sha256)
  migram sozinhos no 1º login correto.
- Trava de força bruta: 5 tentativas / 15 min por IP.
- Sessão expira em 12h de inatividade; troca de senha derruba as outras sessões.
- Cookie `HttpOnly` + `SameSite=Lax` + `Secure` sob HTTPS.
- Cabeçalhos: nosniff, X-Frame, Referrer-Policy, Permissions-Policy, **HSTS**
  (sob HTTPS) e **CSP** no `/admin`.
- App escuta só em `127.0.0.1` — quem enfrenta a internet é o nginx.
- `/.git`, `/data`, `.db`, `.sh` e arquivos ocultos respondem 404.
- Upload aceita só PNG/JPG/WEBP/GIF (SVG fica de fora — evita XSS).

**Troque a senha do painel no primeiro acesso.** Inicial: `esatto-admin`. O
`verificar.sh` avisa enquanto for a padrão.

## Subir em produção — na ordem

Pré-requisitos: Node ≥ 22.5, nginx, certbot e o repositório clonado em
`/var/www/projetos/Esatto-Modelagem`.

```bash
# 1. serviço do systemd (confira User, WorkingDirectory e o caminho do node)
sudo cp nginx/esatto.service /etc/systemd/system/esatto.service
sudo systemctl daemon-reload
sudo systemctl enable --now esatto.service
sudo systemctl status esatto.service

# 2. permissão de escrita — o SQLite grava um -journal DENTRO de data/
sudo chown -R deploy: data assets/img/uploads

# 3. vhost do nginx + certificado (o DNS já precisa apontar para cá)
sudo ./nginx/criar-site.sh esattomodelagem.com.br 5182 contato@esattomodelagem.com.br

# 4. conferir
./verificar.sh
```

O primeiro boot cria `data/site.db` com o conteúdo semente (senha `esatto-admin`).

## Atualizar depois

```bash
./verificar.sh          # como está a produção agora
sudo ./deploy.sh        # backup → protege o banco → pull → devolve → publica → sobe
```

**Nunca use `git pull` direto.** O banco é ignorado pelo git; um pull que traga
um commit onde o arquivo não existe **apaga o banco**. O `deploy.sh` tira o banco
do diretório antes do pull e o devolve depois; se algo falhar, restaura sozinho.

Como o "Publicar" regenera o `index.html` no lugar, o `deploy.sh` descarta o HTML
publicado antes do pull e roda `--publicar` depois — assim o site reflete sempre
o conteúdo do cliente, e o pull nunca dá conflito.

Depois de mexer no `server.js`, o Node **precisa** reiniciar — o `deploy.sh` faz.

## Estrutura

```
server.js          aplicação: site, painel, API e publicação
admin/index.html   painel (HTML único, sem build)
index.html         página única — conteúdo entre marcadores <!--#CHAVE-->
assets/            css, js, imagens (uploads/ fica só no servidor)
data/site.db       conteúdo do site — NÃO versionado, NÃO perder
manutencao.html    servida pelo nginx quando o app está fora do ar
deploy.sh          atualização segura em produção
verificar.sh       diagnóstico, só leitura
nginx/criar-site.sh   vhost + certificado
nginx/esatto.service  unit do systemd
```
