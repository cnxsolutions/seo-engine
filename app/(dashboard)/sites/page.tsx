import { redirect } from 'next/navigation'

/**
 * The list of sites (U6): the menu names them, the home page says what each one
 * lacks and finds the disabled ones again, a site's settings hold the rest.
 */
export default function SitesRedirect() {
  redirect('/dashboard')
}
