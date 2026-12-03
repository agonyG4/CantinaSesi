# ADR 0001: Decisões iniciais do backend

- **Estado:** aceito
- **Data:** 5 de agosto de 2026

Este registro descreve a fundação do projeto, não o estado atual de todas
as funções. Veja a [arquitetura atual](../architecture/backend.md).

## Decisões

- **Identificadores com tipos próprios.** `UserId`, `ProductId`, `CategoryId`
  e `OrderId` representam entidades diferentes. Na API, seu valor textual
  é opaco: clientes não devem tentar interpretar seu formato.
- **Dinheiro em centavos.** Preços e totais usam `u64`, sem ponto flutuante.
  A passagem de `1850` para R$ 18,50 é responsabilidade da interface.
- **Domínio sem dependências externas.** `cantina-core` implementa seus erros
  com `Display` e `Error`, sem depender de serialização, banco ou framework.
- **Portas definidas na aplicação.** `cantina-application::ports` define as
  interfaces; a infraestrutura as implementa. A API liga as camadas e a
  CLI só se comunica por HTTP.
- **API versionada.** `/api/v1` expõe tipos próprios de transporte, com
  OpenAPI em `GET /api/openapi.json`. As listas usam `{"items":[...]}` para
  permitir adicionar metadados sem mudar o formato da coleção.
- **Disponibilidade filtrada no caso de uso.** O repositório pode retornar
  todos os produtos. O caso de uso omite indisponíveis, salvo quando o
  cliente envia `include_unavailable`.
- **Consultas inválidas têm erro próprio.** A API retorna
  `400 INVALID_QUERY` no formato comum, sem depender da mensagem do framework.

## Escopo inicial e evolução

A primeira entrega fez apenas a leitura do catálogo, com adaptadores em
memória e contratos preliminares de autenticação. Isso permitiu validar o
caminho completo de HTTP até o armazenamento antes das alterações de dados.
A [ADR 0002](0002-opaque-session-authentication.md) registra a autenticação
real; a [ADR 0003](0003-catalog-administration.md), a administração do
cardápio. O armazenamento local e os pedidos foram acrescentados depois.
