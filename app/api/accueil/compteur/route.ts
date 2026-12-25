import { NextResponse } from 'next/server'
import { readHome } from '@/lib/home/read'
import { todoList } from '@/lib/home/state'

export const dynamic = 'force-dynamic'

/**
 * GET /api/accueil/compteur — how many things wait for the operator, for the
 * rail: the same list as the home page, counted.
 *
 *   200 { todo }
 *   500 { error }   the rail keeps its last count
 *
 * Behind the tool's access barrier (proxy.ts), like every /api route.
 */
export async function GET() {
  try {
    return NextResponse.json({ todo: todoList(await readHome()).length })
  } catch (error) {
    console.error('[accueil] compteur :', error instanceof Error ? error.message : error)
    return NextResponse.json({ error: 'Le compteur n’a pas pu être lu.' }, { status: 500 })
  }
}
