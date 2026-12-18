/* global process -- fonction serveur Vercel (Node), pas du code navigateur */
// ─── Passeur vers Notion : échéances partagées ───────────────────────────────
//
// Seul détenteur du jeton Notion (variable Vercel NOTION_TOKEN) ; les
// identifiants des deux sources (Planning hebdomadaire, base des affaires)
// sont aussi des variables : le dépôt est public. Réservé à l'agence. Il ne
// décide de rien : l'app calcule (synchroNotionLogique.js) et lui demande de
// lire ou d'écrire. Conception : docs/superpowers/specs/2026-10-12-echeances-notion-design.md.
// Sert aussi la base des affaires (« Atelier ») : liste complète pour la
// gestion d'agence et « Nouvelle affaire », fiche créée pour une affaire née
// dans le portail (affairesNotionLogique.js).

import { verifierAgence, jetonDe } from './_agence.js'
import {
  filtreEcheances, filtreAtelier, carteDepuisPage, referenceDepuisPage, proprietesCarte, proprietesNouvelleCarte, operationValide,
  dansColonne, pagesAVerifier, sourceEquipe, membreEquipeDepuisPage, relationEquipe,
} from '../src/shared/notion/notionApiLogique.js'
import { ficheAffaireDepuisPage, creationFicheValide, proprietesNouvelleFiche } from '../src/shared/notion/affairesNotionLogique.js'
import { numeroAffaire } from '../src/shared/notion/codesAffaire.js'

const NOTION = 'https://api.notion.com/v1'
const VERSION = '2025-09-03'
const PAGES_MAX = 20            // 2 000 cartes : au-delà, la lecture est déclarée incomplète
const OPERATIONS_MAX = 10
const VERIFICATIONS_MAX = 25    // cartes connues relues une à une ; au-delà, lecture déclarée incomplète
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

async function appelNotion(jeton, chemin, { methode = 'GET', corps } = {}) {
  const envoyer = () => fetch(`${NOTION}${chemin}`, {
    method: methode,
    headers: { Authorization: `Bearer ${jeton}`, 'Notion-Version': VERSION, 'Content-Type': 'application/json' },
    body: corps ? JSON.stringify(corps) : undefined,
  })
  let reponse = await envoyer()
  // Notion admet 3 requêtes par seconde : on attend ce qu'il demande, une fois
  if (reponse.status === 429) {
    const attente = Number(reponse.headers.get('retry-after') ?? 1)
    await pause(Math.min(5000, 1000 * (Number.isFinite(attente) ? attente : 1)))
    reponse = await envoyer()
  }
  return reponse
}

async function toutLire(jeton, source, filtre) {
  const pages = []
  let curseur
  for (let i = 0; i < PAGES_MAX; i++) {
    const r = await appelNotion(jeton, `/data_sources/${source}/query`, {
      methode: 'POST', corps: { page_size: 100, ...(filtre ? { filter: filtre } : {}), ...(curseur ? { start_cursor: curseur } : {}) },
    })
    if (!r.ok) throw Object.assign(new Error('notion'), { statut: r.status, detail: (await r.text().catch(() => '')).slice(0, 300) })
    const json = await r.json()
    pages.push(...(json.results ?? []))
    if (!json.has_more) return { pages, complete: true }
    curseur = json.next_cursor
    await pause(350)   // 3 requêtes par seconde au plus
  }
  return { pages, complete: false }
}

// Lecture d'un planning : les cartes déjà liées que le filtre sur le numéro
// n'a pas rendues (numéro effacé le temps de le retaper, changé) sont relues
// une à une. Une carte introuvable, à la corbeille ou sortie de la colonne
// est bien partie ; un échec rend la lecture incomplète (rien ne sera retiré).
async function cartesConnues(jeton, pagesLues, connues) {
  const lues = new Set(pagesLues.map((p) => p.id.replace(/-/g, '').toLowerCase()))
  const manquantes = connues.filter((id) => !lues.has(id.replace(/-/g, '').toLowerCase()))
  if (manquantes.length > VERIFICATIONS_MAX) return { pages: [], complete: false }
  const pages = []
  for (const id of manquantes) {
    const r = await appelNotion(jeton, `/pages/${id}`)
    if (r.status === 404) continue
    if (!r.ok) return { pages, complete: false }
    const page = await r.json()
    if (!page.in_trash && !page.archived && dansColonne(page)) pages.push(page)
    await pause(350)
  }
  return { pages, complete: true }
}

// Fiches de la base « Equipe JGA », retrouvée par la colonne équipe du
// Planning. Facultatif : sans elles, les cartes partent sans équipe.
async function equipe(jeton, planning) {
  try {
    const r = await appelNotion(jeton, `/data_sources/${planning}`)
    if (!r.ok) return []
    const source = sourceEquipe(await r.json())
    if (!source) return []
    const { pages } = await toutLire(jeton, source, null)
    return pages.filter((p) => !p.in_trash && !p.archived).map(membreEquipeDepuisPage)
  } catch {
    return []
  }
}

async function executer(jeton, source, op) {
  let r
  if (op.action === 'creer') {
    r = await appelNotion(jeton, '/pages', { methode: 'POST', corps: { parent: { type: 'data_source_id', data_source_id: source }, properties: proprietesNouvelleCarte(op) } })
  } else if (op.action === 'modifier') {
    r = await appelNotion(jeton, `/pages/${op.pageId}`, { methode: 'PATCH', corps: { properties: proprietesCarte(op) } })
  } else if (op.action === 'equipe') {
    r = await appelNotion(jeton, `/pages/${op.pageId}`, { methode: 'PATCH', corps: { properties: relationEquipe(op.equipe) } })
  } else if (op.action === 'corbeille') {
    r = await appelNotion(jeton, `/pages/${op.pageId}`, { methode: 'PATCH', corps: { in_trash: true } })
    // Déjà partie : le but est atteint
    if (r.status === 404) return { ok: true, id: op.pageId, modifieLe: null }
  } else {
    return { ok: false, erreur: 'action' }
  }
  if (!r.ok) return { ok: false, erreur: `${r.status} ${(await r.text().catch(() => '')).slice(0, 200)}` }
  const page = await r.json()
  return { ok: true, id: page.id, modifieLe: page.last_edited_time ?? null }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ erreur: 'methode' }); return }
  const url = process.env.VITE_SUPABASE_URL
  const cleSupabase = process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !cleSupabase) { res.status(500).json({ erreur: 'supabase-non-configure' }); return }
  const acces = await verifierAgence(url, cleSupabase, jetonDe(req))
  if (acces !== 200) { res.status(acces).json({ erreur: acces === 401 ? 'session' : 'agence-seule' }); return }

  const jeton = process.env.NOTION_TOKEN
  const planning = process.env.NOTION_PLANNING_SOURCE
  const atelier = process.env.NOTION_ATELIER_SOURCE
  if (!jeton || !planning || !atelier) { res.status(503).json({ erreur: 'notion-non-configure' }); return }

  let corps
  try {
    corps = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body ?? {})
  } catch {
    res.status(400).json({ erreur: 'requete' }); return
  }
  try {
    if (corps.action === 'lire') {
      const numero = /^\d{4}$/.test(corps.numero ?? '') ? corps.numero : null
      const [cartes, affaires] = await Promise.all([toutLire(jeton, planning, filtreEcheances(numero)), toutLire(jeton, atelier, filtreAtelier(numero))])
      const connues = numero ? await cartesConnues(jeton, cartes.pages, pagesAVerifier(corps.pages)) : { pages: [], complete: true }
      const membres = await equipe(jeton, planning)
      res.status(200).json({
        equipe: membres,
        cartes: [...cartes.pages, ...connues.pages].filter((p) => !p.in_trash && !p.archived).map(carteDepuisPage),
        references: affaires.pages.map(referenceDepuisPage).filter((r) => r.numero),
        complete: cartes.complete && connues.complete,
      })
      return
    }
    // Liste des affaires de la gestion d'agence et de « Nouvelle affaire »
    if (corps.action === 'affaires') {
      const [affaires, membres] = await Promise.all([toutLire(jeton, atelier, null), equipe(jeton, planning)])
      res.status(200).json({
        affaires: affaires.pages.filter((p) => !p.in_trash && !p.archived).map(ficheAffaireDepuisPage),
        equipe: membres,
        complete: affaires.complete,
      })
      return
    }
    // Fiche d'une affaire créée dans le portail. Une fiche du même numéro
    // apparue entre-temps (autre appareil, saisie dans Notion) est rendue au
    // lieu d'en créer une seconde.
    if (corps.action === 'creerAffaire' && creationFicheValide(corps)) {
      const numero = numeroAffaire(corps.reference)
      const { pages } = await toutLire(jeton, atelier, filtreAtelier(numero))
      const existante = pages.find((p) => !p.in_trash && !p.archived && ficheAffaireDepuisPage(p).numero === numero)
      if (existante) { res.status(200).json({ id: existante.id, url: existante.url ?? null, existante: true }); return }
      const r = await appelNotion(jeton, '/pages', {
        methode: 'POST', corps: { parent: { type: 'data_source_id', data_source_id: atelier }, properties: proprietesNouvelleFiche(corps) },
      })
      if (!r.ok) { res.status(502).json({ erreur: 'notion', statut: r.status, detail: (await r.text().catch(() => '')).slice(0, 300) }); return }
      const page = await r.json()
      res.status(200).json({ id: page.id, url: page.url ?? null, existante: false })
      return
    }
    if (corps.action === 'ecrire' && Array.isArray(corps.operations)
      && corps.operations.length > 0 && corps.operations.length <= OPERATIONS_MAX && corps.operations.every(operationValide)) {
      const resultats = []
      for (const op of corps.operations) {
        // Une opération qui échoue n'emporte pas celles déjà faites
        try {
          resultats.push(await executer(jeton, planning, op))
        } catch (e) {
          resultats.push({ ok: false, erreur: String(e?.message ?? e).slice(0, 200) })
        }
        await pause(350)
      }
      res.status(200).json({ resultats })
      return
    }
    res.status(400).json({ erreur: 'requete' })
  } catch (e) {
    res.status(502).json({ erreur: 'notion', statut: e?.statut ?? null, detail: e?.detail ?? String(e?.message ?? e).slice(0, 300) })
  }
}
