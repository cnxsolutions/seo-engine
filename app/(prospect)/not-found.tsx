import { AuthShell } from '@/components/AuthShell'
import { LEADS_PRIVACY_PATH } from '@/lib/leads/gate'

/** An unknown or expired link of a prospect: « not found », and nothing to go back to but CNX's address. */
export default function ProspectNotFound() {
  return (
    <AuthShell
      eyebrow="Erreur 404"
      title="Ce lien ne mène à rien"
      intro="Il est peut-être incomplet, ou il a expiré. Pour toute question, écrivez-nous à contact@cnx-solutions.fr."
      privacyHref={LEADS_PRIVACY_PATH}
    />
  )
}
