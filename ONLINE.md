# Pôr o bot online (servidor VPS com Ubuntu 24.04)
Precisa de um VPS ligado 24h e de um domínio a apontar (registo A) para o IP dele.

1. No seu PC (CMD), envie o zip: `scp bot-whatsapp.zip root@IP_DO_SERVIDOR:/root/`
2. Entre no servidor: `ssh root@IP_DO_SERVIDOR`
3. Instale:
```
apt update && apt install -y unzip curl caddy
curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
apt install -y nodejs
unzip bot-whatsapp.zip -d bot && cd bot && npm install && npm i -g pm2
```
4. Arranque (troque a chave):
```
ADMIN_KEY=SuaChaveLonga NODE_ENV=production pm2 start server.js --name bot
pm2 save && pm2 startup
```
5. Em `/etc/caddy/Caddyfile`, deixe só (com o seu domínio):
```
bot.seudominio.com {
  reverse_proxy localhost:3000
}
```
6. `systemctl restart caddy` e abra https://bot.seudominio.com

Faça cópias de segurança da pasta `dados/`.
