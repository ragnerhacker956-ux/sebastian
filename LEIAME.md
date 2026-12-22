# Bot de WhatsApp com assinaturas

1. Instale o Node.js 22 ou mais recente.
2. Na pasta: `npm install`
3. Linux/Mac: `ADMIN_KEY=uma-chave-bem-longa npm start`
   Windows PowerShell: `$env:ADMIN_KEY="uma-chave-bem-longa"; npm start`
4. Abra http://localhost:3000, crie uma conta, ative-a em "Administrador" e ligue o WhatsApp com o QR.

Notas
- A ligação usa a biblioteca Baileys, que não é autorizada pelo WhatsApp: há risco de banimento. Teste com um número secundário.
- A pasta `dados/` dá acesso aos WhatsApp dos clientes. Proteja-a e nunca a partilhe.
- Online, use HTTPS e defina NODE_ENV=production. Atrás de um proxy, configure `app.set('trust proxy', 1)`.
