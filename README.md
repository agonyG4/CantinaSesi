# CantinaSesi

Sabor Digital

[Guia de operação da cantina](docs/operacao.md) · [Acesso administrativo](docs/operacao.md#configurar-uma-conta-administrativa-própria)

CantinaSesi is a web platform for the SESI/SENAI school cafeteria. The entire
backend is written in **Rust** and follows a ports-and-adapters
(hexagonal) architecture: the API and the CLI are separate adapters that both
speak the same HTTP contract, so the frontend can be replaced at any time
without touching business rules.

## Workspace

```text
crates/
├── cantina-core/          Pure business concepts (no framework, no I/O)
├── cantina-application/   Use cases, DTOs, ports, typed errors
├── cantina-infrastructure/ Replaceable adapters (config, in-memory storage, ids, clock)
├── cantina-api/           HTTP adapter (Axum) and composition root
└── cantina-cli/           Administrative HTTP client (Clap + Reqwest)
docs/
├── api/catalog.md
├── api/catalog-administration.md
├── api/authentication.md
├── architecture/backend.md
└── decisions/
```

## Commands

```bash
cargo build --workspace
cargo run -p cantina-api
cargo run -p cantina-cli -- health
cargo run -p cantina-cli -- products list
cargo run -p cantina-cli -- products list --all
cargo run -p cantina-cli -- products show product_coxinha
cargo run -p cantina-cli -- categories list
cargo run -p cantina-cli -- auth login --email ana@example.com
cargo test --workspace
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
```

`products list` lists available products by default; `--all` (alias
`--include-unavailable`) also lists unavailable ones.

Authentication uses opaque bearer sessions with role-based access control. The
in-memory seed creates four demo accounts (see
`docs/api/authentication.md`); `auth login` prints an access token you can pass
with `--token`:

```bash
cargo run -p cantina-cli -- auth login --email ana@example.com --password-stdin \
  <<< "StudentDemo!2026"
cargo run -p cantina-cli -- --token "$TOKEN" auth me
cargo run -p cantina-cli -- --token "$TOKEN" auth refresh
cargo run -p cantina-cli -- --token "$TOKEN" auth logout
```

Administrative catalog mutations require a bearer token and enforce roles at
the application layer (products: Canteen/Admin; categories: Admin only):

```bash
cargo run -p cantina-cli -- --token "$TOKEN" products create \
  --name "Sanduíche natural" --description "Pão integral" --price-cents 1200 \
  --category-id category_snacks
cargo run -p cantina-cli -- --token "$TOKEN" products update product_123 \
  --name "Novo nome" --price-cents 1300
cargo run -p cantina-cli -- --token "$TOKEN" products enable product_123
cargo run -p cantina-cli -- --token "$TOKEN" products disable product_123
cargo run -p cantina-cli -- --token "$TOKEN" categories create --name "Combos"
cargo run -p cantina-cli -- --token "$TOKEN" categories update category_123 --name "Lanches"
```

Prices are always integer centavos (`--price-cents 1200` = R$ 12,00); products
are disabled via availability rather than deleted.

The read-only catalog endpoints are described in `docs/api/catalog.md`, the
administrative mutations in `docs/api/catalog-administration.md`, orders and
the canteen board in `docs/api/orders.md`, the authentication contract in
`docs/api/authentication.md`, and all of them in the OpenAPI document served
by the API at `GET /api/openapi.json`.

## Acessar de outro PC da rede

O frontend (`frontend/server.mjs`) já escuta em `0.0.0.0:4173` e faz proxy de
`/api` para o backend. Basta o backend escutar em `0.0.0.0:8080` em vez do
`127.0.0.1` padrão:

```bash
./scripts/serve-lan.sh start     # compila e sobe backend + frontend
./scripts/serve-lan.sh status    # mostra a URL com o IP da LAN
./scripts/serve-lan.sh stop      # encerra os dois processos
```

O script imprime o endereço de acesso (ex.: `http://192.168.0.10:4173`). Os
logs ficam em `.run/logs/`. Para ajustar portas ou interface:

```bash
API_PORT=8080 FRONTEND_PORT=4173 HOST=0.0.0.0 ./scripts/serve-lan.sh start
```

Sem o script, o equivalente manual é:

```bash
CANTINA_BIND_ADDRESS=0.0.0.0:8080 cargo run --release -p cantina-api
CANTINA_API_URL=http://127.0.0.1:8080 PORT=4173 node frontend/server.mjs
```

O cardápio do frontend vem da API. O arquivo `frontend/data/catalog.json` é
apenas o snapshot usado quando a API está fora do ar; depois de mudar o seed do
backend, regenere-o com:

```bash
node scripts/sync-catalog.mjs   # com a API rodando em 127.0.0.1:8080
```

Se outro PC não conseguir conectar, verifique o firewall da máquina host
liberando as portas `8080` (API) e `4173` (frontend). Em sistemas com UFW:

```bash
sudo ufw allow 4173/tcp comment 'CantinaSesi frontend'
sudo ufw allow 8080/tcp comment 'CantinaSesi API'
sudo ufw status
```

Para restringir à rede local, troque por
`sudo ufw allow from 10.75.0.0/21 to any port 4173 proto tcp` (ajuste a
sub-rede conforme o seu `ip route`).

O script `scripts/open-firewall.sh` faz isso automaticamente (pede a senha do
sudo):

```bash
./scripts/open-firewall.sh
```

### Monitor de rede

Para acompanhar trocas de IP e quedas dos serviços:

```bash
./scripts/net-monitor.sh start    # inicia o monitor em background
./scripts/net-monitor.sh status   # IP atual, URL e últimas linhas do log
./scripts/net-monitor.sh log      # acompanha o log em tempo real
./scripts/net-monitor.sh stop     # encerra o monitor
```

O monitor registra cada mudança de IP em `.run/logs/monitor.log` (sem reiniciar
nada, pois os serviços escutam em `0.0.0.0`) e reinicia backend/frontend caso
eles morram inesperadamente. Como o IP pode mudar, use `status` para pegar a URL
atual.

## How the pieces fit together

Rust powers the whole backend. The HTTP API (`cantina-api`) composes the
application services with the infrastructure adapters; the CLI
(`cantina-cli`) is a thin administrative client that talks to the running API
over HTTP — it never touches the database. Every future frontend (web, mobile,
desktop) connects to the same API contract.

```mermaid
graph LR
    CORE["cantina-core"]
    APP["cantina-application"] --> CORE
    INFRA["cantina-infrastructure"] --> APP
    API["cantina-api"] --> APP
    API --> INFRA
    CLI["cantina-cli"] -. "HTTP" .-> API
```

`cantina-core` depends on no workspace crate; `cantina-application` owns the
ports the infrastructure adapters implement; `cantina-api` is the composition
root; `cantina-cli` is an HTTP client and never touches storage.

See `docs/architecture/backend.md` for the full architecture.
