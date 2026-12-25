import { redirect } from 'next/navigation'

/** The list of campaigns: the home page says where each one stands. */
export default function CampaignsRedirect() {
  redirect('/dashboard')
}
