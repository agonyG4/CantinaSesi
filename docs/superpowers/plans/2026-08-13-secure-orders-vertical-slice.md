# Plano inicial de implementação de pedidos

**Data:** 13 de agosto de 2026

> Registro histórico, não uma lista de pendências da versão atual. Veja o
> [desenho original](../specs/2026-08-13-orders-vertical-slice-design.md) e o
> [contrato atual](../../api/orders.md).

## Escopo original

Mudanças nas camadas Rust de domínio, aplicação, armazenamento em memória e
HTTP. Não incluía pagamentos, estoque, notificações, frontend ou banco SQL.

## Etapas planejadas

1. **Invariantes e limites.** Testar totais válidos e operações que excedam
   `u64`; calcular com `checked_mul` e `checked_add`, retornando erro tipado.
   Centralizar limites de linhas e quantidades.
2. **Consulta em lote e gravação atômica.** Testar que os itens são resolvidos
   com uma única consulta ao catálogo e que uma colisão de código não
   sobrescreve o pedido existente. Verificar e inserir na mesma operação,
   com ordenação estável quando aplicável.
3. **Geração de códigos.** Usar aleatoriedade do sistema e um alfabeto fácil
   de ler. Testar tamanho e alfabeto sem depender de colisões aleatórias.
   Fazer novas tentativas de forma limitada quando o repositório detectar
   colisão; propagar falhas de geração e de gravação.
4. **Autorização no serviço.** Derivar a conta a partir de `Principal`,
   negar a leitura de pedidos alheios e testar a matriz de perfis. Somar
   quantidades repetidas com verificação de estouro, validar limites e
   gravar um retrato do catálogo no pedido.
5. **Rotas HTTP.** Separar as rotas de cliente e cantina; limitar o tamanho
   do corpo e aceitar apenas os campos da operação. Testar criação (`201`
   com `Location`), consulta, transição de estado e erros de permissão,
   origem dos dados, quantidades e disponibilidade.
6. **OpenAPI.** Documentar rotas, respostas, autenticação e formatos de
   entrada com `utoipa`. Verificar a presença das rotas e respostas nos
   testes da API.
7. **Revisão.** Rodar testes, formatação e Clippy; revisar o diff em busca de
   regressões em autorização, integridade de totais, gravação, quantidade
   de consultas e compatibilidade do contrato.

```bash
cargo fmt --all --check
cargo clippy --workspace --all-targets --all-features -- -D warnings
cargo test --workspace --all-targets --all-features
git diff --check
```

Os comandos acima fazem parte do plano original; este arquivo não registra
a execução nem o resultado deles.
