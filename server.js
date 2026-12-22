import express from 'express'
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { config } from './grupos.js'
import { ligar, pausar, desligar, estado, ativo, GRATIS, temSessao, listarGrupos, mencionarInativos, iniciarJogo, configurarLike, executarInstrucao } from './bot.js'
import { CATALOGO, MENU_PADRAO, menu as menuTexto } from './comandos.js'

const clonarMenu = () => ({ saudacao: MENU_PADRAO.saudacao, opcoes: MENU_PADRAO.opcoes.map(o => ({ ...o })) })

const ADMIN_RAW = (process.env.ADMIN_KEY || '').trim()
// a chave é opcional: sem ela (ou se for muito curta), o painel de administrador fica desativado
const ADMIN = ADMIN_RAW.length >= 12 ? ADMIN_RAW : null
if (ADMIN_RAW && !ADMIN) console.warn('ADMIN_KEY ignorada: precisa de 12 ou mais caracteres')
mkdirSync('dados/sessoes', { recursive: true })
const FICH = 'dados/users.json'
let users = []
if (existsSync(FICH)) {
  try {
    const parsed = JSON.parse(readFileSync(FICH, 'utf8') || '[]')
    users = Array.isArray(parsed) ? parsed : []
  } catch (e) {
    console.warn('dados/users.json inválido, a iniciar vazio:', e.message)
    users = []
  }
}
for (const u of users) {
  if (Array.isArray(u.opcoes) && u.opcoes.some(o => /^Ferramentas \(inclui/i.test(o?.titulo || ''))) {
    u.opcoes = u.opcoes.filter(o => !/^(Ferramentas|Organização|Imagem e Figurinhas|Diversão e Jogos|Grupos e Administração|Sistema e Ajuda)/i.test(o?.titulo || ''))
    u.saudacao = MENU_PADRAO.saudacao
  }
}
const guardar = () => {
  try { writeFileSync(FICH, JSON.stringify(users, null, 2)) }
  catch (e) { console.error('Erro ao gravar dados/users.json:', e.message) }
}
const sessoes = new Map()
const hash = (senha, sal) => scryptSync(senha, sal, 64)
const igual = (a, b) => a.length === b.length && timingSafeEqual(a, b)

const app = express()
app.set('trust proxy', 1)
app.get('/api/config', (req, res) => res.json({ admin: !!ADMIN }))
app.use(express.json({ limit: '20kb' }), express.static('public'))

const tentativas = new Map()
const limite = (req, res, next) => {
  const agora = Date.now()
  const lista = (tentativas.get(req.ip) || []).filter(t => agora - t < 600000)
  if (lista.length >= 20) return res.status(429).json({ erro: 'Muitas tentativas. Aguarde 10 minutos.' })
  tentativas.set(req.ip, [...lista, agora]); next()
}
const entrar = (req, res, u) => {
  const t = randomBytes(32).toString('hex')
  sessoes.set(t, u.id)
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim()
  const https = req.secure || proto === 'https'
  res.cookie('s', t, { httpOnly: true, sameSite: https ? 'none' : 'lax', secure: https })
  res.json({ ok: true })
}
app.post('/api/registar', limite, (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase(), senha = String(req.body.senha || '')
  if (!email.includes('@') || senha.length < 8) return res.status(400).json({ erro: 'Email válido e senha com 8+ caracteres.' })
  if (users.some(u => u.email === email)) return res.status(400).json({ erro: 'Este email já está registado.' })
  const sal = randomBytes(16).toString('hex')
  const u = { id: randomUUID(), email, sal, senha: hash(senha, sal).toString('hex'), ate: 0, ...clonarMenu() }
  users.push(u); guardar(); entrar(req, res, u)
})
app.post('/api/entrar', limite, (req, res) => {
  const u = users.find(u => u.email === String(req.body.email || '').trim().toLowerCase())
  if (!u || !igual(hash(String(req.body.senha || ''), u.sal), Buffer.from(u.senha, 'hex')))
    return res.status(401).json({ erro: 'Email ou senha errados.' })
  entrar(req, res, u)
})

const auth = (req, res, next) => {
  const t = /(?:^|; )s=([a-f0-9]+)/.exec(req.headers.cookie || '')?.[1]
  req.user = users.find(u => u.id === sessoes.get(t))
  req.user ? next() : res.status(401).json({ erro: 'Entre na sua conta.' })
}
app.get('/api/eu', auth, (req, res) => {
  const u = req.user
  res.json({
    email: u.email, ate: u.ate, ativo: ativo(u), gratis: GRATIS,
    saudacao: u.saudacao, opcoes: u.opcoes, grupo: config(u),
    gatilhos: u.gatilhos || [],
    ausencia: u.ausencia || { ligado: false, inicio: '', fim: '', mensagem: '' },
    stats: u.stats || { mensagens: 0, comandos: 0 },
    produtos: u.produtos || [],
    pedidos: u.pedidos || [],
    lojaConfig: u.lojaConfig || { pagamento: '' },
    denuncias: u.denuncias || [],
    blacklist: u.blacklist || [],
    pausado: !!u.pausado,
    temSessao: temSessao(u.id),
    ...estado(u.id)
  })
})
app.get('/api/comandos', auth, (req, res) => res.json(CATALOGO))
app.get('/api/menu-padrao', auth, (req, res) => res.json(clonarMenu()))
app.get('/api/menu-texto', auth, (req, res) => res.json({ menu: menuTexto }))
app.post('/api/sair', (req, res) => {
  const t = /(?:^|; )s=([a-f0-9]+)/.exec(req.headers.cookie || '')?.[1]
  if (t) sessoes.delete(t)
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim()
  const https = req.secure || proto === 'https'
  res.clearCookie('s', { httpOnly: true, sameSite: https ? 'none' : 'lax', secure: https })
  res.json({ ok: true })
})
app.post('/api/menu', auth, (req, res) => {
  const { saudacao, opcoes } = req.body
  if (typeof saudacao !== 'string' || !Array.isArray(opcoes) || opcoes.length > 10) return res.status(400).json({ erro: 'Menu inválido (máximo 10 opções).' })
  req.user.saudacao = saudacao.slice(0, 500)
  req.user.opcoes = opcoes.map(o => ({ titulo: String(o.titulo).slice(0, 60), resposta: String(o.resposta).slice(0, 2500) }))
  guardar(); res.json({ ok: true })
})
app.post('/api/grupo', auth, (req, res) => {
  const { ligado, antilink, antispam, antiburla, apagarBurla, autolike, likeEmoji, likeGrupo, boasVindas, regras, despedida, palavras } = req.body || {}
  const prev = config(req.user)
  req.user.grupo = {
    ligado: ligado !== undefined ? !!ligado : prev.ligado,
    antilink: antilink !== undefined ? !!antilink : prev.antilink,
    antispam: antispam !== undefined ? !!antispam : prev.antispam,
    antiburla: antiburla !== undefined ? !!antiburla : prev.antiburla,
    apagarBurla: apagarBurla !== undefined ? !!apagarBurla : prev.apagarBurla,
    autolike: autolike !== undefined ? !!autolike : prev.autolike,
    likeEmoji: likeEmoji !== undefined ? (String(likeEmoji).slice(0, 8) || '👍') : prev.likeEmoji,
    likeGrupo: likeGrupo !== undefined ? String(likeGrupo).slice(0, 80) : prev.likeGrupo,
    boasVindas: String(boasVindas ?? prev.boasVindas).slice(0, 1000),
    regras: String(regras ?? prev.regras).slice(0, 2000),
    despedida: String(despedida ?? prev.despedida).slice(0, 1000),
    palavras: String(palavras ?? prev.palavras).slice(0, 1000)
  }
  guardar(); res.json({ ok: true })
})
app.post('/api/loja', auth, (req, res) => {
  const { pagamento, produtos } = req.body || {}
  if (pagamento !== undefined) {
    req.user.lojaConfig = { pagamento: String(pagamento || '').slice(0, 600) }
  }
  if (Array.isArray(produtos)) {
    if (produtos.length > 30) return res.status(400).json({ erro: 'Máximo de 30 produtos.' })
    req.user.produtos = produtos
      .map(p => ({
        id: String(p.id || randomUUID().slice(0, 8)),
        nome: String(p.nome || '').trim().slice(0, 80),
        preco: Math.max(0, Number(p.preco) || 0),
        moeda: String(p.moeda || 'AOA').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4) || 'AOA',
        desc: String(p.desc || '').trim().slice(0, 200),
        disponivel: p.disponivel !== false
      }))
      .filter(p => p.nome)
  }
  guardar(); res.json({ ok: true, produtos: req.user.produtos || [], lojaConfig: req.user.lojaConfig || { pagamento: '' } })
})
app.post('/api/pedidos/:id', auth, (req, res) => {
  const status = String(req.body?.status || '')
  if (!['pendente', 'pago', 'entregue', 'cancelado'].includes(status)) return res.status(400).json({ erro: 'Estado inválido.' })
  const ped = (req.user.pedidos || []).find(p => p.id === req.params.id)
  if (!ped) return res.status(404).json({ erro: 'Pedido não encontrado.' })
  ped.status = status
  guardar(); res.json({ ok: true, pedido: ped })
})
app.post('/api/blacklist', auth, (req, res) => {
  const { acao, numero, motivo } = req.body || {}
  const num = String(numero || '').replace(/\D/g, '')
  if (num.length < 8 || num.length > 16) return res.status(400).json({ erro: 'Número inválido (use código do país, ex: 2449...).' })
  const bl = (req.user.blacklist ||= [])
  if (acao === 'rem') {
    req.user.blacklist = bl.filter(x => x.numero !== num)
  } else {
    if (!bl.some(x => x.numero === num)) {
      if (bl.length >= 200) return res.status(400).json({ erro: 'Limite de 200 números.' })
      bl.unshift({ numero: num, motivo: String(motivo || 'Denúncia de burla').slice(0, 160), criadoEm: Date.now() })
    }
  }
  guardar(); res.json({ ok: true, blacklist: req.user.blacklist })
})
app.post('/api/denuncias/:id', auth, (req, res) => {
  const estadoDen = String(req.body?.estado || '')
  if (!['aberta', 'confirmada', 'resolvida'].includes(estadoDen)) return res.status(400).json({ erro: 'Estado inválido.' })
  const den = (req.user.denuncias || []).find(d => d.id === req.params.id)
  if (!den) return res.status(404).json({ erro: 'Denúncia não encontrada.' })
  den.estado = estadoDen
  if (estadoDen === 'confirmada' && req.body?.bloquear) {
    const num = String(den.suspeito || '').replace(/\D/g, '')
    if (num.length >= 8) {
      const bl = (req.user.blacklist ||= [])
      if (!bl.some(x => x.numero === num)) bl.unshift({ numero: num, motivo: den.motivo, criadoEm: Date.now() })
    }
  }
  guardar(); res.json({ ok: true, denuncia: den, blacklist: req.user.blacklist || [] })
})
app.delete('/api/denuncias', auth, (req, res) => {
  req.user.denuncias = (req.user.denuncias || []).filter(d => d.estado === 'aberta')
  guardar(); res.json({ ok: true, denuncias: req.user.denuncias })
})
app.get('/api/grupos-wa', auth, async (req, res) => {
  try { res.json(await listarGrupos(req.user.id)) }
  catch (e) { res.status(500).json({ erro: e.message || 'Erro ao carregar grupos.' }) }
})
app.post('/api/acao', auth, async (req, res) => {
  try {
    const { acao, grupo, tipo, ligado, emoji, instrucao } = req.body || {}
    let out
    if (acao === 'inativos') out = await mencionarInativos(req.user, grupo)
    else if (acao === 'jogo') out = await iniciarJogo(req.user, tipo, grupo)
    else if (acao === 'like') { out = await configurarLike(req.user, ligado, emoji, grupo); guardar() }
    else if (acao === 'instrucao') { out = await executarInstrucao(req.user, instrucao); guardar() }
    else return res.status(400).json({ erro: 'Ação inválida.' })
    res.json(out)
  } catch (e) {
    res.status(400).json({ erro: e.message || 'Não foi possível executar a ação.' })
  }
})
app.post('/api/automacao', auth, (req, res) => {
  const { gatilhos, ausencia } = req.body || {}
  if (Array.isArray(gatilhos)) {
    if (gatilhos.length > 20) return res.status(400).json({ erro: 'Máximo de 20 palavras-chave.' })
    req.user.gatilhos = gatilhos
      .map(g => ({ palavra: String(g.palavra || '').trim().slice(0, 60), resposta: String(g.resposta || '').trim().slice(0, 1000) }))
      .filter(g => g.palavra && g.resposta)
  }
  if (ausencia && typeof ausencia === 'object') {
    const validaHora = h => /^\d{2}:\d{2}$/.test(h || '') ? h : ''
    req.user.ausencia = {
      ligado: !!ausencia.ligado,
      inicio: validaHora(ausencia.inicio),
      fim: validaHora(ausencia.fim),
      mensagem: String(ausencia.mensagem || '').slice(0, 1000)
    }
  }
  guardar(); res.json({ ok: true })
})
app.post('/api/ligar', auth, (req, res) => {
  if (!ativo(req.user)) return res.status(403).json({ erro: 'A sua assinatura não está ativa.' })
  req.user.pausado = false
  guardar()
  const { modo, numero } = req.body || {}
  if (modo === 'codigo') {
    const tel = String(numero || '').replace(/\D/g, '')
    if (tel.length < 8 || tel.length > 15) return res.status(400).json({ erro: 'Indique o número completo com código do país (ex: 244923456789).' })
    ligar(req.user, tel)
  } else {
    ligar(req.user)
  }
  res.json({ ok: true })
})
app.post('/api/bot', auth, async (req, res) => {
  const desejado = req.body?.pausado !== undefined ? !!req.body.pausado : !req.user.pausado
  if (desejado) {
    req.user.pausado = true
    await pausar(req.user.id)
    guardar()
    return res.json({ ok: true, pausado: true, temSessao: temSessao(req.user.id), ...estado(req.user.id) })
  }
  if (!ativo(req.user)) return res.status(403).json({ erro: 'A sua assinatura não está ativa.' })
  req.user.pausado = false
  guardar()
  if (temSessao(req.user.id)) ligar(req.user)
  res.json({ ok: true, pausado: false, temSessao: temSessao(req.user.id), ...estado(req.user.id) })
})
app.post('/api/desligar', auth, async (req, res) => {
  req.user.pausado = false
  await desligar(req.user.id)
  guardar()
  res.json({ ok: true })
})

const admin = (req, res, next) =>
  ADMIN && igual(Buffer.from(req.headers['x-admin'] || ''), Buffer.from(ADMIN)) ? next() : res.status(401).json({ erro: 'Chave errada.' })
app.get('/api/admin', limite, admin, (req, res) => res.json(users.map(u => ({ id: u.id, email: u.email, ate: u.ate, bloqueado: !!u.bloqueado }))))
app.post('/api/admin/:id', admin, (req, res) => {
  const u = users.find(u => u.id === req.params.id)
  if (!u) return res.status(404).json({ erro: 'Cliente não encontrado.' })
  u.ate = req.body.dias > 0 ? Math.max(u.ate, Date.now()) + req.body.dias * 86400000 : 0
  u.bloqueado = !(req.body.dias > 0)
  if (u.bloqueado) desligar(u.id)
  guardar(); res.json({ ok: true })
})

process.on('unhandledRejection', err => console.error('Erro assíncrono não tratado:', err))
process.on('uncaughtException', err => console.error('Erro inesperado:', err))
setInterval(guardar, 30000) // grava notas, pontos e advertências
users.filter(u => ativo(u) && !u.pausado && existsSync(`dados/sessoes/${u.id}/creds.json`)).forEach(u => {
  Promise.resolve(ligar(u)).catch(e => console.error('Erro ao religar sessão:', e))
})
const iniciarServidor = (porta, jaTentouFallback = false) => {
  const server = app.listen(porta, '0.0.0.0')
  server.once('listening', () => console.log(`Aberto em http://0.0.0.0:${porta}`))
  server.once('error', err => {
    if (err?.code === 'EADDRINUSE' && porta !== 3000 && !jaTentouFallback) {
      console.warn(`Porta ${porta} ocupada; a iniciar na porta 3000...`)
      return iniciarServidor(3000, true)
    }
    console.error('Falha ao iniciar o servidor:', err)
    process.exit(1)
  })
}
const PORT = Number(process.env.PORT || 3000)
iniciarServidor(PORT)
