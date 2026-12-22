# Básica: contrato de produção

Aplicativo para quem entrega produtos (perfumes e outros) para outras pessoas revenderem, sem precisar conhecer nenhum termo do ramo.
Quem usa não é da área técnica e não conhece a palavra "consignado". Web em https://basica.bydiex.com e executável Windows que abre o mesmo site: um servidor, um banco, os mesmos dados.

## Palavras da tela (valem para textos, botões, erros e histórico)
| Use | Nunca use |
|---|---|
| Pessoas, "quem está com seus produtos" | consignatário, revendedor(a) cadastrado |
| Entregar produtos | consignar, remessa |
| Fazer acerto (o que vendeu, o que devolveu, o que continua com a pessoa) | liquidar, baixa |
| Em casa / Com as pessoas | estoque disponível / estoque em consignação |
| Chegou produto | entrada de estoque |
| Venda minha (ela vendeu direto) | venda direta |
| Comissão (a parte da pessoa), Você recebe, Falta receber | líquido, contas a receber |
| Desfazer | estornar, cancelar registro |
Sem travessão nos textos. Frases curtas, com "você". Gênero neutro ("a pessoa", "Ana", "quem"). Botão diz a ação: "Entregar 5 produtos". Erro diz o que fazer.

## Regras de negócio
1. `products.stock` = o que está em casa. Só muda por `moveStock()` (server/lib/stock.ts), dentro de `write()`. Sempre igual à soma de `stock_moves`.
2. Entregar tira de casa e cria `delivery_items` com preço, custo e comissão **copiados daquele momento**. Mudar o cadastro depois não muda o passado.
3. Com a pessoa = soma de `qty - sold - returned` dos itens de entregas não canceladas.
4. Acerto usa `allocate`/`settlementTotals` de shared/rules.ts (mais antigo primeiro) no servidor e na prévia da tela. Vendido vira `sale_lines`; devolvido volta para casa.
5. Saldo da pessoa = soma de (qty*preço - comissão) das `sale_lines` dela não canceladas - `payments` não cancelados. Pagamento pode ser parcial ou maior.
6. Desfazer nunca apaga: marca `canceled_at` e lança o contrário. Entrega só se desfaz sem nada vendido ou devolvido. Desfazer acerto devolve sold/returned aos itens, tira de casa o que tinha voltado (se já saiu de casa de novo, explicar e recusar), cancela as sale_lines e os pagamentos daquele acerto.
7. Venda minha sai direto de casa, sem pessoa nem comissão.
8. Arquivar produto: recusar se houver unidade com alguém ou em casa. Arquivar pessoa: recusar se tiver produto com ela ou saldo diferente de zero.
9. Datas de negócio são 'YYYY-MM-DD' no fuso de Minas (`today()`); não aceitar data no futuro para entrega, acerto, venda e pagamento.
10. Toda gravação passa por `write()` e registra `logActivity()` com frase pronta. `write()` relê do banco, dentro da transação, se a pessoa continua com acesso (401) e, nas rotas com `requireOwner()`, se continua responsável (403). Quem abre a transação direto chama `recheckUser(c)` no começo dela. Repetir uma `Idempotency-Key` devolve a primeira resposta; com outro corpo, 409 `key_reused`.

## API (prefixo /api; formatos em shared/types.ts; entradas em shared/schemas.ts)
Erro: `{error:{code,message,fields?}}`, mensagem pronta para mostrar.

**auth** `server/auth/routes.ts` (público; rotas que exigem sessão usam requireUser)
GET /auth/config AuthConfig · GET /auth/me Me|401 · POST /auth/setup setupInput Me · POST /auth/login loginInput Me · POST /auth/logout · PATCH /auth/me profileInput Me · POST /auth/password changePasswordInput · GET /auth/invite/:token InviteInfo (410 vencido) · POST /auth/invite/:token acceptInviteInput Me
GET /auth/password-link/:token PasswordLinkInfo (410 vencido) · POST /auth/password-link/:token newPasswordInput Me (vale 24 h e uma vez; encerra as outras sessões da pessoa)
GET /auth/google?voltar=/x&convite=TOKEN&primeiro=CODE redireciona ao Google · GET /auth/google/callback volta para a tela; em falha volta para onde a pessoa estava com `erro=google|sem-convite|inativo`: /convite/TOKEN, /primeiro-acesso?codigo= ou /entrar?voltar=
POST /auth/desktop/start {challenge} DesktopStart · POST /auth/desktop/claim {ticket,verifier} DesktopClaim (cria a sessão quando ok) · GET /auth/desktop/:ticket {ok:true} (com sessão; nunca devolve o código) · POST /auth/desktop/:ticket/approve desktopCodeInput (com sessão; a pessoa digita os 4 números do aplicativo). Liberar e buscar a sessão só valem no mesmo endereço de internet do `start` (IPv6: mesmo /64): fora dele, 403 `other_place` na página e 'expired' no aplicativo. 5 códigos errados apagam o pedido (410)
Senha: 10 erros por e-mail e endereço, 100 por e-mail e 30 por endereço em 15 min (429). No máximo 2 senhas conferidas ao mesmo tempo e 8 na fila; acima disso, 503 `busy`. Contagem por endereço é com `spendIp()`, que em IPv6 soma também o /48
Ligar o Google pela primeira vez a uma conta de mesmo e-mail apaga a senha, o link de senha, as sessões e os pedidos do aplicativo dela, a não ser que a sessão dessa conta já esteja aberta no navegador (Minha conta)
**team** GET /team Team · POST /team/invites inviteInput CreatedInvite · DELETE /team/invites/:id · PATCH /team/:id {active?,role?} · POST /team/:id/password-link CreatedPasswordLink (só owner; gerar outro invalida o anterior)
**catalog** GET /products?status=active|archived Product[] · GET /products/:id ProductDetail · POST /products createProductInput Product · PATCH /products/:id updateProductInput Product · POST /products/:id/archive|restore Product · POST /products/:id/stock stockChangeInput Product · POST /stock-entries stockEntryInput {ok:true}
**photos** POST /photos (corpo = imagem webp/jpeg/png até 2 MB) {id,url} · GET /photos/:id (cache imutável). `photoUrl` = `/api/photos/<id>`
**people** GET /people?status=active|archived PersonListItem[] · GET /people/:id PersonDetail · POST /people personInput Person · PATCH /people/:id updatePersonInput Person · POST /people/:id/archive|restore Person
**consignment** POST /deliveries deliveryInput DeliveryDetail · GET /deliveries/:id · POST /deliveries/:id/cancel DeliveryDetail · GET /people/:id/holding HoldingLine[] · POST /people/:id/due dueInput HoldingLine[] (só muda o dia do acerto do que está com a pessoa; de hoje em diante; 409 se nada estiver com ela) · POST /settlements settlementInput SettlementDetail · GET /settlements/:id · POST /settlements/:id/cancel SettlementDetail · POST /payments paymentInput Payment · POST /payments/:id/cancel Payment
**sales** POST /direct-sales directSaleInput Sale · POST /direct-sales/:id/cancel Sale · GET /sales?from&to&personId&productId&source&cursor SalesPage
**home** GET /home Home · **reports** GET /reports?from&to Report · GET /reports/export?from&to CSV (`;`, vírgula decimal, BOM, abre certo no Excel)
**settings** GET/PATCH /settings settingsInput Settings (PATCH só owner) · GET /backup baixa o .db (só owner)

## Telas
| Rota | Dono |
|---|---|
| /entrar, /primeiro-acesso?codigo=, /convite/:token, /nova-senha/:token, /entrar-no-aplicativo?ticket= | auth |
| / · /relatorios | home, reports |
| /produtos, /produtos/novo, /produtos/:id, /produtos/:id/editar, /chegou?produto= | products |
| /vendas, /vender?produto= | sales |
| /pessoas, /pessoas/nova, /pessoas/:id, /pessoas/:id/editar, /pessoas/:id/acerto, /entregar?pessoa=&produto=, /entregas/:id, /acertos/:id | people |
| /ajustes, /ajustes/pessoas-com-acesso, /ajustes/conta | settings |

## Como escrever
- Cada agente mexe **só nos seus arquivos**. Precisa de algo de outro ou da base (shared, web/src/ui, app, styles, server/lib, schema)? Não altere: contorne no seu código e relate no final em "Pedidos para a base".
- Telas: `web/src/features/<x>/routes.tsx` exporta RouteObject[] com `lazy`/`React.lazy`. Use os componentes de `@/ui`, `useApi`/`useSave` de `@/api/client`, `useCurrent` de `@/api/session`, `@shared/money|dates|text|rules|schemas|types`. CSS próprio em `features/<x>/<x>.css` só com tokens (nunca cor solta), classes com prefixo do módulo.
- Visual: fundo branco, separação por fio de 1 px, sem cartões flutuantes nem cartão dentro de cartão, uma ação principal por tela. A cor da marca só em ação, seleção, foco, links e gráficos. Teal = em casa, âmbar = com as pessoas, ameixa = vendido, sempre com texto junto. Texto 17 px, controles de 48 px ou mais, contraste AA nos temas claro e escuro. Precisa funcionar em 360 px de largura e com teclado.
- Todo carregamento tem esqueleto, toda lista vazia ensina o próximo passo, todo erro tem "Tentar de novo". Formulário não perde o que foi digitado quando dá erro.
- TypeScript estrito, sem `any` nas telas, sem comentários óbvios, sem código morto, sem dependência nova.
- Testes: `*.test.ts` ao lado, com `testApp()` de server/testing.ts. Local só um arquivo por vez: `npx vitest run server/modules/x.test.ts`. Typecheck, build e suíte são do coordenador, que roda no Colab. Não rode `colab-run`, não instale pacotes, não faça commit, não suba servidores em outras portas sem encerrar.
