import { describe, expect, it } from 'vitest'
import { serverValues } from '@/lib/settings/server-env'
import { DEFAULT_FROM, readEmailConfig } from './config'

const PRODUCTION_ENV = {
  NODE_ENV: 'production',
  SMTP_HOST: 'smtp.example.net',
  SMTP_PORT: '465',
  SMTP_USER: 'contact@cnx-solutions.fr',
  SMTP_PASSWORD: 'secret',
  OPERATOR_EMAIL: 'contact@cnx-solutions.fr',
  APP_PUBLIC_URL: 'https://seo.cnx-solutions.fr/',
}

/** As before this lot: the server's .env, read through the fallback of lib/settings. */
const fromServer = (env: Record<string, string | undefined>) => readEmailConfig(serverValues('email', env), env)

describe('readEmailConfig — depuis le .env du serveur', () => {
  it('lit la configuration de production', () => {
    expect(fromServer(PRODUCTION_ENV)).toEqual({
      ok: true,
      config: {
        smtp: { host: 'smtp.example.net', port: 465, secure: true, auth: { user: 'contact@cnx-solutions.fr', pass: 'secret' } },
        from: DEFAULT_FROM,
        operatorEmail: 'contact@cnx-solutions.fr',
        publicUrl: 'https://seo.cnx-solutions.fr',
      },
    })
  })

  it('ne fait rien partir sans hôte SMTP', () => {
    expect(fromServer({ ...PRODUCTION_ENV, SMTP_HOST: '' }).ok).toBe(false)
  })

  it('refuse hors production un SMTP qui n’est pas local : aucun envoi réel depuis un poste', () => {
    const result = fromServer({ ...PRODUCTION_ENV, NODE_ENV: 'development' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toContain('seul un serveur d’envoi local')
  })

  it('accepte le Mailpit local, sans identifiants, avec les liens sur localhost', () => {
    expect(fromServer({ NODE_ENV: 'development', SMTP_HOST: '127.0.0.1', SMTP_PORT: '54325' })).toEqual({
      ok: true,
      config: {
        smtp: { host: '127.0.0.1', port: 54325, secure: false, auth: null },
        from: DEFAULT_FROM,
        operatorEmail: null,
        publicUrl: 'http://localhost:3000',
      },
    })
  })

  it('prend le port 587 quand SMTP_PORT est absent', () => {
    const result = fromServer({ ...PRODUCTION_ENV, SMTP_PORT: undefined })
    expect(result.ok && result.config.smtp).toMatchObject({ port: 587, secure: false })
  })

  it('exige en production une adresse publique en https', () => {
    expect(fromServer({ ...PRODUCTION_ENV, APP_PUBLIC_URL: undefined }).ok).toBe(false)
    expect(fromServer({ ...PRODUCTION_ENV, APP_PUBLIC_URL: 'http://seo.cnx-solutions.fr' }).ok).toBe(false)
  })

  it('refuse un identifiant sans mot de passe, et un port invalide', () => {
    expect(fromServer({ ...PRODUCTION_ENV, SMTP_PASSWORD: '' }).ok).toBe(false)
    expect(fromServer({ ...PRODUCTION_ENV, SMTP_PORT: 'abc' }).ok).toBe(false)
  })
})

describe('readEmailConfig — depuis Paramètres', () => {
  const env = { NODE_ENV: 'production', APP_PUBLIC_URL: 'https://seo.cnx-solutions.fr' }

  it('lit les valeurs typées de l’écran', () => {
    const result = readEmailConfig(
      { host: 'smtp.ecran.test', port: 587, secure: false, user: 'u', password: 'p', from: 'CNX <a@b.test>', operatorEmail: 'cnx@b.test' },
      env,
    )
    expect(result).toEqual({
      ok: true,
      config: {
        smtp: { host: 'smtp.ecran.test', port: 587, secure: false, auth: { user: 'u', pass: 'p' } },
        from: 'CNX <a@b.test>',
        operatorEmail: 'cnx@b.test',
        publicUrl: 'https://seo.cnx-solutions.fr',
      },
    })
  })

  it('hors production, l’écran ne fait pas plus partir que le .env : seul le local passe', () => {
    const result = readEmailConfig({ host: 'smtp.ecran.test', port: 587, secure: false }, { NODE_ENV: 'development' })
    expect(result.ok).toBe(false)
  })
})
