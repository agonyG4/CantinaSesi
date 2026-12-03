# CantinaSesi | Sabor Digital

Site de pedidos para a cantina escolar do SESI/SENAI. O aluno monta o pedido,
recebe um código e retira no balcão. O pedido já nasce pronto para retirada:
não há fila de preparo nem confirmação prévia pela equipe.

- **Aluno:** consulta o cardápio, fecha o pedido e acompanha a retirada em
  **Meus pedidos**.
- **Responsável:** vincula sua conta à matrícula do aluno por convite e pode
  fazer pedidos em nome dele.
- **Equipe da cantina:** localiza o pedido pelo código ou, no caso de crianças,
  pelo nome. Também pode atualizar o cardápio e as fotos.
- **Administração:** pode consultar a lista de pedidos pendentes, editar
  matrículas e turmas e gerenciar categorias.

## Rodar no seu computador

Você precisa de **Rust 1.97 ou superior** com Cargo e **Node.js 20 ou superior**.

```bash
git clone https://github.com/agonyG4/CantinaSesi.git
cd CantinaSesi
```

Na raiz do projeto, abra dois terminais e rode um comando em cada:

```bash
cargo run -p cantina-api
```

```bash
npm --prefix frontend start
```

Abra [http://127.0.0.1:4173](http://127.0.0.1:4173). O servidor web encaminha
as chamadas de `/api` para a API em `127.0.0.1:8080`. Não há dependências npm
para instalar.

## Experimentar o fluxo completo

1. Entre como aluno em [/login](http://127.0.0.1:4173/login) com
   `ana@example.com` / `StudentDemo!2026`.
2. Adicione um item ao carrinho e finalize. Sem configurar Pix real, a opção
   de apresentação gera uma referência e, se selecionado, um QR sem cobrança.
   O **código de retirada** é separado e aparece em **Meus pedidos**.
3. Abra [/cantina](http://127.0.0.1:4173/cantina) em uma janela privativa e entre
   com `cantina@example.com` / `CanteenDemo!2026`.
4. Digite o código em **Retirada**, confira os itens e clique em
   **Entregar pedido**. O pedido aparece como entregue no histórico do aluno.

Essas contas são apenas para testes locais. Para usar outra máquina da rede,
configurar um administrador próprio ou habilitar Pix real, siga o
[guia de operação](docs/operacao.md).

## Estrutura do projeto

| Pasta | Responsabilidade |
| --- | --- |
| `frontend/` | Interface em HTML, CSS e JavaScript e servidor web em Node.js. |
| `crates/cantina-core/` | Entidades e regras de negócio, sem dependências externas. |
| `crates/cantina-application/` | Casos de uso, permissões e interfaces de armazenamento. |
| `crates/cantina-infrastructure/` | Persistência local, configuração e serviços de infraestrutura. |
| `crates/cantina-api/` | API HTTP em Rust com Axum. |
| `crates/cantina-cli/` | Cliente de terminal para a mesma API HTTP. |

## Verificações

```bash
cargo test --workspace
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
node --test frontend/tests/*.test.js
```

Com a API rodando, use `cargo run -p cantina-cli -- health` para verificar a
conexão ou `cargo run -p cantina-cli -- products list` para consultar o cardápio.

## Documentação

- [Operação e configuração](docs/operacao.md)
- [Arquitetura do backend](docs/architecture/backend.md)
- API: [autenticação e contas](docs/api/authentication.md),
  [consulta ao cardápio](docs/api/catalog.md),
  [administração do cardápio](docs/api/catalog-administration.md) e
  [pedidos e retirada](docs/api/orders.md).
- [Decisões de arquitetura](docs/decisions/) e
  [planos históricos de desenvolvimento](docs/superpowers/).

A API em execução fornece o contrato OpenAPI em
[`/api/openapi.json`](http://127.0.0.1:8080/api/openapi.json).
