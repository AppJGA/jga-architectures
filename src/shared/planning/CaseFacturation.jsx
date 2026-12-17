import { ReceiptEuro } from 'lucide-react'
import { ACCENT } from '../../facturation/constantes'

// La case « Lancer une facturation à l'issue de cette échéance » (migration
// 091), commune aux deux plannings et au calendrier des rendus. Une échéance
// cochée apparaît dans la bulle « Facturation » de l'administration.
// `compacte` : la pastille d'une ligne d'échéance ; sinon la case avec son texte.

export function CaseFacturation({ coche, onChange, compacte = false, desactivee = false }) {
  if (compacte) {
    return (
      <button type="button" role="checkbox" aria-checked={coche} disabled={desactivee}
        onClick={() => onChange(!coche)}
        title={coche ? 'Facturation à lancer à l’issue de cette échéance — cliquer pour retirer' : 'Lancer une facturation à l’issue de cette échéance'}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0,
          padding: '3px 7px', borderRadius: 3, fontSize: 11, fontWeight: 600, cursor: desactivee ? 'default' : 'pointer',
          border: coche ? `1px solid ${ACCENT}` : '0.5px dashed rgba(0,0,0,0.25)',
          background: coche ? ACCENT : 'white', color: coche ? 'white' : '#9C9591',
          opacity: desactivee ? 0.6 : 1,
        }}>
        <ReceiptEuro size={12} /> {coche ? 'À facturer' : 'Facturer ?'}
      </button>
    )
  }
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#1F1B17', cursor: desactivee ? 'default' : 'pointer', minHeight: 32 }}>
      <input type="checkbox" checked={coche} disabled={desactivee} onChange={(e) => onChange(e.target.checked)}
        style={{ width: 16, height: 16, minHeight: 0, accentColor: ACCENT, cursor: 'inherit' }} />
      <ReceiptEuro size={15} style={{ color: ACCENT, flexShrink: 0 }} />
      Lancer une facturation à l’issue de cette échéance
    </label>
  )
}

/** Le € sur l'étiquette d'une échéance du planning (blanc sur sa couleur). */
export function IconeFacturation() {
  return <ReceiptEuro size={11} strokeWidth={2} aria-label="facturation à lancer" />
}
