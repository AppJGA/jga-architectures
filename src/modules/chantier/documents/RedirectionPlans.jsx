import { Navigate, useParams } from 'react-router-dom'

// L'ancien module « Plans » est devenu « Documents » (migration 095) : les
// anciens liens mènent au dossier « Plans » du nouveau module.
export default function RedirectionPlans() {
  const { affaireId } = useParams()
  return <Navigate replace to={`/affaires/${affaireId}/documents?dossier=plans`} />
}
