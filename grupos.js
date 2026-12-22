import { comandos, menu, CHARADAS, QUIZ, normStr, registarDenuncia } from './comandos.js'
import { randomInt } from 'node:crypto'

const padrao = {
  despedida: '', palavras: '', ligado: false, antilink: false, antispam: false,
  antiburla: true, apagarBurla: true,
  autolike: false, likeEmoji: '👍', likeGrupo: '',
  boasVindas: 'Bem-vindo(a) {nome} ao grupo {grupo}! 🎉',
  regras: 'Respeito entre todos. Sem spam nem burlas.'
}
export const config = user => ({ ...padrao, ...user.grupo })
const tag = id => '@' + id.split('@')[0]
const soDigitos = s => String(s || '').split('@')[0].replace(/\D/g, '')
const meta = (sock, id) => sock.groupMetadata(id)
const eAdmin = (g, ...ids) => g.participants.some(p => p.admin && [p.id, p.phoneNumber, p.lid].some(x => x && ids.includes(x)))
const flood = new Map()
const avisoFlood = new Map()
const jogosAtivos = new Map()

const PADROES_BURLA = [
  { rx: /(codigo|c[oó]digo|pin|otp).{0,25}(6 d[ií]gitos|whatsapp|sms|receb|chegou|verifica)/i, motivo: 'Tentativa de roubar código de verificação' },
  { rx: /(dobr[ae]r?|multiplic).{0,20}(dinheiro|kwanza|aoa|valor|saldo|pix)/i, motivo: 'Promessa de dobrar dinheiro' },
  { rx: /(ganho|lucro|retorno|investimento)\s+(100%?\s*)?garantid/i, motivo: 'Promessa de lucro garantido' },
  { rx: /(pix|transfer[eê]ncia)\s+premiad/i, motivo: 'Possível burla de transferência premiada' },
  { rx: /(conta\s+(foi\s+)?bloquead|atualize\s+seus\s+dados|ganhou\s+um\s+iphone|ganhaste\s+um\s+pr[eé]mio)/i, motivo: 'Possível phishing / falso prémio' }
]

function detetarBurla(texto) {
  if (!texto) return null
  for (const p of PADROES_BURLA) {
    if (p.rx.test(texto)) return p.motivo
  }
  return null
}

function naBlacklist(user, ...ids) {
  const bl = user.blacklist || []
  if (!bl.length) return false
  const nums = ids.map(soDigitos).filter(Boolean)
  return bl.some(item => nums.includes(soDigitos(item.numero)))
}

export async function entradas(sock, user, { id, participants, action }) {
  const c = config(user)
  if (action === 'add' && c.ligado) {
    for (const p of participants) {
      if (naBlacklist(user, p.id, p.phoneNumber)) {
        await sock.sendMessage(id, {
          text: `🚨 *ALERTA DE SEGURANÇA*\nO número ${tag(p.id)} está na lista de denúncias de burla deste bot. Cuidado com transferências e pedidos de código!`,
          mentions: [p.id]
        })
      }
    }
  }
  const modelo = action === 'add' ? c.boasVindas : action === 'remove' ? c.despedida : ''
  if (!c.ligado || !modelo) return
  const g = await meta(sock, id)
  for (const p of participants) {
    const text = modelo.replaceAll('{nome}', tag(p.id)).replaceAll('{grupo}', g.subject)
    const foto = await sock.profilePictureUrl(p.phoneNumber || p.id, 'image').catch(() => null)
    await sock.sendMessage(id, { image: { url: foto || 'public/logo.jpg' }, caption: text, mentions: [p.id] })
  }
}

export async function mencionarInativosGrupo(sock, user, groupId, gMeta) {
  const g = gMeta || await meta(sock, groupId)
  const pontos = (user.pontos ||= {})[groupId] || {}
  const membros = g.participants.filter(p => !p.id.endsWith('@broadcast'))
  if (!membros.length) return { grupo: g.subject, mencionados: 0 }
  let inativos = membros.filter(p => !pontos[p.id])
  let titulo = 'Membros que ainda não conversaram'
  if (!inativos.length) {
    inativos = [...membros].sort((a, b) => (pontos[a.id] || 0) - (pontos[b.id] || 0)).slice(0, Math.min(10, membros.length))
    titulo = 'Membros menos ativos do grupo'
  }
  const lista = inativos.slice(0, 50)
  const texto = `📣 *${titulo}*\n\n${lista.map(p => tag(p.id)).join(' ')}\n\nBora participar da conversa! 💬`
  await sock.sendMessage(groupId, { text: texto, mentions: lista.map(p => p.id) })
  return { grupo: g.subject, mencionados: lista.length }
}

export async function iniciarJogoGrupo(sock, user, groupId, tipo = 'quiz', gMeta) {
  const g = gMeta || await meta(sock, groupId)
  const t = ['quiz', 'charada', 'sorteio'].includes(tipo) ? tipo : 'quiz'
  if (t === 'sorteio') {
    const sorted = g.participants[randomInt(g.participants.length)]
    await sock.sendMessage(groupId, {
      text: `🎉 *Sorteio do grupo!*\nO vencedor foi ${tag(sorted.id)}! 🏆`,
      mentions: [sorted.id]
    })
    return { grupo: g.subject, tipo: 'sorteio' }
  }
  const item = t === 'charada' ? CHARADAS[randomInt(CHARADAS.length)] : QUIZ[randomInt(QUIZ.length)]
  jogosAtivos.set(groupId, { tipo: t, pergunta: item.p, resposta: item.r, alt: item.alt || [], ex: item.ex, criadoEm: Date.now() })
  const cabecalho = t === 'charada' ? '🧩 *JOGO: CHARADA*' : '🎯 *JOGO: QUIZ RÁPIDO*'
  await sock.sendMessage(groupId, {
    text: `${cabecalho}\n\n${item.p}\n\nQuem acertar primeiro ganha *+10 pontos* no ranking! 🏆`
  })
  return { grupo: g.subject, tipo: t, pergunta: item.p }
}

const ajudaGrupo = `*Comandos de grupo*
!denunciar [motivo] (responda a msg)
!loja | !regras | !ranking | !admins | !sorteio
*Só administradores*
!inativos | !todos aviso | !anuncio texto
!like on 👍 | !like off
!jogo quiz | charada | sorteio
!fechar | !abrir | !add num | !remover @p
!advertir @p motivo | !perdoar @p
!apagar | !fixar | !link | !info`

const CMDS_GRUPO = new Set([
  '!advertir', '!perdoar', '!apagar', '!fixar', '!todos', '!anuncio',
  '!fechar', '!abrir', '!add', '!remover', '!promover', '!rebaixar',
  '!regras', '!definirregras', '!resetranking', '!link', '!info',
  '!sorteio', '!admins', '!inativos', '!like', '!jogo', '!denunciar', '!burla'
])

export async function mensagemGrupo(sock, user, m, texto) {
  const c = config(user)
  const id = m.key.remoteJid
  const autor = m.key.participant || id
  const [cmd, ...resto] = (texto || '').split(/\s+/)
  const comando = cmd.toLowerCase()
  const arg = resto.join(' ').trim()
  const responder = (text, extra) => sock.sendMessage(id, { text, ...extra })

  if (c.autolike && !m.key.fromMe && (!c.likeGrupo || c.likeGrupo === id)) {
    sock.sendMessage(id, { react: { text: c.likeEmoji || '👍', key: m.key } }).catch(() => {})
  }

  if (!c.ligado) return
  const pontos = ((user.pontos ||= {})[id] ||= {})
  pontos[autor] = (pontos[autor] || 0) + 1

  // Denúncia de burla aberta a qualquer membro do grupo
  if (comando === '!denunciar' || comando === '!burla') {
    const g = await meta(sock, id)
    const ctx = m.message?.extendedTextMessage?.contextInfo
    const citada = ctx?.quotedMessage
    const textoCitado = citada?.conversation || citada?.extendedTextMessage?.text || citada?.imageMessage?.caption || ''
    const suspeito = ctx?.participant || ctx?.mentionedJid?.[0] || resto[0] || 'desconhecido'
    if (!ctx?.stanzaId && !ctx?.mentionedJid?.[0] && !arg) {
      return responder('🛡️ Para denunciar uma burla, *responda à mensagem suspeita* com `!denunciar motivo` ou use `!denunciar @pessoa motivo`.')
    }
    const den = registarDenuncia(user, {
      origem: 'grupo',
      grupo: g.subject,
      autor,
      suspeito: soDigitos(suspeito) || suspeito,
      texto: textoCitado || arg,
      motivo: arg || 'Denúncia de burla no grupo'
    })
    const adms = g.participants.filter(p => p.admin).map(p => p.id)
    return responder(
      `🚨 *DENÚNCIA DE BURLA #${den.id}*\n` +
      `Suspeito: ${String(suspeito).includes('@') ? tag(suspeito) : den.suspeito}\n` +
      `Motivo: ${den.motivo}\n\n` +
      `Atenção administradores: ${adms.map(tag).join(' ')}\n` +
      `⚠️ *Dica:* nunca envie dinheiro nem códigos SMS. Para denúncia oficial, abra o perfil → *Denunciar*.`,
      { mentions: [...adms, ...(String(suspeito).includes('@') ? [suspeito] : [])] }
    )
  }

  // Verifica se há jogo ativo
  const jogo = jogosAtivos.get(id)
  if (jogo && texto && !m.key.fromMe && !texto.startsWith('!')) {
    if (Date.now() - jogo.criadoEm > 3600000) {
      jogosAtivos.delete(id)
    } else {
      const nTxt = normStr(texto)
      const acertou = nTxt.includes(normStr(jogo.resposta)) || jogo.alt.some(a => nTxt.includes(normStr(a)))
      if (acertou) {
        jogosAtivos.delete(id)
        pontos[autor] = (pontos[autor] || 0) + 10
        await sock.sendMessage(id, { react: { text: '🎉', key: m.key } }).catch(() => {})
        await responder(`🏆 ${tag(autor)} acertou primeiro!\nResposta: *${jogo.ex}*\n+10 pontos no ranking!`, { mentions: [autor] })
        return
      }
    }
  }

  // Deteção automática de burla / lista negra
  const motivoBurla = c.antiburla && !m.key.fromMe ? detetarBurla(texto) : null
  const emListaNegra = !m.key.fromMe && naBlacklist(user, autor, m.key.participantAlt)

  if (comando === '!menu') return responder(menu + '\n\n' + ajudaGrupo)
  if (comando === '!ranking') {
    const top = Object.entries(pontos).sort((a, b) => b[1] - a[1]).slice(0, 10)
    return responder('🏆 *Mais ativos*\n' + (top.map(([p, n], i) => `${i + 1}. ${tag(p)}: ${n}`).join('\n') || 'Sem dados.'), { mentions: top.map(t => t[0]) })
  }
  if (comando === '!regras') return responder(c.regras)

  const proibida = texto && c.palavras.split(',').map(p => p.trim().toLowerCase()).filter(Boolean).some(p => texto.toLowerCase().includes(p))
  const temLink = texto && (proibida || c.antilink && /(https?:\/\/|www\.|chat\.whatsapp\.com|wa\.me\/)/i.test(texto))

  let spam = false
  if (c.antispam && !m.key.fromMe) {
    const k = `${id}:${autor}`, agora = Date.now()
    const lista = (flood.get(k) || []).filter(t => agora - t < 5000)
    lista.push(agora)
    flood.set(k, lista)
    if (lista.length >= 5) spam = true
  }

  const ehGrupoCmd = CMDS_GRUPO.has(comando)
  if (!motivoBurla && !emListaNegra && !temLink && !spam && !ehGrupoCmd && texto && await comandos(sock, user, m, texto)) return
  if (!motivoBurla && !emListaNegra && !temLink && !spam && !ehGrupoCmd) return

  const g = await meta(sock, id)
  const admin = m.key.fromMe || eAdmin(g, m.key.participant, m.key.participantAlt)

  if ((motivoBurla || emListaNegra) && !admin) {
    const motivo = emListaNegra ? 'Remetente na lista de burlas confirmadas' : motivoBurla
    const den = registarDenuncia(user, {
      origem: 'auto',
      grupo: g.subject,
      autor: 'bot',
      suspeito: soDigitos(m.key.participantAlt || autor),
      texto,
      motivo
    })
    if (c.apagarBurla) await sock.sendMessage(id, { delete: m.key }).catch(() => {})
    await responder(
      `🚨 *ALERTA ANTI-BURLA (#${den.id})*\n` +
      `Mensagem de ${tag(autor)} sinalizada.\n` +
      `Motivo: *${motivo}*\n\n` +
      `Não transfira dinheiro nem partilhe códigos SMS.`,
      { mentions: [autor] }
    )
    return
  }

  if (temLink) {
    if (!admin) await sock.sendMessage(id, { delete: m.key })
    return
  }
  if (spam) {
    if (!admin) {
      await sock.sendMessage(id, { delete: m.key }).catch(() => {})
      const k = `${id}:${autor}`
      if (Date.now() - (avisoFlood.get(k) || 0) > 10000) {
        avisoFlood.set(k, Date.now())
        await responder(`⚠️ ${tag(autor)}, evite enviar spam!`, { mentions: [autor] })
      }
    }
    return
  }
  if (comando === '!admins') {
    const adm = g.participants.filter(p => p.admin).map(p => p.id)
    return responder('👑 *Administradores*\n' + adm.map(tag).join('\n'), { mentions: adm })
  }
  if (comando === '!sorteio') return iniciarJogoGrupo(sock, user, id, 'sorteio', g)
  if (!admin) return responder('Este comando é só para administradores.')
  if (comando === '!inativos') return mencionarInativosGrupo(sock, user, id, g)
  if (comando === '!jogo') {
    const tipo = ['quiz', 'charada', 'sorteio'].includes(arg.toLowerCase()) ? arg.toLowerCase() : 'quiz'
    return iniciarJogoGrupo(sock, user, id, tipo, g)
  }
  if (comando === '!like') {
    const op = (resto[0] || '').toLowerCase()
    if (op === 'off' || op === 'desligar' || op === 'nao' || op === 'não') {
      user.grupo = { ...config(user), autolike: false }
      return responder('👎 Auto-like desativado.')
    }
    const emoji = resto[1] || (op && op !== 'on' && op !== 'ligar' ? resto[0] : c.likeEmoji || '👍')
    user.grupo = { ...config(user), autolike: true, likeEmoji: emoji.slice(0, 8), likeGrupo: id }
    return responder(`${emoji} Auto-like ativado neste grupo!`)
  }
  if (comando === '!todos') {
    const ids = g.participants.map(p => p.id)
    return responder(`${arg || 'Atenção, pessoal!'}\n\n${ids.map(tag).join(' ')}`, { mentions: ids })
  }
  if (comando === '!anuncio') {
    if (!arg) return responder('Exemplo: !anuncio Reunião hoje às 20h')
    const ids = g.participants.map(p => p.id)
    return responder(`📢 *AVISO OFICIAL*\n\n${arg}\n\n${ids.map(tag).join(' ')}`, { mentions: ids })
  }
  if (comando === '!fechar') return sock.groupSettingUpdate(id, 'announcement')
  if (comando === '!abrir') return sock.groupSettingUpdate(id, 'not_announcement')
  if (comando === '!link') return responder('https://chat.whatsapp.com/' + await sock.groupInviteCode(id))
  if (comando === '!info') return responder(`*${g.subject}*\nMembros: ${g.participants.length}\nAdmins: ${g.participants.filter(p => p.admin).length}`)
  if (comando === '!definirregras') {
    if (!arg) return responder('Exemplo: !definirregras Respeito e sem spam.')
    user.grupo = { ...config(user), regras: arg.slice(0, 2000) }
    return responder('✅ Regras atualizadas!')
  }
  if (comando === '!resetranking') {
    if (user.pontos) delete user.pontos[id]
    return responder('✅ Ranking zerado!')
  }
  if (comando === '!add') {
    const num = arg.replace(/\D/g, '')
    if (num.length < 8) return responder('Exemplo: !add 244923456789')
    await sock.groupParticipantsUpdate(id, [num + '@s.whatsapp.net'], 'add')
    return responder(`✅ Adição enviada para +${num}.`)
  }
  const ctx = m.message?.extendedTextMessage?.contextInfo
  if (comando === '!apagar') {
    if (ctx?.stanzaId) await sock.sendMessage(id, { delete: { remoteJid: id, id: ctx.stanzaId, participant: ctx.participant, fromMe: false } })
    return
  }
  if (comando === '!fixar') {
    if (!ctx?.stanzaId) return responder('Responda à mensagem que deseja fixar.')
    await sock.sendMessage(id, {
      pin: { remoteJid: id, id: ctx.stanzaId, participant: ctx.participant, fromMe: false },
      type: 1,
      time: 604800
    })
    return responder('📌 Mensagem fixada por 7 dias!')
  }
  if (comando === '!advertir' || comando === '!perdoar') {
    const p = ctx?.mentionedJid?.[0]
    if (!p) return responder('Mencione a pessoa. Ex: !advertir @pessoa motivo')
    const avisos = ((user.avisos ||= {})[id] ||= {})
    avisos[p] = comando === '!perdoar' ? 0 : (avisos[p] || 0) + 1
    const motivo = comando === '!advertir' ? arg.replace(/@\d+/g, '').trim() : ''
    await responder(`⚠️ ${tag(p)}: ${avisos[p]}/3 advertências${motivo ? `\nMotivo: ${motivo}` : ''}`, { mentions: [p] })
    if (avisos[p] >= 3) { avisos[p] = 0; await sock.groupParticipantsUpdate(id, [p], 'remove') }
    return
  }
  const acao = { '!remover': 'remove', '!promover': 'promote', '!rebaixar': 'demote' }[comando]
  const alvos = ctx?.mentionedJid || []
  if (alvos.length) await sock.groupParticipantsUpdate(id, alvos, acao)
}
