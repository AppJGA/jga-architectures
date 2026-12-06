import { useState } from 'react'
import { Check } from 'lucide-react'
import { GROUPES_FIN_CHANTIER, lignesFinChantier } from './finChantierLogique'
import { libelleLot } from './oprLogique'

// ─── OPR · « Réception, réserves, DOE » ──────────────────────────────────────
//
// Une ligne par lot : réception, levée des réserves et DOE, comme le second
// onglet du tableau Excel de l'agence. Les dates que les PV de l'OPR
// connaissent déjà s'affichent en gris (« d'après le PV ») ; une saisie les
// remplace, et vider la case revient à celle du PV.

const TH = { fontSize: 10, fontWeight: 600, color: '#9C9591', letterSpacing: '0.04em', textTransform: 'uppercase', padding: '8px 8px', textAlign: 'left', background: 'white', borderBottom: '0.5px solid rgba(0,0,0,0.1)', verticalAlign: 'bottom', minWidth: 120 }
const TD = { fontSize: 12, padding: '6px 8px', borderBottom: '0.5px solid rgba(0,0,0,0.06)', verticalAlign: 'top' }
const CHAMP = { minHeight: 0, height: 30, padding: '0 6px', fontSize: 12, border: '0.5px solid rgba(0,0,0,0.12)', borderRadius: 2, boxSizing: 'border-box', width: '100%' }
const GROUPE_COULEUR = ['#E8602C', '#2A8A4E', '#1B3A5C']

function Case({ champ, valeur, desactive, onEnregistrer }) {
  const [texte, setTexte] = useState(valeur.deduite ? '' : valeur.valeur ?? '')
  const style = {
    ...CHAMP,
    background: desactive ? 'transparent' : valeur.deduite ? '#F4F2EF' : '#FAFAF9',
    color: valeur.deduite ? '#9C9591' : '#1F1B17',
    fontStyle: valeur.deduite ? 'italic' : 'normal',
  }
  const titre = valeur.deduite ? 'D’après le PV de l’OPR — saisissez une valeur pour la remplacer' : undefined

  if (champ.type === 'reserves') {
    return (
      <select value={valeur.valeur ?? ''} disabled={desactive} title={titre} style={style}
        onChange={e => onEnregistrer(e.target.value || null)}>
        <option value="">—</option>
        <option value="avec">Avec réserves</option>
        <option value="sans">Sans réserves</option>
      </select>
    )
  }
  if (champ.type === 'texte') {
    return (
      <input value={texte} disabled={desactive} placeholder="—" style={{ ...style, minWidth: 140 }}
        onChange={e => setTexte(e.target.value)}
        onBlur={() => { if ((texte.trim() || null) !== (valeur.valeur ?? null)) onEnregistrer(texte.trim() || null) }}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
    )
  }
  return (
    <input type="date" value={valeur.valeur ?? ''} disabled={desactive} title={titre} style={style}
      onChange={e => onEnregistrer(e.target.value || null)} />
  )
}

export function FinChantierOpr({ opr, lots, lectureSeule }) {
  const [erreur, setErreur] = useState(null)
  if (opr.finChantier === null) {
    return <p style={{ fontSize: 14, color: '#5E5854' }}>Ce tableau demande la migration 086 dans Supabase.</p>
  }
  const lignes = lignesFinChantier(lots, opr.finChantier, opr.pvs ?? [], opr.visites)
  if (lignes.length === 0) {
    return <p style={{ fontSize: 13, color: '#5E5854' }}>Aucun lot dans cette affaire (module Entreprises &amp; Lots).</p>
  }

  const enregistrer = async (lotId, cle, valeur) => {
    setErreur(null)
    try { await opr.ecrireFinChantier(lotId, { [cle]: valeur }) } catch (e) { setErreur(e.message ?? 'Enregistrement impossible.') }
  }

  return (
    <div>
      {erreur && <p role="alert" style={{ fontSize: 13, color: '#B8412C', margin: '0 0 10px' }}>{erreur}</p>}
      <div style={{ overflowX: 'auto', background: 'white', border: '0.5px solid rgba(0,0,0,0.08)' }}>
        <table style={{ borderCollapse: 'separate', borderSpacing: 0, width: '100%' }}>
          <thead>
            <tr>
              <th rowSpan={2} style={{ ...TH, position: 'sticky', left: 0, zIndex: 2, minWidth: 200 }}>Lot / Entreprise</th>
              {GROUPES_FIN_CHANTIER.map((g, i) => (
                <th key={g.titre} colSpan={g.champs.length}
                  style={{ ...TH, textAlign: 'center', color: GROUPE_COULEUR[i], borderBottom: `2px solid ${GROUPE_COULEUR[i]}`, fontSize: 11 }}>
                  {g.titre}
                </th>
              ))}
            </tr>
            <tr>
              {GROUPES_FIN_CHANTIER.flatMap(g => g.champs).map(c => (
                <th key={c.cle} style={{ ...TH, textTransform: 'none', letterSpacing: 0, fontWeight: 500, whiteSpace: 'normal' }}>{c.libelle}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lignes.map(({ lot, valeurs, complet }) => (
              <tr key={lot.id}>
                <td style={{ ...TD, position: 'sticky', left: 0, zIndex: 1, background: 'white', minWidth: 200 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 500, color: '#1F1B17' }}>
                    {libelleLot(lot)}
                    {complet && <Check size={13} color="#2A8A4E" aria-label="Fin de chantier complète" />}
                  </div>
                  <div style={{ fontSize: 11, color: '#9C9591' }}>{lot.entreprise ?? ''}</div>
                </td>
                {GROUPES_FIN_CHANTIER.flatMap(g => g.champs).map(c => (
                  <td key={c.cle} style={TD}>
                    <Case key={`${c.cle}-${valeurs[c.cle].valeur}-${valeurs[c.cle].deduite}`}
                      champ={c} valeur={valeurs[c.cle]} desactive={lectureSeule}
                      onEnregistrer={(v) => enregistrer(lot.id, c.cle, v)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p style={{ fontSize: 11, color: '#9C9591', marginTop: 8 }}>
        En gris : date lue dans les procès-verbaux de l’OPR. Une coche suit le lot dont la réception, la levée des réserves (s’il y en avait) et le DOE ont été diffusés.
      </p>
    </div>
  )
}
