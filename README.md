# Aruna IA Local — versão integrada 0.2

Central única, independente do CRM que já existe. Sem n8n. O código usa bibliotecas e motores de projetos abertos, não inclui uma cópia de CRMs completos. Não é uma versão de produção e não deve ser ligada ao número comercial antes dos testes.

## Instalar no Termux nativo
Após clonar este repositório, na pasta:
```bash
bash install-termux.sh --complete
bash start.sh
```
O instalador completo usa o pacote oficial llama-cpp do Termux, compila Whisper a partir de uma versão publicada e instala Pocket TTS nativo; baixa os modelos de áudio; a primeira inicialização do motor baixa o modelo de texto/visão. Isso requer internet, espaço livre e pode levar bastante tempo. Mantenha Termux ativo, evite economia de bateria. Acesse no navegador do mesmo aparelho: **http://127.0.0.1:8765**. Use a chave administrativa impressa pelo instalador. O arquivo .env contém segredos e nunca deve ser compartilhado.

A memória é SQLite local (histórico por contato, últimas 50 mensagens e pesquisa textual de registros antigos), não PostgreSQL. Isso é uma escolha de portabilidade, não uma migração do CRM atual. Faça backup da pasta data com o aplicativo fechado, incluindo as credenciais de sessão em armazenamento protegido.

## Componentes
- [Baileys](https://github.com/WhiskeySockets/Baileys), versão npm 7.0.2 — WhatsApp Web por QR. Não é uma API oficial. Risco de restrição ou bloqueio; use número de teste.
- [llama.cpp](https://github.com/ggml-org/llama.cpp) — servidor de IA local compatível com chat completions e modelos multimodais. O script escolhe uma configuração conservadora segundo RAM; pode substituir o modelo com MODEL_REPO antes de iniciar. A escolha não é garantia de desempenho.
- [whisper.cpp](https://github.com/ggml-org/whisper.cpp) — áudio para texto, modelo multilíngue local.
- [Pocket TTS](https://github.com/kyutai-labs/pocket-tts) — voz sintetizada em português e condicionamento por gravação autorizada. Usa a receita nativa de Termux conferida e fixada ao commit indicado em COMPONENTES.md. O autor relata execução em um Pixel 9 Pro XL; o instalador da Aruna exige uma síntese local antes de configurar o motor. Para instalações antigas há a opção `bash scripts/install-voice.sh --proot`. Para usar voz autorizada, coloque amostra em data/voice.wav e crie data/voice-authorized somente após autorização expressa. O envio de voz se apresenta como IA. Não use gravações de terceiros sem autorização.
- [SearXNG](https://github.com/searxng/searxng) — busca na web, requer instância autorizada com resposta JSON. Alternativa: DDGS + Chromium em Debian proot, instalada com --complete.
- [Shopify Admin GraphQL](https://shopify.dev/docs/api/admin-graphql/latest) — pesquisa produtos, consulta de pedido com verificação de e-mail, código de rastreio e webhook autenticado.

## Configurar
```bash
bash scripts/configure.sh
```
Preencha SHOPIFY_SHOP com o domínio myshopify.com, SHOPIFY_TOKEN com token restrito do app personalizado com read_products e read_orders. Configure a versão válida. Use SEARCH_URL para instância SearXNG autorizada. Se precisar de entrada externa de webhooks, configure HTTPS seguro com encaminhamento somente para /webhook/shopify e WEBHOOK_SECRET com o segredo de assinatura do app. O painel deve permanecer privado em loopback.

## Pesquisa Shopee
Além da pesquisa local em páginas públicas, o adaptador aceita um endpoint autorizado que receba q e retorne JSON no formato:
```json
{"products":[{"title":"Produto","url":"https://...","cost":49,"freight":10,"availability":"confirmada","variants":[],"ratings":{},"reviewPhotos":[{"url":"https://...","authorized":true}]}]}
```
O coletor local pesquisa links de produtos e tenta extrair preço, avaliação e imagens candidatas em páginas públicas. Não foi validado no Android nem contra acesso real da Shopee; bloqueios, CAPTCHA, ausência de dados e preços sem frete não são contornados. Fotos de avaliação não são prova de compras da Aruna; utilize somente fotos com autorização comercial. A busca externa não substitui compatibilidade técnica confirmada. O painel permite enviar fotos candidatas somente após revisão e confirmação administrativa de autorização comercial. A coleta não transfere direitos de uso. Não há envio automático de fotos sem aprovação.

## Pagamentos
Configure MP_TOKEN no assistente de configuração e, opcionalmente, SHOPIFY_REGISTER_PAID=on com permissão write_orders. No painel Pagamentos, confirme produto/variante e valor final, crie uma cobrança, e envie após confirmar. A consulta periódica verifica status, referência, moeda e valor no Mercado Pago. A criação opcional no Shopify usa um item personalizado, e não reserva estoque nem representa uma compra no fornecedor. Configure endereço e variante no Shopify e revise pedidos com estado review/registering. Webhook Mercado Pago dedicado não está disponível; a confirmação usa consulta autenticada. Não foi testada com credenciais reais.
 
## Estado e limites
O painel tem WhatsApp, liga/desliga atendimento, histórico, qualificação por IA, consentimento, agenda com aprovação, cálculo de margem, consultas Shopify, pesquisa configurável e alertas internos decorrentes de eventos e falhas. Webhook Shopify verifica assinatura, deduplica e registra eventos. A automação é desligada por padrão e não há envio de campanhas sem aprovação e consentimento. A IA sugere retornos para contatos qualificados com consentimento; o administrador aprova antes de enviar. A IA não faz compras nem executa decisões financeiras.

Testes unitários: `npm test`. Os motores locais, instalação em Termux Android, conexão real de WhatsApp, mídia, gateway de pesquisa, Shopify, clonagem de voz e rastreio de pedidos reais exigem teste ponta a ponta. Um servidor local não garante disponibilidade 24h: Android pode suspender os processos. Não há garantia de memória infinita ou de qualidade de identificação de fotos.

Integração Único Drop dedicada e validação de rastreio fora da Shopify ainda não estão incluídas.

## Fila persistente e webhook de saída
A fila de resposta fica no SQLite; trabalhos interrompidos durante envio são encaminhados à revisão em vez de serem reenviados cegamente. A agenda mostra pendências e permite reavaliar falhas. Configure OUTBOUND_WEBHOOK_URL (HTTPS), OUTBOUND_WEBHOOK_SECRET e OUTBOUND_WEBHOOK_EVENTS para receber eventos selecionados. O webhook tem ID idempotente, assinatura HMAC SHA256 hexadecimal, registro e cinco tentativas; nenhum conteúdo de conversa ou e-mail é enviado no payload padrão. Recebimento Shopify usa HMAC do provedor e o painel permanece local.

O painel Voz recebe uma amostra WAV própria ou autorizada de até 12 MB, registra consentimento e permite apagar a amostra. O modelo de síntese depende da instalação e aprovação do teste local do Pocket TTS; não houve teste de qualidade da voz real.

## Validação e diagnóstico

```bash
npm test
# Com o painel ligado em outro terminal, executar diagnóstico não destrutivo:
npm run verify
# Opcional: gravação de teste em português para validar Whisper
npm run verify -- /caminho/gravacao.wav
```

O diagnóstico consulta os serviços configurados sem disparar WhatsApp, cobrar valores ou criar pedidos. O relatório distingue OK, FALHA e PENDENTE; não considera credenciais configuradas como prova de funcionamento. O código de saída é 2 se qualquer verificação estiver pendente ou falhar. O teste de painel em Chromium é opcional, separado: `python scripts/panel-test.py` requer Playwright e Chromium instalados. Os testes automatizados usam dados fictícios e simuladores de API quando explicitamente anotados.

A homologação real continua exigindo Android/Termux, pesos e motores instalados, QR de número de teste, Shopify e Mercado Pago de teste, pesquisa acessível e voz autorizada. Nenhum resultado simulado comprova funcionamento ponta a ponta com serviços reais. Não ative atendimento comercial antes dessa homologação.

## Fontes e evidências
Veja [COMPONENTES.md](COMPONENTES.md) para a distinção entre projetos publicados, relatos de execução Android e validação da integração Aruna.
