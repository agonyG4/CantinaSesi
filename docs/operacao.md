# Operação da Cantina SESI

## Acessos de demonstração

Siga o [início rápido do README](../README.md#rodar-no-seu-computador) e abra
o site em [http://127.0.0.1:4173](http://127.0.0.1:4173).

| Perfil | Página | E-mail | Senha |
| --- | --- | --- | --- |
| Aluno | `/login` | `ana@example.com` | `StudentDemo!2026` |
| Equipe | `/cantina` | `cantina@example.com` | `CanteenDemo!2026` |
| Administrador | `/cantina?acesso=admin` | `admin@example.com` | `AdminDemo!2026` |

Esses acessos servem para testes locais. Use uma janela normal e uma privativa
para testar dois perfis sem misturar as sessões.

## Pedidos e retirada

1. O aluno ou responsável escolhe os itens no cardápio, escolhe o pagamento
   e finaliza a compra. O pedido entra **pronto para retirada** e fica em
   **Meus pedidos** com seu código.
2. Em **Retirada**, o atendente digita o código, confere os itens e o
   pagamento quando aplicável. Para uma criança cadastrada como tal, o
   atendente também pode usar **Nome da criança** e escolher o pedido certo.
   Confira os itens com a pessoa antes de entregar se houver nomes parecidos.
3. Clique em **Entregar pedido** para registrar a entrega. Só localizar um
   pedido não altera seu estado. A lista **Pedidos pendentes** é exclusiva
   da administração; o perfil de equipe só vê os resultados da busca.

## Contas de aluno e responsável

- Em `/cadastro`, crie a conta do aluno com nome, e-mail, matrícula e senha.
  A matrícula é única e pode conter letras, números e hífens. Selecione
  **criança** no cadastro para permitir a retirada pelo nome.
- Para vincular um responsável, entre na conta do aluno e gere um código em
  **Meus pedidos → Vincular responsável**. O código vale por 15 minutos e
  só funciona uma vez. No cadastro de responsável, informe a matrícula e
  esse código. Cada aluno pode ter um responsável vinculado.
- O responsável faz pedidos para o aluno vinculado e vê apenas os pedidos
  que ele próprio fez. Esses mesmos pedidos aparecem para o aluno.
- Para corrigir matrícula ou turma, use **Cantina → Alunos** com uma conta
  de administrador. O aluno não altera esses campos no perfil.

## Gerenciar o cardápio

Abra **Gerenciar cardápio** com uma conta de equipe ou de administração.
É possível atualizar nome, descrição, preço, categoria, disponibilidade e foto.
Para alterar a foto, abra o produto, escolha JPG, PNG ou WebP e clique em
**Salvar foto**. Para tirar um item do cardápio, deixe-o indisponível; os
pedidos anteriores continuam no histórico. Criar e renomear categorias
é uma função da administração.

## Configurar uma conta administrativa própria

Abra **Entrar como administrador** no rodapé ou acesse
`/cantina?acesso=admin`. O acesso da equipe fica em **Acessar painel**.

Preencha `CANTINA_ADMIN_EMAIL` e `CANTINA_ADMIN_PASSWORD` em um `.env` privado
(veja [`.env.example`](../.env.example)). Use senha de 12 a 128 caracteres.
O script `serve-lan.sh` lê esse arquivo ao iniciar. Se rodar a API manualmente,
exporte as variáveis no terminal antes de iniciá-la. Não publique o `.env`.

Quando a senha administrativa é configurada, a conta própria substitui os
acessos de demonstração. Depois de inicializar um diretório de dados com
essa conta, mantenha a variável de senha configurada nos reinícios.

## Acessar pela rede local

No Linux, a partir da raiz do repositório:

```bash
./scripts/serve-lan.sh start
./scripts/serve-lan.sh status
./scripts/serve-lan.sh stop
```

O script compila o projeto, inicia os dois servidores e mostra o endereço
para abrir em outro dispositivo da mesma rede. Os registros ficam em
`.run/logs/`. Use `restart` para recarregar a aplicação depois de alterações,
ou `API_PORT=8081 FRONTEND_PORT=4174 ./scripts/serve-lan.sh start` se as portas
padrão estiverem ocupadas.

Se não conectar, confirme que os dispositivos estão na mesma rede e que o
firewall permite acesso à porta do frontend nessa rede. Com o proxy do
frontend, o navegador não precisa acessar a porta da API diretamente.
Para isolar a API, mantenha-a vinculada a `127.0.0.1` e inicie o frontend
manualmente. Não exponha as portas de desenvolvimento à internet. Fora do
ambiente de testes, use HTTPS e restrinja os acessos.

O script `./scripts/net-monitor.sh` aceita `start`, `status`, `log` e `stop`
para acompanhar o endereço da máquina e os serviços da rede local.

## Pix e promoções

Sem código Pix real configurado, a loja oferece pagamento na cantina e um
fluxo de apresentação com referência e QR sem cobrança. A referência
`REF/APR-…` não funciona como chave Pix. O QR de apresentação pode ser lido
com a câmera, mas não é um código de pagamento nem o código de retirada.

Para usar Pix real, aponte a variável `CANTINA_STOREFRONT_CONFIG` para um JSON
fora da pasta `frontend` e reinicie o frontend:

```json
{
  "pix": {
    "code": "SUBSTITUA_PELO_PIX_COPIA_E_COLA_DA_CANTINA",
    "qrFile": "pix-cantina.png"
  },
  "promotions": [
    { "productId": "product_coxinha", "previousPrice": 800 }
  ]
}
```

Use o Pix estático **sem valor fixo** emitido pelo banco da cantina. O PNG
(caminho relativo ao arquivo JSON) deve corresponder ao mesmo código. Sem
`qrFile`, fica disponível apenas o Pix Copia e Cola, além do pagamento na
cantina. O cliente informa no banco o total exibido no pedido. A conferência
é **manual**, no balcão: o site não consulta o banco nem confirma o
recebimento por conta própria.

Para uma promoção, atualize primeiro o preço final no painel e informe o preço
anterior em centavos em `previousPrice`. A vitrine exibe o desconto quando o
produto está disponível e o preço final é menor que o anterior.
**Mais pedidos** considera as unidades dos pedidos entregues.

## Dados e cópias de segurança

Cardápio, fotos, contas cadastradas, vínculos e pedidos usam armazenamento
local. O diretório padrão é `.run/data`, relativo ao diretório de execução
da API. Use `CANTINA_DATA_DIR` com caminho absoluto para fixar o local e
não aponte duas instâncias da API para o mesmo diretório. Faça cópia de
segurança com a API parada e mantenha os dados pessoais fora do repositório.
As sessões ficam em memória: depois de reiniciar a API, entre novamente.

Se atualizar os dados iniciais do cardápio, rode
`node scripts/sync-catalog.mjs` com a API local no ar para regenerar
`frontend/data/catalog.json`, usado como alternativa quando a API está fora.

## Operar pela CLI

Os exemplos abaixo usam uma conta administrativa própria e `jq` para ler
o token da resposta. O login solicita a senha sem mostrá-la.

```bash
export CANTINA_ACCESS_TOKEN="$(
  cargo run -q -p cantina-cli -- --format json auth login --email cantina@escola.example |
    jq -er .access_token
)"
cargo run -q -p cantina-cli -- categories list
cargo run -q -p cantina-cli -- categories create --name "Combos"
cargo run -q -p cantina-cli -- products list --all
cargo run -q -p cantina-cli -- orders list
```

Use o ID de `orders list` em `orders show ID` e `orders deliver ID`.
`orders cancel ID` exige um pedido ainda aberto. Use `--api-url` para
apontar a CLI para outra instância e `--format json` para saída estruturada.

```bash
cargo run -q -p cantina-cli -- auth logout
unset CANTINA_ACCESS_TOKEN
```
