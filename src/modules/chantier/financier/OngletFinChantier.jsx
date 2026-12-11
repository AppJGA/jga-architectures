import { useState } from 'react'
import { libelleNumeroLot } from '../../../shared/lots/numeroLot'
import { formatEurosCentimes } from '../../../shared/montants'
import { lireMontantSaisi, libelleGarantie } from './situationsLogique'

// ─── Onglet « Fin de chantier » du suivi financier : DGD et retenue ─────────
//
// Par lot : le décompte général et définitif (montant, reçu le, transmis le),
// le solde qu'il laisse après les situations, et la retenue de garantie à
// libérer. Le DGD est un champ du marché (`lot_entreprises`, migration 086).

const TH = { fontSize: 10, fontWeight: 600, color: '#9C9591', letterSpacing: '0.05em', textTransform: 'uppercase', padding: '8px 10px', textAlign: 'right', whiteSpace: 'nowrap', background: 'white', borderBottom: '0.5px solid rgba(0,0,0,0.1)' }
const TD = { fontSize: 12, padding: '6px 10px', textAlign: 'right', whiteSpace: 'nowrap', borderBottom: '0.5px solid rgba(0,0,0,0.06)' }
const CHAMP = { minHeight: 0, height: 28, padding: '0 6px', fontSize: 12, border: '0.5px solid rgba(0,0,0,0.12)', borderRadius: 2, background: '#FAFAF9', boxSizing: 'border-box' }
const euro = (v) => (v === null || v === undefined ? '—' : formatEurosCentimes(v) ?? '—')

function ChampMontant({ valeur, desactive, onEnregistrer }) {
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
    <input inputMode="decimal" value={texte} disabled={desactive} placeholder="—"
      onChange={e => setTexte(e.target.value)} onBlur={valider}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
      style={{ ...CHAMP, width: 120, textAlign: 'right', borderColor: erreur ? '#B8412C' : 'rgba(0,0,0,0.12)', background: desactive ? 'transparent' : '#FAFAF9' }} />
  )
}

function ChampDate({ valeur, desactive, onEnregistrer }) {
  return (
    <input type="date" value={valeur ?? ''} disabled={desactive}
      onChange={e => onEnregistrer(e.target.value || null)}
      style={{ ...CHAMP, width: 130, background: desactive ? 'transparent' : '#FAFAF9' }} />
  )
}

export function OngletFinChantier({ suivi, lectureSeule, modifierMarche }) {
  const { lignes, totaux } = suivi
  if (lignes.length === 0) {
    return <p style={{ padding: 24, fontSize: 13, color: '#9C9591', textAlign: 'center' }}>Aucun lot — configurez d'abord les lots dans Entreprises &amp; Lots.</p>
  }

  return (
    <div style={{ flex: 1, overflow: 'auto', padding: '12px 14px' }}>
      <div style={{ overflowX: 'auto', background: 'white', border: '0.5px solid rgba(0,0,0,0.08)' }}>
        <table style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead>
            <tr>
              <th style={{ ...TH, textAlign: 'left' }}>Lot / Entreprise</th>
              <th style={TH}>Marché actualisé HT</th>
              <th style={TH}>Situations cumulées HT</th>
              <th style={TH}>DGD montant HT</th>
              <th style={TH}>Reçu le</th>
              <th style={TH}>Transmis le</th>
              <th style={TH} title="DGD moins les situations déjà réglées">Solde HT</th>
              <th style={TH}>Garantie</th>
              <th style={TH} title="Retenue prélevée sur les situations, à libérer à la fin de la garantie">Retenue à libérer</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map(l => {
              const leId = l.lot.lot_entreprise_id
              const desactive = lectureSeule || !leId
              const ecrire = (champs) => modifierMarche(leId, champs)
              return (
                <tr key={l.lot_id}>
                  <td style={{ ...TD, textAlign: 'left', whiteSpace: 'normal', minWidth: 200 }}>
                    <div style={{ fontWeight: 500, color: '#1F1B17' }}>{libelleNumeroLot(l.lot)}</div>
                    <div style={{ fontSize: 11, color: '#9C9591' }}>{l.lot.entreprise?.raison_sociale ?? 'Sans entreprise : à attribuer dans Entreprises & Lots'}</div>
                  </td>
                  <td style={{ ...TD, fontWeight: 500 }}>{euro(l.marche_ht)}</td>
                  <td style={TD}>{euro(l.cumul_ht)}</td>
                  <td style={TD}>
                    <ChampMontant key={String(l.dgd_ht)} valeur={l.dgd_ht} desactive={desactive}
                      onEnregistrer={(n) => ecrire({ dgd_montant_ht: n })} />
                  </td>
                  <td style={TD}><ChampDate valeur={l.dgd_recu_le} desactive={desactive} onEnregistrer={(d) => ecrire({ dgd_recu_le: d })} /></td>
                  <td style={TD}><ChampDate valeur={l.dgd_transmis_le} desactive={desactive} onEnregistrer={(d) => ecrire({ dgd_transmis_le: d })} /></td>
                  <td style={{ ...TD, fontWeight: 500, color: l.solde_ht === null ? 'rgba(0,0,0,0.2)' : l.solde_ht < 0 ? '#B8412C' : '#1F1B17' }}>{euro(l.solde_ht)}</td>
                  <td style={{ ...TD, fontSize: 11, color: '#5E5854' }}>{libelleGarantie(l.garantie, l.retenue_pct)}</td>
                  <td style={{ ...TD, color: '#92400E' }}>{l.garantie === 'retenue' ? euro(l.retenue_a_liberer) : '—'}</td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr style={{ background: '#F4F9F5' }}>
              <td style={{ ...TD, textAlign: 'left', fontWeight: 600 }}>TOTAL</td>
              <td style={{ ...TD, fontWeight: 600 }}>{euro(totaux.marche_ht)}</td>
              <td style={{ ...TD, fontWeight: 600 }}>{euro(totaux.cumul_ht)}</td>
              <td style={{ ...TD, fontWeight: 600 }}>{euro(totaux.dgd_ht)}</td>
              <td style={TD} />
              <td style={TD} />
              <td style={{ ...TD, fontWeight: 600 }}>{euro(totaux.solde_ht)}</td>
              <td style={TD} />
              <td style={{ ...TD, fontWeight: 600, color: '#92400E' }}>{euro(totaux.retenue_totale)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p style={{ fontSize: 11, color: '#9C9591', marginTop: 8 }}>
        Le solde est le DGD moins les situations de travaux saisies. Le type de garantie et le taux de TVA se règlent dans Entreprises &amp; Lots, avec le marché du lot.
      </p>
    </div>
  )
}
