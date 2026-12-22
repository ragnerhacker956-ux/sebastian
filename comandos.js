import { downloadMediaMessage } from 'baileys'
import sharp from 'sharp'
import QRCode from 'qrcode'
import { randomInt, randomUUID } from 'node:crypto'

const ao = l => l[randomInt(l.length)]
const json = async url => (await fetch(url, { signal: AbortSignal.timeout(10000) })).json()
const ultimo = new Map()
const charadasAtivas = new Map()
let lembretes = 0

function calc(expr) {
  const t = expr.replace(/,/g, '.').match(/\d+(\.\d+)?|\S/g) || []
  let i = 0
  const fator = () => {
    const x = t[i++]
    if (x === '-') return -fator()
    if (x === '(') { const v = soma(); if (t[i++] !== ')') return NaN; return v }
    return Number(x)
  }
  const prod = () => { let v = fator(); while (t[i] === '*' || t[i] === '/') v = t[i++] === '*' ? v * fator() : v / fator(); return v }
  const soma = () => { let v = prod(); while (t[i] === '+' || t[i] === '-') v = t[i++] === '+' ? v + prod() : v - prod(); return v }
  const r = soma()
  return i === t.length ? r : NaN
}

const escXml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

function quebrarLinhas(texto, maxPorLinha = 16, maxLinhas = 6) {
  const palavras = texto.trim().split(/\s+/)
  const linhas = []
  let atual = ''
  for (const p of palavras) {
    const cand = atual ? `${atual} ${p}` : p
    if (cand.length <= maxPorLinha) {
      atual = cand
    } else {
      if (atual) linhas.push(atual)
      atual = p.length > maxPorLinha ? p.slice(0, maxPorLinha) : p
      if (linhas.length >= maxLinhas - 1) break
    }
  }
  if (atual && linhas.length < maxLinhas) linhas.push(atual)
  return linhas.length ? linhas : ['...']
}

export const normStr = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

export function registarDenuncia(user, { origem, grupo = '', autor = '', suspeito = '', texto = '', motivo = '' }) {
  const lista = (user.denuncias ||= [])
  const item = {
    id: randomUUID().slice(0, 8).toUpperCase(),
    origem,
    grupo: String(grupo).slice(0, 80),
    autor: String(autor).split('@')[0],
    suspeito: String(suspeito).replace(/\D/g, '').slice(0, 20) || String(suspeito).split('@')[0].slice(0, 40),
    texto: String(texto).slice(0, 400),
    motivo: String(motivo || 'Suspeita de burla').slice(0, 200),
    estado: 'aberta',
    criadoEm: Date.now()
  }
  lista.unshift(item)
  if (lista.length > 200) lista.length = 200
  return item
}

const PIADAS = [
  'Por que o livro de matemática se suicidou? Porque tinha muitos problemas.',
  'O que o zero disse para o oito? Belo cinto!',
  'Qual é o café mais perigoso do mundo? O ex-presso!',
  'Por que o computador foi ao médico? Porque estava com vírus!',
  'O que o pato disse para a pata? Vem quá!',
  'Qual é o rei dos queijos? O reiqueijão.'
]

export const CHARADAS = [
  { p: 'O que é, o que é: quanto mais se tira, maior fica?', r: 'buraco', ex: 'Um buraco!' },
  { p: 'O que tem chaves, mas não abre portas?', r: 'teclado', ex: 'Um teclado (ou piano)!' },
  { p: 'O que corre em volta do pasto inteiro sem se mexer?', r: 'cerca', ex: 'A cerca!' },
  { p: 'O que tem cidades sem casas e rios sem água?', r: 'mapa', ex: 'Um mapa!' },
  { p: 'O que é, o que é: sobe quando a chuva desce?', r: 'guarda-chuva', ex: 'O guarda-chuva!' },
  { p: 'O que é que tem dentes, mas não morde?', r: 'pente', ex: 'O pente (ou alho)!' }
]

export const QUIZ = [
  { p: 'Qual é a capital de Angola?', r: 'luanda', ex: 'Luanda' },
  { p: 'Quantos continentes existem na Terra?', r: '7', alt: ['sete'], ex: '7 continentes' },
  { p: 'Qual é o maior planeta do sistema solar?', r: 'jupiter', ex: 'Júpiter' },
  { p: 'Qual é o maior oceano do mundo?', r: 'pacifico', ex: 'Oceano Pacífico' },
  { p: 'Em que país fica a Torre Eiffel?', r: 'franca', ex: 'França' },
  { p: 'Quanto é 9 × 8?', r: '72', ex: '72' },
  { p: 'Qual é a língua oficial de Angola e Portugal?', r: 'portugues', ex: 'Português' },
  { p: 'Qual animal é conhecido como o rei da selva?', r: 'leao', ex: 'Leão' }
]

function validarNifPT(nif) {
  if (!/^\d{9}$/.test(nif)) return null
  const tipos = {
    1: 'Pessoa Singular', 2: 'Pessoa Singular', 3: 'Pessoa Singular',
    5: 'Pessoa Colectiva (Empresa)', 6: 'Administração Pública',
    8: 'Empresário em Nome Individual', 9: 'Irregular / Provisório'
  }
  const soma = [...nif.slice(0, 8)].reduce((acc, d, i) => acc + Number(d) * (9 - i), 0)
  const resto = soma % 11
  const digito = resto < 2 ? 0 : 11 - resto
  return { valido: Number(nif[8]) === digito, tipo: tipos[nif[0]] || 'Desconhecido' }
}

function validarFormatoNifAO(nif) {
  if (/^\d{10}$/.test(nif)) return { valido: true, tipo: 'Pessoa Colectiva (Empresa)' }
  if (/^\d{9}[A-Z]{2}\d{3}$/.test(nif)) return { valido: true, tipo: 'Pessoa Singular (formato BI)' }
  return { valido: false, tipo: 'Formato não reconhecido' }
}

// Exatamente 20 comandos essenciais (inclui Loja e Denúncia de burlas)
export const CATALOGO = [
  {
    categoria: 'Ferramentas',
    itens: [
      { cmd: '!nif', ex: '!nif 5000000000', desc: 'Consulta NIF (Angola / Portugal)' },
      { cmd: '!clima', ex: '!clima Luanda', desc: 'Previsão do tempo atual' },
      { cmd: '!calc', ex: '!calc 5*(2+3)', desc: 'Calculadora matemática' },
      { cmd: '!cambio', ex: '!cambio 100 USD AOA', desc: 'Conversão de moedas' },
      { cmd: '!traduzir', ex: '!traduzir en Olá mundo', desc: 'Traduz texto entre idiomas' }
    ]
  },
  {
    categoria: 'Vendas & Organização',
    itens: [
      { cmd: '!loja', ex: '!loja', desc: 'Catálogo de produtos e pedidos' },
      { cmd: '!qr', ex: '!qr https://exemplo.com', desc: 'Gera imagem de QR Code' },
      { cmd: '!lembrar', ex: '!lembrar 10 beber água', desc: 'Cria lembrete em minutos' },
      { cmd: '!nota', ex: '!nota comprar pão', desc: 'Guarda, lista ou apaga notas' },
      { cmd: '!tarefa', ex: '!tarefa estudar', desc: 'Adiciona, lista ou conclui tarefas' }
    ]
  },
  {
    categoria: 'Imagem',
    itens: [
      { cmd: '!figurinha', ex: '!figurinha (foto)', desc: 'Converte foto em figurinha' },
      { cmd: '!figtexto', ex: '!figtexto Bom dia!', desc: 'Cria figurinha com texto' }
    ]
  },
  {
    categoria: 'Diversão',
    itens: [
      { cmd: '!piada', ex: '!piada', desc: 'Conta uma piada' },
      { cmd: '!charada', ex: '!charada', desc: 'Charada (!charada r = resposta)' },
      { cmd: '!enquete', ex: '!enquete Vamos? | Sim | Não', desc: 'Cria enquete nativa' }
    ]
  },
  {
    categoria: 'Segurança & Grupos',
    itens: [
      { cmd: '!denunciar', ex: '!denunciar (responda a msg)', desc: 'Denuncia burla e alerta admins' },
      { cmd: '!inativos', ex: '!inativos', desc: 'Menciona inativos do grupo' },
      { cmd: '!like', ex: '!like on 👍', desc: 'Liga/desliga likes nas msgs' },
      { cmd: '!jogo', ex: '!jogo quiz', desc: 'Cria jogo (quiz/charada/sorteio)' },
      { cmd: '!menu', ex: '!menu', desc: 'Mostra o menu completo (01-20)' }
    ]
  }
]

export const LISTA_COMANDOS = CATALOGO.flatMap(g => g.itens.map(it => ({ ...it, categoria: g.categoria })))
const AJUDA = Object.fromEntries(LISTA_COMANDOS.map((it, i) => [it.cmd, { ...it, num: i + 1 }]))
const padNum = n => String(n).padStart(2, '0')

export function resolverNumero(texto) {
  const m = /^(\d{1,2})(?:\s+([\s\S]*))?$/.exec((texto || '').trim())
  if (!m) return null
  const num = Number(m[1])
  if (num < 1 || num > LISTA_COMANDOS.length) return null
  const item = LISTA_COMANDOS[num - 1]
  let args = (m[2] || '').trim()
  const nomeCmd = item.cmd.slice(1).toLowerCase()
  const primeiro = args.split(/\s+/)[0]?.toLowerCase()
  if (primeiro === nomeCmd || primeiro === item.cmd.toLowerCase()) {
    args = args.slice(primeiro.length).trim()
  }
  return args ? `${item.cmd} ${args}` : item.cmd
}

const formatarGrupoOpcao = grupo =>
  `┌─ *${grupo.categoria.toUpperCase()}*\n` +
  grupo.itens.map(it => `│ *${padNum(AJUDA[it.cmd].num)}.* ${it.cmd.slice(1)} — ${it.desc}`).join('\n') +
  `\n└──────────────────────`

export const MENU_PADRAO = {
  saudacao: 'Envie o *número* da opção para usar (ex: *06* para a loja, *02 Luanda* para clima):',
  opcoes: []
}

export const menu = [
  '╔══════════════════════╗',
  '      *CYBER-FORCE BOT*',
  '╚══════════════════════╝',
  'Envie o *número* (01 a 20):',
  '• *06*             (ver loja)',
  '• *02 Luanda*      (clima)',
  '• *01 5000000000*  (NIF)',
  '• *16 motivo*      (denunciar)',
  '',
  ...CATALOGO.map(g => formatarGrupoOpcao(g)),
  '',
  '💡 Também funciona com *!* (ex: *!loja*).'
].join('\n')

function obterMidia(m, tipo) {
  if (m.message?.[tipo]) return { msg: m, media: m.message[tipo] }
  const ctx = m.message?.extendedTextMessage?.contextInfo
  const citada = ctx?.quotedMessage?.[tipo]
  if (citada) {
    return {
      msg: {
        key: { remoteJid: m.key.remoteJid, id: ctx.stanzaId, participant: ctx.participant, fromMe: false },
        message: ctx.quotedMessage
      },
      media: citada
    }
  }
  return null
}

export async function comandos(sock, user, m, texto) {
  if (!texto.startsWith('!')) return false
  const id = m.key.remoteJid, autor = m.key.participant || id
  const [cmd, ...p] = texto.split(/\s+/), c = cmd.toLowerCase(), resto = p.join(' ').trim()
  if (!AJUDA[c]) return false
  const chave = user.id + autor
  if (Date.now() - (ultimo.get(chave) || 0) < 1200) return true
  ultimo.set(chave, Date.now())
  const stats = (user.stats ||= { mensagens: 0, comandos: 0 })
  stats.comandos++
  const r = async t => { await sock.sendMessage(id, { text: String(t) }, { quoted: m }); return true }
  const notas = ((user.notas ||= {})[id] ||= [])
  const tarefas = ((user.tarefas ||= {})[id] ||= [])
  try {
    switch (c) {
      case '!menu': return r(menu)
      case '!loja': {
        const produtos = (user.produtos || []).filter(pr => pr.disponivel !== false)
        const cfg = user.lojaConfig || {}
        if (['comprar', 'pedir'].includes((p[0] || '').toLowerCase())) {
          const idx = parseInt(p[1]) - 1
          const prod = produtos[idx]
          if (!prod) return r('Produto inválido. Envie *06* ou *!loja* para ver os números.')
          const obs = p.slice(2).join(' ').slice(0, 200)
          const pedido = {
            id: randomUUID().slice(0, 6).toUpperCase(),
            cliente: autor.split('@')[0],
            clienteJid: id,
            produto: prod.nome,
            preco: Number(prod.preco) || 0,
            moeda: prod.moeda || 'AOA',
            obs,
            status: 'pendente',
            criadoEm: Date.now()
          }
          const pedidos = (user.pedidos ||= [])
          pedidos.unshift(pedido)
          if (pedidos.length > 200) pedidos.length = 200
          return r(
            `✅ *Pedido #${pedido.id} registado!*\n` +
            `Produto: *${prod.nome}*\n` +
            `Valor: *${pedido.preco.toFixed(2)} ${pedido.moeda}*` +
            (obs ? `\nObs: ${obs}` : '') +
            `\n\n${cfg.pagamento ? `💳 *Pagamento:*\n${cfg.pagamento}` : 'Em breve confirmaremos os dados de pagamento.'}`
          )
        }
        if (!produtos.length) {
          return r('🛒 A loja ainda não tem produtos disponíveis.\nO dono pode adicionar na aba *Loja* do painel.')
        }
        const lista = produtos.map((pr, i) =>
          `*${i + 1}.* ${pr.nome} — *${Number(pr.preco).toFixed(2)} ${pr.moeda || 'AOA'}*${pr.desc ? `\n   ${pr.desc}` : ''}`
        ).join('\n\n')
        return r(`🛒 *CATÁLOGO DA LOJA*\n\n${lista}\n\nPara comprar, envie:\n*06 comprar 1* (ou *!loja comprar 1*)`)
      }
      case '!denunciar': {
        const [suspeitoRaw, motivoRaw] = resto.includes('|') ? resto.split('|').map(x => x.trim()) : [p[0] || '', p.slice(1).join(' ')]
        if (!suspeitoRaw && !motivoRaw) {
          return r('🛡️ Para denunciar uma burla:\n• Num grupo: responda à mensagem suspeita com *!denunciar motivo*\n• No privado: *16 número | motivo*\n\n💡 No WhatsApp oficial: abra o grupo/perfil → *Denunciar*.')
        }
        const den = registarDenuncia(user, {
          origem: 'privado',
          autor,
          suspeito: suspeitoRaw || 'Desconhecido',
          texto: resto,
          motivo: motivoRaw || 'Denúncia de burla enviada pelo cliente'
        })
        return r(`🛡️ *Denúncia #${den.id} registada!*\nO administrador do bot vai analisar.\n\nPara ação direta do WhatsApp, toque no perfil/grupo suspeito → *Denunciar*.`)
      }
      case '!piada': return r('😂 ' + ao(PIADAS))
      case '!charada': {
        if (['r', 'resposta'].includes(resto.toLowerCase())) {
          const resp = charadasAtivas.get(id)
          return r(resp ? `✅ Resposta: *${resp}*` : 'Envie *!charada* (ou *14*) primeiro!')
        }
        const ch = ao(CHARADAS)
        charadasAtivas.set(id, ch.ex)
        return r(`🧩 *Charada:*\n${ch.p}\n\nEnvie *14 r* ou *!charada r* para ver a resposta!`)
      }
      case '!calc': {
        const v = calc(resto.slice(0, 200))
        return r(Number.isFinite(v) ? `🧮 ${v}` : 'Exemplo: *03 5*(2+3)* ou *!calc 5*(2+3)*')
      }
      case '!qr': {
        if (!resto) return r('Exemplo: *07 https://exemplo.com* ou *!qr texto*')
        const buf = await QRCode.toBuffer(resto.slice(0, 500), { width: 512, margin: 2 })
        await sock.sendMessage(id, { image: buf, caption: '📱 QR Code gerado!' }, { quoted: m })
        return true
      }
      case '!traduzir': {
        const lang = p[0]?.toLowerCase() || ''
        const [de, para] = lang.includes('|') ? lang.split('|') : ['autodetect', lang]
        const frase = p.slice(1).join(' ')
        if (!/^[a-z]{2}(-[a-z]{2})?$/i.test(para || '') || !frase) return r('Exemplo: *05 en Olá mundo* ou *!traduzir pt|es Bom dia*')
        const res = await json(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(frase.slice(0, 400))}&langpair=${encodeURIComponent(de)}|${encodeURIComponent(para)}`)
        return r(res?.responseData?.translatedText ? `🌐 ${res.responseData.translatedText}` : 'Não consegui traduzir agora.')
      }
      case '!nif': {
        const nif = resto.toUpperCase().replace(/[^0-9A-Z]/g, '')
        if (!nif) return r('Exemplo: *01 5000000000* (Angola) ou *01 509442013* (Portugal)')
        if (/^\d{9}$/.test(nif)) {
          const pt = validarNifPT(nif)
          return r(pt.valido
            ? `🪪 *NIF Portugal: ${nif}*\n✅ Dígito válido\nTipo: ${pt.tipo}`
            : `🪪 *NIF Portugal: ${nif}*\n❌ NIF inválido.`)
        }
        const formatoAO = validarFormatoNifAO(nif)
        if (!formatoAO.valido) {
          return r('Formato inválido.\n• Angola: 10 dígitos (empresa) ou 14 caracteres (BI)\n• Portugal: 9 dígitos')
        }
        try {
          const res = await fetch(`https://angolaapi.onrender.com/api/v1/validate/nif/${encodeURIComponent(nif)}`, { signal: AbortSignal.timeout(8000) })
          if (res.ok) {
            const d = await res.json()
            const info = d?.data || d
            if (d?.valid === false) return r(`🪪 *NIF Angola: ${nif}*\n❌ ${d.message || 'NIF inválido.'}`)
            const nome = info?.nome || info?.name || ''
            const tipo = info?.tipo || info?.type || formatoAO.tipo
            const estadoNif = info?.estado || info?.status || ''
            return r(`🪪 *NIF Angola: ${nif}*\n✅ Formato válido${nome ? `\nNome: *${nome}*` : ''}\nTipo: ${tipo}${estadoNif ? `\nEstado: ${estadoNif}` : ''}`)
          }
        } catch { /* fallback local */ }
        return r(`🪪 *NIF Angola: ${nif}*\n✅ Formato válido (${formatoAO.tipo})\nℹ️ Consulta online indisponível agora.`)
      }
      case '!nota': {
        if (!resto) return r(notas.map((n, i) => `${i + 1}. ${n}`).join('\n') || 'Sem notas. Use: *09 comprar pão*')
        if (resto.toLowerCase() === 'limpar') { notas.length = 0; return r('🗑️ Notas apagadas.') }
        if (notas.length >= 20) return r('Limite de 20 notas. Use *09 limpar*.')
        notas.push(resto.slice(0, 300)); return r('📝 Nota guardada! Envie *09* para listar.')
      }
      case '!tarefa': {
        if (!resto) return r(tarefas.map((x, i) => `${i + 1}. ${x.ok ? '[x]' : '[ ]'} ${x.t}`).join('\n') || 'Sem tarefas. Use: *10 estudar*')
        if (resto.toLowerCase() === 'limpar') { tarefas.length = 0; return r('🗑️ Tarefas apagadas.') }
        if (p[0]?.toLowerCase() === 'ok') {
          const idx = parseInt(p[1]) - 1
          if (!tarefas[idx]) return r('Exemplo: *10 ok 1*')
          tarefas[idx].ok = !tarefas[idx].ok
          return r(`${tarefas[idx].ok ? '✅ Feita:' : '↩️ Reaberta:'} ${tarefas[idx].t}`)
        }
        if (tarefas.length >= 30) return r('Limite de 30 tarefas. Use *10 limpar*.')
        tarefas.push({ t: resto.slice(0, 200), ok: false })
        return r('✅ Tarefa adicionada! Use *10* para ver ou *10 ok 1* para concluir.')
      }
      case '!lembrar': {
        const min = Number(p[0]), aviso = p.slice(1).join(' ')
        if (!(min > 0 && min <= 1440) || !aviso || lembretes >= 200) return r('Exemplo: *08 10 beber água* (até 1440 min)')
        lembretes++
        setTimeout(() => { lembretes--; r('⏰ Lembrete: ' + aviso).catch(console.error) }, min * 60000)
        return r(`⏰ Certo, aviso daqui a ${min} min.`)
      }
      case '!enquete': {
        const [name, ...values] = resto.split('|').map(x => x.trim()).filter(Boolean)
        if (values.length < 2 || values.length > 12) return r('Exemplo: *15 Vamos? | Sim | Não*')
        await sock.sendMessage(id, { poll: { name, values, selectableCount: 1 } }); return true
      }
      case '!clima': {
        if (!resto) return r('Exemplo: *02 Luanda* ou *!clima Luanda*')
        const g = (await json(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=pt&name=${encodeURIComponent(resto)}`)).results?.[0]
        if (!g) return r('Cidade não encontrada. Exemplo: *02 Luanda*')
        const w = (await json(`https://api.open-meteo.com/v1/forecast?latitude=${g.latitude}&longitude=${g.longitude}&current=temperature_2m,relative_humidity_2m,wind_speed_10m`)).current
        return r(`🌤️ *${g.name}*\n${w.temperature_2m} °C\nHumidade ${w.relative_humidity_2m}%\nVento ${w.wind_speed_10m} km/h`)
      }
      case '!cambio': {
        const v = Number(p[0]), de = p[1]?.toUpperCase(), para = p[2]?.toUpperCase()
        if (!(v > 0) || !/^[A-Z]{3}$/.test(de) || !para) return r('Exemplo: *04 100 USD AOA*')
        const taxa = (await json(`https://open.er-api.com/v6/latest/${de}`)).rates?.[para]
        return r(taxa ? `💱 ${v} ${de} = ${(v * taxa).toFixed(2)} ${para}` : 'Moeda não encontrada.')
      }
      case '!figurinha': {
        const alvo = obterMidia(m, 'imageMessage')
        if (!alvo || Number(alvo.media.fileLength) > 5e6) return r('Envie ou responda a uma foto (até 5 MB) com *11* ou *!figurinha*')
        const dados = await downloadMediaMessage(alvo.msg, 'buffer', {})
        const sticker = await sharp(dados).resize(512, 512, { fit: 'contain', background: '#0000' }).webp().toBuffer()
        await sock.sendMessage(id, { sticker }); return true
      }
      case '!figtexto': {
        if (!resto) return r('Exemplo: *12 Bom dia!* ou *!figtexto Bom dia!*')
        const linhas = quebrarLinhas(resto.slice(0, 100))
        const tam = linhas.length <= 2 ? 56 : linhas.length <= 4 ? 44 : 36
        const y0 = 256 - ((linhas.length - 1) * (tam * 1.25)) / 2 + tam * 0.35
        const t = linhas.map((l, i) => `<text x="256" y="${(y0 + i * tam * 1.25).toFixed(1)}" font-family="sans-serif" font-size="${tam}" font-weight="bold" fill="#ffffff" text-anchor="middle">${escXml(l)}</text>`).join('')
        const svg = `<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg"><rect x="16" y="16" width="480" height="480" rx="64" fill="#10b981" stroke="#080b0f" stroke-width="12"/>${t}</svg>`
        const sticker = await sharp(Buffer.from(svg)).webp().toBuffer()
        await sock.sendMessage(id, { sticker }); return true
      }
      case '!inativos':
      case '!like':
      case '!jogo':
        return r('Use este comando dentro de um grupo (como admin) ou na aba *Ações* do painel web!')
      default: return false
    }
  } catch (e) { console.error(e); return r('Não consegui fazer isso agora. Tente de novo.') }
}
