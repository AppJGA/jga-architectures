import { Plus, Trash2 } from 'lucide-react'
import { formatEurosCentimes } from '../../../shared/montants'
import { CATEGORIES, CATEGORIES_FINANCIER, ROUGE_PLUS, VERT_MOINS, couleurSens } from './categoriesFinancier'
import { posteVide } from './detailDevisLogique'

// ─── Détail d'un devis, poste par poste ─────────────────────────────────────
//
// Commun à la fenêtre d'une ligne et à la fiche de travaux modificatifs.
// Chaque poste : intitulé, sens (+ / −), montant, catégorie (celle du devis
// tant qu'on n'en choisit pas une autre). Le total se calcule.

const CHAMP = {
  height: 34, minHeight: 0, padding: '0 8px', fontSize: 12.5, color: '#1F1B17', boxSizing: 'border-box',
  border: '0.5px solid rgba(0,0,0,0.15)', borderRadius: 2, backgroundColor: 'white', outline: 'none', minWidth: 0, width: '100%',
}
const ENTETE = { fontSize: 10, fontWeight: 500, color: '#9C9591', letterSpacing: '0.05em', textTransform: 'uppercase' }
const GRILLE = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 34px 110px 104px 28px', gap: 6, alignItems: 'center' }

const signe = (v) => `${v > 0 ? '+' : ''}${formatEurosCentimes(v) ?? '0,00 €'}`

export function DetailDevis({ postes, onChange, categorieDevis, totaux, onAbandonner }) {
  const modifier = (cle, champs) => onChange(postes.map(p => (p.cle === cle ? { ...p, ...champs } : p)))
  return (
    <div style={{ border: '0.5px solid rgba(0,0,0,0.12)', borderRadius: 2, backgroundColor: '#FAFAF9', padding: 10 }}>
      <div style={{ ...GRILLE, marginBottom: 5 }}>
        <span style={ENTETE}>Intitulé</span>
        <span />
        <span style={ENTETE}>Montant HT</span>
        <span style={ENTETE}>Catégorie</span>
        <span />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {postes.map((p, i) => {
          const moins = p.sens === 'moins'
          const cat = CATEGORIES[p.categorie ?? categorieDevis] ?? CATEGORIES.aleas
          return (
            <div key={p.cle} style={GRILLE}>
              <input value={p.intitule} onChange={e => modifier(p.cle, { intitule: e.target.value })}
                placeholder={moins ? 'Ex : Ouvrage non réalisé' : 'Ex : Ouvrage ajouté'} aria-label={`Intitulé du poste ${i + 1}`}
                style={CHAMP} />
              <button type="button" onClick={() => modifier(p.cle, { sens: moins ? 'plus' : 'moins' })}
                title={moins ? 'Moins-value — toucher pour en faire une plus-value' : 'Plus-value — toucher pour en faire une moins-value'}
                aria-label={`Poste ${i + 1} : ${moins ? 'moins-value' : 'plus-value'}`}
                style={{
                  height: 34, minHeight: 0, padding: 0, borderRadius: 2, cursor: 'pointer', fontSize: 18, fontWeight: 700, lineHeight: 1,
                  border: `1px solid ${moins ? VERT_MOINS : ROUGE_PLUS}`, color: moins ? VERT_MOINS : ROUGE_PLUS, background: 'white',
                }}>
                {moins ? '−' : '+'}
              </button>
              <input type="number" min={0} step="0.01" value={p.montant} placeholder="0" aria-label={`Montant du poste ${i + 1}`}
                onChange={e => modifier(p.cle, { montant: e.target.value.replace('-', '') })}
                style={{ ...CHAMP, textAlign: 'right', fontWeight: 700, color: moins ? VERT_MOINS : ROUGE_PLUS }} />
              <select value={p.categorie ?? categorieDevis} aria-label={`Catégorie du poste ${i + 1}`}
                onChange={e => modifier(p.cle, { categorie: e.target.value === categorieDevis ? null : e.target.value })}
                style={{ ...CHAMP, backgroundColor: cat.fond, color: cat.texte, fontSize: 11.5 }}>
                {CATEGORIES_FINANCIER.map(c => <option key={c} value={c}>{CATEGORIES[c].entete}</option>)}
              </select>
              <button type="button" onClick={() => onChange(postes.filter(x => x.cle !== p.cle))}
                title="Retirer ce poste" aria-label={`Retirer le poste ${i + 1}`}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9C9591', padding: 4, minHeight: 0 }}>
                <Trash2 size={14} />
              </button>
            </div>
          )
        })}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 8 }}>
        <button type="button" onClick={() => onChange([...postes, posteVide()])}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', minHeight: 0, borderRadius: 3, border: '0.5px solid #2A8A4E', background: 'white', color: '#2A8A4E', fontSize: 11.5, cursor: 'pointer' }}>
          <Plus size={12} /> Ajouter un poste
        </button>
        <button type="button" onClick={onAbandonner}
          style={{ padding: 0, minHeight: 0, border: 'none', background: 'none', color: '#9C9591', fontSize: 11.5, cursor: 'pointer', textDecoration: 'underline' }}>
          Revenir à un montant global
        </button>
        <span style={{ marginLeft: 'auto', fontSize: 12, color: '#5E5854', whiteSpace: 'nowrap' }}>
          Total du devis : <b style={{ color: couleurSens(totaux.net), fontSize: 13.5 }}>{signe(totaux.net)}</b> HT
        </span>
      </div>
    </div>
  )
}
