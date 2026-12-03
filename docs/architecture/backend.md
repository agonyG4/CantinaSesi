# Arquitetura do backend

O backend é um espaço de trabalho Rust organizado em **portas e adaptadores**
(arquitetura hexagonal). A interface web e a CLI são clientes HTTP da mesma
API. Nenhuma delas lê os arquivos de dados nem decide quais contas podem
consultar ou alterar um pedido.

## Componentes e dependências

| Componente | Responsabilidade |
| --- | --- |
| `cantina-core` | Entidades, identificadores, valores em centavos, estados do pedido e regras do domínio. Não depende de bibliotecas externas. |
| `cantina-application` | Casos de uso, comandos, permissões, respostas e interfaces de repositório e serviços. |
| `cantina-infrastructure` | Adaptadores de armazenamento, configuração, relógio, senhas, sessões e geração de identificadores. |
| `cantina-api` | Monta o serviço Axum, liga os casos de uso aos adaptadores e converte requisições e erros em HTTP. |
| `cantina-cli` | Cliente de terminal com Clap e Reqwest. Fala com a API por HTTP. |
| `frontend` | Interface web em HTML, CSS e JavaScript. Um servidor Node.js atende os arquivos e encaminha `/api` para o Axum. |

```mermaid
graph LR
    Web["Interface web"] -. "HTTP via proxy" .-> API["cantina-api"]
    CLI["cantina-cli"] -. "HTTP" .-> API
    API --> APP["cantina-application"]
    API --> INFRA["cantina-infrastructure"]
    INFRA --> APP
    APP --> CORE["cantina-core"]
```

As setas sólidas mostram dependências entre camadas. O domínio não conhece
HTTP, SQL, JSON nem variáveis de ambiente. A aplicação define as interfaces de
que precisa em `cantina-application::ports`; a infraestrutura implementa essas
interfaces. A ligação dos serviços acontece em `cantina-api::bootstrap`.

## De uma requisição ao pedido

1. A API lê a entrada HTTP e resolve a sessão autenticada, quando exigida.
2. O caso de uso verifica perfil e titularidade. Para um responsável, o
   vínculo registrado determina a conta de aluno.
3. A aplicação consulta o catálogo, fixa os nomes e preços no pedido e
   calcula o total em centavos. O domínio valida o pedido e as transições.
4. O adaptador grava os dados. A API devolve a representação HTTP ou traduz
   o erro em código e status estáveis.

A API é versionada em `/api/v1`. O JSON de OpenAPI em
`GET /api/openapi.json` descreve o contrato HTTP, não os formatos internos de
persistência. Listas normalmente usam `{"items":[...]}`; erros da API usam
`{"error":{"code":"…","message":"…","request_id":"…"}}`. Clientes devem aceitar
campos novos e se apoiar apenas nos campos documentados. Renomear, remover
ou mudar o significado de campos exige tratar a compatibilidade da API.

## Persistência e sessões

A execução normal usa arquivos locais para cardápio, fotos, pedidos e contas
cadastradas. Os adaptadores em memória continuam úteis nos testes; a
persistência local não depende de um banco SQL. As sessões ativas ficam em
memória e são encerradas quando o processo da API reinicia. Senhas são
protegidas com Argon2id; a sessão guarda o resumo do token opaco.

Veja [dados e cópias de segurança](../operacao.md#dados-e-cópias-de-segurança)
para o diretório padrão e como operar uma instância. Um futuro banco de dados
deve implementar as mesmas interfaces, preservando as regras de unicidade,
conflito e gravação dos adaptadores atuais.

## Onde continuar

- [Autenticação e vínculos de conta](../api/authentication.md)
- [Consulta ao cardápio](../api/catalog.md) e [manutenção](../api/catalog-administration.md)
- [Pedidos e retirada](../api/orders.md)
- [Registros históricos de decisões](../decisions/)
