import type { Metadata } from 'next'
import { BrandMark } from '@/components/BrandMark'
import { CNX_CONTACT } from '@/lib/leads/audit-text'

export const metadata: Metadata = { title: { absolute: 'Vos données et vos droits · CNX Solutions' } }
// Rendered per request: the CSP nonce of the prospecting pages (proxy.ts) can only reach a page built at the request.
export const dynamic = 'force-dynamic'

/**
 * /confidentialite — the privacy policy of the prospects (RGPD-2, R8), the
 * page the first e-mail links to. Public on the prospecting name
 * (lib/leads/gate.ts). It says in plain words what docs/leads-rgpd.md § 1
 * records: who, why, what, from where, how long, to whom, and the rights.
 * Change one, change the other.
 */
export default function ProspectPrivacyPage() {
  return (
    <main id="contenu" className="prospect">
      <div className="prospect__inner">
        <p className="prospect__brand">
          <BrandMark size="sm" />
          <span>CNX Solutions</span>
        </p>
        <article className="prospect__card prospect-policy" aria-labelledby="policy-title">
          <p className="eyebrow">Vos données</p>
          <h1 id="policy-title" className="prospect__title">Vos données et vos droits</h1>
          <p className="prospect__text">
            CNX Solutions écrit à des entreprises pour leur proposer la création de leur site, son référencement et des
            logiciels sur mesure. Voici ce que nous faisons de leurs données, et comment vous y opposer.
          </p>

          <h2>Qui</h2>
          <p>CNX Solutions, responsable du traitement. Pour toute question : <a href={`mailto:${CNX_CONTACT}`}>{CNX_CONTACT}</a>.</p>

          <h2>Pourquoi, et sur quelle base</h2>
          <p>
            Proposer à une entreprise la création de son site, son référencement et des logiciels sur mesure. Ce traitement repose sur notre intérêt légitime à prospecter des professionnels, pour une offre en rapport
            avec leur activité.
          </p>

          <h2>Quelles données</h2>
          <ul>
            <li>Le nom de l’entreprise, son numéro, son activité, sa forme juridique, l’adresse de son siège et sa date de création ;</li>
            <li>son site : son nom de domaine et ce que ses pages publiques affichent (titres, textes, numéro d’entreprise) ;</li>
            <li>sa place, sa note et ses avis dans les résultats publics de Google Maps ou, pour une boutique en ligne, sa place dans ceux de Google ;</li>
            <li>les notes que Google donne à son site quand il le teste sur téléphone (PageSpeed Insights) ;</li>
            <li>l’adresse e-mail que l’entreprise publie sur son site, avec la page où elle figure ;</li>
            <li>nos messages, vos réponses, et votre opposition si vous l’exprimez.</li>
          </ul>
          <p>Aucune donnée sur les dirigeants, aucune adresse devinée, aucun suivi d’ouverture de nos e-mails.</p>

          <h2>D’où elles viennent</h2>
          <p>
            De sources publiques : les registres officiels des entreprises (Insee, INPI), la liste des noms de domaine en
            .fr (source : Afnic), le site de l’entreprise et les résultats publics de Google et de Google Maps.
          </p>

          <h2>Combien de temps</h2>
          <ul>
            <li>Trois ans au plus après notre dernier contact (notre dernier message, votre réponse ou votre première visite de l’audit), puis effacement automatique ;</li>
            <li>en cas d’opposition, votre adresse est effacée sur-le-champ. Seuls une empreinte de l’adresse et le numéro de l’entreprise sont gardés sans limite de durée, pour ne jamais vous réécrire ; les informations sur l’entreprise suivent la règle des trois ans.</li>
          </ul>

          <h2>À qui elles vont</h2>
          <p>
            À CNX Solutions seulement. Nos prestataires techniques les traitent pour notre compte : l’hébergement de la
            base de données (Supabase), notre serveur, l’envoi des e-mails (Brevo), et la lecture du texte public du site
            par un modèle d’intelligence artificielle (OpenAI ou Anthropic), sans adresse e-mail ni numéro de téléphone.
            Pour tester la vitesse du site, Google n’en reçoit que l’adresse web. Pour lire les résultats de Google sur une
            boutique en ligne, SerpApi ne reçoit que le produit cherché et l’adresse web du site.
            Nous ne les vendons ni ne les louons à personne.
          </p>

          <h2>Vos droits</h2>
          <p>
            Vous pouvez à tout moment vous opposer à nos messages, en un clic, par le lien au bas de chacun d’eux. Vous
            pouvez aussi demander l’accès à vos données, leur rectification ou leur effacement, en écrivant à{' '}
            <a href={`mailto:${CNX_CONTACT}`}>{CNX_CONTACT}</a>. Si vous estimez que vos droits ne sont pas respectés,
            vous pouvez adresser une réclamation à la CNIL (<a href="https://www.cnil.fr">cnil.fr</a>).
          </p>
        </article>
      </div>
    </main>
  )
}
