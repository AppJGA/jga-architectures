import { useEffect, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { libelleNumeroLot } from '../../../shared/lots/numeroLot'
import { formatEurosCentimes } from '../../../shared/montants'
import { ModaleConfirmation } from '../../../shared/components/ModaleConfirmation'
import { useOuvertureRecherche } from '../../../shared/recherche/useOuvertureRecherche'
import { prochainNumero, lireMontantSaisi, formatPourcent, libelleTva } from './situationsLogique'

// ─── Onglet « Situations » du suivi financier du chantier ────────────────────
//
// Une colonne par situation de travaux, ajoutée quand elle arrive (demande de
// l'agence : pas de colonnes vides au départ). Chaque case se saisit sur
// place ; cumul, pourcentage, reste et retenue de garantie sont calculés
// (`suiviSituations`). L'avancement du lot lu dans le planning est posé à
// côté du pourcentage facturé.

const VERT = 'var(--affaire-accent, #2A8A4E)'
const TH = { fontSize: 10, fontWeight: 600, color: '#9C9591', letterSpacing: '0.05em', textTransform: 'uppercase', padding: '8px 10px', textAlign: 'right', whiteSpace: 'nowrap', background: 'white', borderBottom: '0.5px solid rgba(0,0,0,0.1)' }
const TD = { fontSize: 12, padding: '6px 10px', textAlign: 'right', whiteSpace: 'nowrap', borderBottom: '0.5px solid rgba(0,0,0,0.06)', verticalAlign: 'top' }
const COLLE = { position: 'sticky', left: 0, zIndex: 1, textAlign: 'left', minWidth: 200, maxWidth: 240, whiteSpace: 'normal' }
const euro = (v) => (v === null || v === undefined ? '—' : formatEurosCentimes(v) ?? '—')

function dateFr(iso) {
  if (!iso) return null
  return new Date(`${iso}T00:00:00`).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

// Case d'un montant : saisie au clavier, enregistrée en quittant le champ.
// Remontée (clé) quand la valeur enregistrée change.
function CaseMontant({ valeur, desactive, onEnregistrer }) {
  const [texte, setTexte] = useState(valeur ?? '')
  const [erreur, setErreur] = useState(false)

  const valider = async () => {
    const n = lireMontantSaisi(texte)
    if (n === undefined) { setErreur(true); return }
    setErreur(false)
    if (n === (valeur ?? null)) return
    const { error } = await onEnregistrer(n)
    if (error) setErreur(true)
  }

  return (
    <input
      inputMode="decimal"
      value={texte}
      disabled={desactive}
      onChange={e => setTexte(e.target.value)}
      onBlur={valider}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setTexte(valeur ?? ''); setErreur(false) } }}
      placeholder="—"
      title={erreur ? 'Montant illisible ou non enregistré' : undefined}
      style={{
        width: 110, minHeight: 0, height: 28, padding: '0 6px', fontSize: 12, textAlign: 'right',
        border: `0.5px solid ${erreur ? '#B8412C' : 'rgba(0,0,0,0.12)'}`, borderRadius: 2,
        background: desactive ? 'transparent' : '#FAFAF9', color: '#1F1B17', boxSizing: 'border-box',
      }}
    />
  )
}

// Fenêtre d'une situation : numéro, date ; suppression
function ModaleSituation({ situation, numeroPropose, onEnregistrer, onSupprimer, onFermer }) {
  const [numero, setNumero] = useState(situation?.numero ?? numeroPropose)
  const [date, setDate] = useState(situation?.date ?? '')
  const [enCours, setEnCours] = useState(false)
  const [erreur, setErreur] = useState(null)
  const [confirmer, setConfirmer] = useState(false)

  useEffect(() => {
    const touche = (e) => { if (e.key === 'Escape' && !confirmer) onFermer() }
    window.addEventListener('keydown', touche)
    return () => window.removeEventListener('keydown', touche)
  }, [onFermer, confirmer])

  const valider = async () => {
    setEnCours(true)
    setErreur(null)
    const { error } = await onEnregistrer({ numero: Number(numero), date: date || null })
    setEnCours(false)
    if (error) setErreur(error.code === '23505' ? `La situation n°${numero} existe déjà.` : error.message)
    else onFermer()
  }

  const champ = { width: '100%', height: 38, padding: '0 10px', fontSize: 13, border: '0.5px solid rgba(0,0,0,0.15)', borderRadius: 2, boxSizing: 'border-box' }
  const etiquette = { display: 'block', fontSize: 11, fontWeight: 500, color: 'var(--jga-beige)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100 }}>
      <div role="dialog" aria-modal="true" style={{ background: 'white', padding: 24, width: '100%', maxWidth: 380 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <h2 style={{ fontSize: 15, fontWeight: 500, margin: 0 }}>{situation ? `Situation n°${String(situation.numero).padStart(2, '0')}` : 'Nouvelle situation de travaux'}</h2>
          <button type="button" onClick={onFermer} aria-label="Fermer" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--jga-beige)' }}><X size={18} /></button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10 }}>
          <label><span style={etiquette}>Numéro</span>
            <input type="number" min={1} value={numero} onChange={e => setNumero(e.target.value)} style={champ} />
          </label>
          <label><span style={etiquette}>Date (facultative)</span>
            <input type="date" value={date ?? ''} onChange={e => setDate(e.target.value)} style={champ} />
          </label>
        </div>
        {erreur && <p role="alert" style={{ fontSize: 12, color: '#B8412C', marginTop: 10 }}>{erreur}</p>}
        <div style={{ display: 'flex', gap: 8, marginTop: 20 }}>
          {situation && onSupprimer && (
            <button type="button" onClick={() => setConfirmer(true)} style={{ padding: '8px 12px', border: 'none', background: 'none', color: '#B8412C', fontSize: 12, cursor: 'pointer' }}>
              Supprimer la situation
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button type="button" onClick={onFermer} style={{ padding: '8px 14px', border: '0.5px solid rgba(0,0,0,0.15)', background: 'none', fontSize: 12, cursor: 'pointer', borderRadius: 2 }}>Annuler</button>
          <button type="button" onClick={valider} disabled={enCours || !(Number(numero) > 0)}
            style={{ padding: '8px 16px', border: 'none', background: VERT, color: 'white', fontSize: 12, fontWeight: 500, cursor: 'pointer', borderRadius: 2, opacity: enCours ? 0.6 : 1 }}>
            {situation ? 'Enregistrer' : 'Ajouter la situation'}
          </button>
        </div>
      </div>
      {confirmer && (
        <ModaleConfirmation
          danger
          titre={`Supprimer la situation n°${String(situation.numero).padStart(2, '0')} ?`}
          texte="Ses montants, lot par lot, seront supprimés avec elle. Cette suppression est définitive."
          libelle="Supprimer la situation"
          onConfirmer={async () => {
            const { error } = await onSupprimer()
            if (error) { setErreur(error.message); setConfirmer(false) } else onFermer()
          }}
          onAnnuler={() => setConfirmer(false)}
        />
      )}
    </div>
  )
}

function Ecart({ ligne }) {
  if (ligne.avancement === null) return <span style={{ color: 'rgba(0,0,0,0.2)' }}>—</span>
  const alerte = ligne.ecart !== null && Math.abs(ligne.ecart) > 10
  return (
    <span title={ligne.ecart === null ? undefined : ligne.ecart > 0 ? `Facturé ${ligne.ecart} points plus vite que le chantier n'avance` : `Facturé ${-ligne.ecart} points moins vite que le chantier n'avance`}
      style={{ color: alerte ? '#92400E' : '#5E5854', background: alerte ? '#FFFBEB' : 'transparent', padding: alerte ? '1px 5px' : 0, borderRadius: 2 }}>
      {ligne.avancement} %
    </span>
  )
}

export function OngletSituations({ suivi, tvaAffaire, lectureSeule, ajouterSituation, modifierSituation, supprimerSituation, ecrireCase, modifierMarche }) {
  const [fenetre, setFenetre] = useState(null) // null | 'nouvelle' | situation
  // Recherche du bandeau : « Ajouter une situation de travaux »
  useOuvertureRecherche({ 'situation': () => { if (!lectureSeule) setFenetre('nouvelle') } })
  const { colonnes, lignes, totaux } = suivi
  // Sans la migration 094, aucune fiche de marché ne porte la colonne
  const avanceDisponible = lignes.some(l => l.lot.avance_disponible)

  if (lignes.length === 0) {
    return <p style={{ padding: 24, fontSize: 13, color: '#9C9591', textAlign: 'center' }}>Aucun lot — configurez d'abord les lots dans Entreprises &amp; Lots.</p>
  }

  return (
    <div style={{ flex: 1, overflow: 'auto', padding: '12px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
        <p style={{ fontSize: 12, color: '#5E5854', margin: 0 }}>
          {colonnes.length === 0
            ? 'Aucune situation pour l’instant : ajoutez la première quand elle arrive.'
            : `${colonnes.length} situation${colonnes.length > 1 ? 's' : ''} · ${formatPourcent(totaux.pct)} du marché facturé`}
        </p>
        <span style={{ flex: 1 }} />
        {!lectureSeule && (
          <button type="button" onClick={() => setFenetre('nouvelle')}
            style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '6px 12px', borderRadius: 2, border: 'none', background: VERT, color: 'white', fontSize: 12, fontWeight: 500, cursor: 'pointer' }}>
            <Plus size={13} /> Ajouter la situation n°{String(prochainNumero(colonnes)).padStart(2, '0')}
          </button>
        )}
      </div>

      <div style={{ overflowX: 'auto', background: 'white', border: '0.5px solid rgba(0,0,0,0.08)' }}>
        <table style={{ borderCollapse: 'separate', borderSpacing: 0, width: '100%' }}>
          <thead>
            <tr>
              <th style={{ ...TH, ...COLLE, zIndex: 2 }}>Lot / Entreprise</th>
              <th style={TH} title="Marché de base + travaux supplémentaires non refusés">Marché HT</th>
              <th style={TH} title="Avance versée à l’entreprise pour commander son matériel : comptée dans le cumul, sans retenue de garantie">Avance HT</th>
              {colonnes.map(s => (
                <th key={s.id} style={{ ...TH, cursor: lectureSeule ? 'default' : 'pointer' }}
                  onClick={lectureSeule ? undefined : () => setFenetre(s)}
                  title={lectureSeule ? undefined : 'Modifier la date ou supprimer la situation'}>
                  <div style={{ color: VERT }}>Situation n°{String(s.numero).padStart(2, '0')}</div>
                  <div style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}>{dateFr(s.date) ?? 'sans date'}</div>
                </th>
              ))}
              <th style={TH}>Cumul HT</th>
              <th style={TH}>% facturé</th>
              <th style={TH} title="Avancement du lot lu dans le planning chantier">Planning</th>
              <th style={TH}>Reste à facturer</th>
              <th style={TH} title="Retenue de garantie prélevée sur les situations (sur le TTC)">Retenue prélevée</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map(l => (
              <tr key={l.lot_id}>
                <td style={{ ...TD, ...COLLE, background: 'white' }}>
                  <div style={{ fontWeight: 500, color: '#1F1B17' }}>{libelleNumeroLot(l.lot)}</div>
                  <div style={{ fontSize: 11, color: '#9C9591' }}>
                    {l.lot.entreprise?.raison_sociale ?? 'Sans entreprise'}
                    {Math.abs(l.taux - tvaAffaire) > 1e-6 && ` · TVA ${libelleTva(l.taux)}`}
                  </div>
                </td>
                <td style={{ ...TD, fontWeight: 500 }}>{euro(l.marche_ht)}</td>
                <td style={TD}>
                  {l.lot.lot_entreprise_id && l.lot.avance_disponible
                    ? <CaseMontant key={String(l.avance_ht)} valeur={l.avance_ht} desactive={lectureSeule}
                        onEnregistrer={(avance_ht) => modifierMarche(l.lot.lot_entreprise_id, { avance_ht })} />
                    : <span style={{ color: 'rgba(0,0,0,0.2)' }}
                        title={!avanceDisponible ? 'L’avance demande la migration 094 dans Supabase' : 'Réglez d’abord le marché du lot dans Entreprises & Lots'}>—</span>}
                </td>
                {colonnes.map(s => {
                  const m = l.montants[s.id]
                  return (
                    <td key={s.id} style={TD}>
                      <CaseMontant key={String(m.montant_ht)} valeur={m.montant_ht} desactive={lectureSeule}
                        onEnregistrer={(montant_ht) => ecrireCase(s.id, l.lot_id, { montant_ht })} />
                      {l.garantie === 'retenue' && m.montant_ht ? (
                        <button type="button" disabled={lectureSeule}
                          onClick={() => ecrireCase(s.id, l.lot_id, { montant_ht: m.montant_ht, sans_retenue: !m.sans_retenue })}
                          title={lectureSeule ? undefined : m.sans_retenue ? 'Appliquer la retenue sur cette situation' : 'Cette situation n’a pas eu de retenue'}
                          style={{ display: 'block', marginLeft: 'auto', marginTop: 2, border: 'none', background: 'none', padding: 0, fontSize: 10, cursor: lectureSeule ? 'default' : 'pointer', color: m.sans_retenue ? '#9C9591' : '#92400E', textDecoration: m.sans_retenue ? 'line-through' : 'none' }}>
                          {m.sans_retenue ? 'sans retenue' : `retenue ${euro(m.retenue)}`}
                        </button>
                      ) : null}
                    </td>
                  )
                })}
                <td style={{ ...TD, fontWeight: 600 }}>{euro(l.cumul_ht)}</td>
                <td style={{ ...TD, fontWeight: 500, color: VERT }}>{formatPourcent(l.pct)}</td>
                <td style={TD}><Ecart ligne={l} /></td>
                <td style={{ ...TD, color: l.reste_ht < 0 ? '#B8412C' : '#5E5854' }}>{euro(l.reste_ht)}</td>
                <td style={TD}>
                  {l.garantie === 'retenue'
                    ? <>{euro(l.retenue_totale)}<div style={{ fontSize: 10, color: '#9C9591' }}>sur {euro(l.retenue_attendue)}</div></>
                    : <span style={{ fontSize: 11, color: '#9C9591' }}>{l.garantie === 'caution' ? 'Caution bancaire' : 'Aucune'}</span>}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td style={{ ...TD, ...COLLE, background: '#F4F9F5', fontWeight: 600 }}>TOTAL</td>
              <td style={{ ...TD, background: '#F4F9F5', fontWeight: 600 }}>{euro(totaux.marche_ht)}</td>
              <td style={{ ...TD, background: '#F4F9F5', fontWeight: 600 }}>{totaux.avance_ht ? euro(totaux.avance_ht) : '—'}</td>
              {colonnes.map(s => (
                <td key={s.id} style={{ ...TD, background: '#F4F9F5', fontWeight: 600 }}>{euro(totaux.par_situation[s.id]?.montant_ht)}</td>
              ))}
              <td style={{ ...TD, background: '#F4F9F5', fontWeight: 600 }}>{euro(totaux.cumul_ht)}</td>
              <td style={{ ...TD, background: '#F4F9F5', fontWeight: 600, color: VERT }}>{formatPourcent(totaux.pct)}</td>
              <td style={{ ...TD, background: '#F4F9F5' }} />
              <td style={{ ...TD, background: '#F4F9F5', fontWeight: 600 }}>{euro(totaux.reste_ht)}</td>
              <td style={{ ...TD, background: '#F4F9F5', fontWeight: 600 }}>{euro(totaux.retenue_totale)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p style={{ fontSize: 11, color: '#9C9591', marginTop: 8 }}>
        Retenue de garantie calculée sur le TTC de chaque situation, au taux de TVA du lot. L’avance compte dans le cumul, sans retenue. « Planning » : avancement réel du lot d’après le planning chantier, en ambre quand il s’écarte de plus de 10 points de ce qui est facturé.
      </p>

      {fenetre && (
        <ModaleSituation
          situation={fenetre === 'nouvelle' ? null : fenetre}
          numeroPropose={prochainNumero(colonnes)}
          onEnregistrer={(champs) => (fenetre === 'nouvelle' ? ajouterSituation(champs) : modifierSituation(fenetre.id, champs))}
          onSupprimer={fenetre === 'nouvelle' ? null : () => supprimerSituation(fenetre.id)}
          onFermer={() => setFenetre(null)}
        />
      )}
    </div>
  )
}
