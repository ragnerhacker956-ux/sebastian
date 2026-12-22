import makeWASocket, { useMultiFileAuthState, fetchLatestBaileysVersion, DisconnectReason } from 'baileys'
import { entradas, mensagemGrupo, config as configGrupo, mencionarInativosGrupo, iniciarJogoGrupo } from './grupos.js'
import { comandos, menu, resolverNumero, LISTA_COMANDOS, normStr } from './comandos.js'
import QRCode from 'qrcode'
import pino from 'pino'
import { rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'

const bots = new Map() // id do cliente -> { sock, qr, codigo, estado, pedidoCodigo }
const erros = new Map() // id do cliente -> última mensagem de erro de ligação
export const estado = id => {
  const b = bots.get(id)
  return {
    estado: b?.estado || 'desligado',
    qr: b?.qr || null,
    codigo: b?.codigo || null,
    erroLigacao: erros.get(id) || null
  }
}
// acesso gratuito por agora: mude GRATIS para false para voltar a cobrar
export const GRATIS = true
export const ativo = u => !u.bloqueado && (GRATIS || u.ate > Date.now())
const pasta = id => `dados/sessoes/${id}`
export const temSessao = id => existsSync(`${pasta(id)}/creds.json`)
const formatarCodigo = c => c && c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c

export async function ligar(user, numero = '') {
  if (bots.has(user.id)) return
  if (user.pausado) return
  const tel = String(numero || '').replace(/\D/g, '')
  erros.delete(user.id)
  const bot = { estado: tel ? 'a gerar código' : 'a ligar', qr: null, codigo: null, pedidoCodigo: false, cancelado: false }
  bots.set(user.id, bot)
  try {
    const { state, saveCreds } = await useMultiFileAuthState(pasta(user.id))
    const { version } = await fetchLatestBaileysVersion()
    if (bots.get(user.id) !== bot) return
    const sock = bot.sock = makeWASocket({ version, auth: state, logger: pino({ level: 'silent' }) })
    sock.ev.on('creds.update', saveCreds)
    sock.ev.on('connection.update', async ({ connection, qr, lastDisconnect }) => {
      if (bots.get(user.id) !== bot || bot.cancelado) return
      if (qr) {
        if (tel && !state.creds.registered) {
          if (bot.pedidoCodigo) return
          bot.pedidoCodigo = true
          bot.qr = null
          bot.estado = 'a gerar código'
          try {
            const raw = await sock.requestPairingCode(tel)
            if (bots.get(user.id) !== bot || bot.cancelado) return
            bot.codigo = formatarCodigo(raw)
            bot.estado = 'aguarda código'
          } catch (e) {
            console.error('Erro ao gerar código de ligação:', e)
            bot.cancelado = true
            erros.set(user.id, 'Não foi possível gerar o código. Confirme o número com código do país e tente de novo.')
            bots.delete(user.id)
            sock.end?.(new Error('Falha ao gerar código'))
          }
        } else {
          bot.codigo = null
          bot.qr = await QRCode.toDataURL(qr)
          bot.estado = 'aguarda QR'
        }
      }
      if (connection === 'open') { bot.qr = null; bot.codigo = null; erros.delete(user.id); bot.estado = 'ligado' }
      if (connection === 'close') {
        bots.delete(user.id)
        if (bot.cancelado) return
        const codigo = lastDisconnect?.error?.output?.statusCode
        if (codigo === DisconnectReason.loggedOut) await rm(pasta(user.id), { recursive: true, force: true })
        else if (ativo(user) && !user.pausado && (state.creds.registered || state.creds.me || codigo === DisconnectReason.restartRequired))
          setTimeout(() => { if (!bot.cancelado && !user.pausado) ligar(user) }, 5000)
      }
    })
    const ultimoAusencia = new Map()
    const extrairTexto = m => (m.message?.conversation || m.message?.extendedTextMessage?.text || m.message?.imageMessage?.caption || m.message?.videoMessage?.caption || '').trim()
    const horaAtual = () => {
      const partes = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Luanda', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())
      const [h, mi] = partes.split(':').map(Number)
      return h * 60 + mi
    }
    const emAusencia = a => {
      if (!a?.ligado || !a?.mensagem) return false
      if (!/^\d{2}:\d{2}$/.test(a.inicio || '') || !/^\d{2}:\d{2}$/.test(a.fim || '')) return true
      const [ih, im] = a.inicio.split(':').map(Number), [fh, fm] = a.fim.split(':').map(Number)
      const ini = ih * 60 + im, fim = fh * 60 + fm, agora = horaAtual()
      return ini <= fim ? (agora >= ini && agora < fim) : (agora >= ini || agora < fim)
    }

    sock.ev.on('group-participants.update', e => { if (ativo(user) && !user.pausado) entradas(sock, user, e).catch(console.error) })
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify' || !ativo(user) || user.pausado) return
      for (const m of messages) {
        const de = m.key.remoteJid || ''
        const stats = (user.stats ||= { mensagens: 0, comandos: 0 })
        if (de.endsWith('@g.us')) {
          stats.mensagens++
          const t = extrairTexto(m)
          await mensagemGrupo(sock, user, m, t).catch(console.error)
          continue
        }
        // ignora mensagens próprias, estados e canais
        if (m.key.fromMe || !/@(s\.whatsapp\.net|lid)$/.test(de)) continue
        const texto = extrairTexto(m)
        if (!texto) continue
        stats.mensagens++
        const cmdResolvido = texto.startsWith('!') ? texto : resolverNumero(texto)
        if (cmdResolvido && await comandos(sock, user, m, cmdResolvido).catch(console.error)) continue
        const baixo = texto.toLowerCase()
        const gatilho = (user.gatilhos || []).find(g => g.palavra && baixo.includes(g.palavra.toLowerCase()))
        if (gatilho) {
          await sock.sendMessage(de, { text: gatilho.resposta }, { quoted: m }).catch(console.error)
          continue
        }
        if (emAusencia(user.ausencia)) {
          const ka = `${user.id}:${de}`
          if (Date.now() - (ultimoAusencia.get(ka) || 0) > 1800000) {
            ultimoAusencia.set(ka, Date.now())
            await sock.sendMessage(de, { text: user.ausencia.mensagem }).catch(console.error)
          }
          continue
        }
        const extras = (user.opcoes || [])
          .filter(o => o.titulo && !/^(Ferramentas|Organização|Imagem e Figurinhas|Diversão e Jogos|Grupos e Administração|Sistema e Ajuda)/i.test(o.titulo))
        const n = Number(texto)
        if (Number.isInteger(n) && n > LISTA_COMANDOS.length) {
          const opcao = extras[n - LISTA_COMANDOS.length - 1]
          if (opcao) { await sock.sendMessage(de, { text: opcao.resposta }).catch(console.error); continue }
        }
        const listaExtras = extras.map((o, i) => `${LISTA_COMANDOS.length + i + 1}. *${o.titulo}*`)
        const menuFinal = `${menu}` +
          (user.saudacao && !user.saudacao.includes('Envie o *número*') && !user.saudacao.includes('CYBER-FORCE') ? `\n\n${user.saudacao}` : '') +
          (listaExtras.length ? `\n\n┌─ *ATENDIMENTO*\n${listaExtras.map(l => '│ ' + l).join('\n')}\n└──────────────────────` : '')
        await sock.sendMessage(de, { text: menuFinal }).catch(console.error)
      }
    })
  } catch (e) {
    console.error(e)
    erros.set(user.id, 'Não foi possível ligar ao WhatsApp agora. Tente de novo.')
    bots.delete(user.id)
  }
}

export async function pausar(id) {
  const b = bots.get(id)
  if (b) b.cancelado = true
  bots.delete(id)
  erros.delete(id)
  b?.sock?.end?.()
}

export async function desligar(id) {
  const b = bots.get(id)
  if (b) b.cancelado = true
  bots.delete(id)
  erros.delete(id)
  await b?.sock?.logout().catch(() => {})
  b?.sock?.end?.()
  await rm(pasta(id), { recursive: true, force: true })
}

function getSockConectado(id) {
  const b = bots.get(id)
  if (!b?.sock || b.estado !== 'ligado') return null
  return b.sock
}

export async function listarGrupos(userId) {
  const sock = getSockConectado(userId)
  if (!sock) return { conectado: false, grupos: [] }
  const todos = await sock.groupFetchAllParticipating()
  const grupos = Object.values(todos)
    .map(g => ({ id: g.id, nome: g.subject || 'Sem nome', membros: g.participants?.length || 0 }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt'))
  return { conectado: true, grupos }
}

async function resolverAlvos(sock, alvo) {
  const todos = Object.values(await sock.groupFetchAllParticipating())
  if (!alvo) return todos
  const q = normStr(alvo)
  const exato = todos.filter(g => g.id === alvo)
  if (exato.length) return exato
  return todos.filter(g => normStr(g.subject || '').includes(q))
}

export async function mencionarInativos(user, alvo = '') {
  const sock = getSockConectado(user.id)
  if (!sock) throw new Error('Ligue o WhatsApp primeiro para executar esta ação.')
  const grupos = await resolverAlvos(sock, alvo)
  if (!grupos.length) throw new Error(alvo ? `Grupo "${alvo}" não encontrado.` : 'O bot não está em nenhum grupo.')
  const res = []
  for (const g of grupos) {
    res.push(await mencionarInativosGrupo(sock, user, g.id, g))
  }
  const total = res.reduce((s, r) => s + r.mencionados, 0)
  return { ok: true, mensagem: `Mencionados ${total} membro(s) inativo(s) em ${res.length} grupo(s): ${res.map(r => r.grupo).join(', ')}.`, detalhes: res }
}

export async function iniciarJogo(user, tipo = 'quiz', alvo = '') {
  const sock = getSockConectado(user.id)
  if (!sock) throw new Error('Ligue o WhatsApp primeiro para criar um jogo.')
  const grupos = await resolverAlvos(sock, alvo)
  if (!grupos.length) throw new Error(alvo ? `Grupo "${alvo}" não encontrado.` : 'O bot não está em nenhum grupo.')
  const res = []
  for (const g of grupos) {
    res.push(await iniciarJogoGrupo(sock, user, g.id, tipo, g))
  }
  return { ok: true, mensagem: `Jogo "${tipo}" lançado em ${res.length} grupo(s): ${res.map(r => r.grupo).join(', ')}.`, detalhes: res }
}

export async function configurarLike(user, ligado, emoji = '👍', alvo = '') {
  const atual = configGrupo(user)
  let likeGrupo = ''
  let nomeGrupo = 'todos os grupos'
  if (alvo) {
    const sock = getSockConectado(user.id)
    if (sock) {
      const encontrados = await resolverAlvos(sock, alvo)
      if (!encontrados.length) throw new Error(`Grupo "${alvo}" não encontrado.`)
      likeGrupo = encontrados[0].id
      nomeGrupo = encontrados[0].subject
    } else if (alvo.endsWith('@g.us')) {
      likeGrupo = alvo
      nomeGrupo = 'grupo selecionado'
    }
  }
  const limpo = String(emoji || '👍').trim().slice(0, 8) || '👍'
  user.grupo = { ...atual, autolike: !!ligado, likeEmoji: limpo, likeGrupo }
  return {
    ok: true,
    grupo: user.grupo,
    mensagem: ligado ? `Auto-like (${limpo}) ativado em ${nomeGrupo}!` : 'Auto-like desativado.'
  }
}

export async function executarInstrucao(user, texto) {
  const t = String(texto || '').trim()
  if (!t) throw new Error('Escreva uma instrução para o bot.')
  const nt = normStr(t)
  const extrairGrupo = () => {
    const m = /(?:no grupo|grupo|no chat)\s+["']?([^"',.;!?]+)["']?/i.exec(t)
    return m ? m[1].trim() : ''
  }
  const grupoAlvo = extrairGrupo()

  if (/(inativ|sumid|nao.*fal|quiet|parado|silenc)/.test(nt)) {
    return mencionarInativos(user, grupoAlvo)
  }
  if (/(like|curt|reag|reac)/.test(nt)) {
    const desligarLike = /(deslig|desativ|parar|tirar|sem |off)/.test(nt)
    const em = /[\p{Extended_Pictographic}]/u.exec(t)?.[0] || configGrupo(user).likeEmoji || '👍'
    return configurarLike(user, !desligarLike, em, grupoAlvo)
  }
  if (/(jogo|quiz|charada|sorteio|brincadeira)/.test(nt)) {
    const tipo = /charada/.test(nt) ? 'charada' : /sorteio/.test(nt) ? 'sorteio' : 'quiz'
    return iniciarJogo(user, tipo, grupoAlvo)
  }
  throw new Error('Não entendi a instrução. Tente: "menciona inativos", "coloca likes ❤️" ou "cria um quiz no grupo Nome".')
}

