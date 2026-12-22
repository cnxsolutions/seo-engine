import { describe, expect, it } from 'vitest'
import { automaticPause, brevoOutcome, dailyCap, isSendingTime, parisMidnight, passAllowance, rateWindowStart, withoutAddresses } from './sending'

// Paris is UTC+1 in winter: 2026-12-21 is a Monday.
const monday = (time: string) => new Date(`2026-12-21T${time}+01:00`)

describe('dailyCap (R10)', () => {
  it('starts at 20, the first day of sending included', () => {
    expect(dailyCap(null, '2026-12-21')).toBe(20)
    expect(dailyCap('2026-12-21', '2026-12-21')).toBe(20)
    expect(dailyCap('2026-12-21', '2026-12-27')).toBe(20)
  })

  it('climbs a step a week, up to 50 and no further', () => {
    expect(dailyCap('2026-12-01', '2026-12-08')).toBe(30)
    expect(dailyCap('2026-12-01', '2026-12-15')).toBe(40)
    expect(dailyCap('2026-12-01', '2026-12-22')).toBe(50)
    expect(dailyCap('2025-01-01', '2026-12-22')).toBe(50)
  })
})

describe('sending hours', () => {
  it('sends on weekdays from 9:00 to 18:00, Paris time', () => {
    expect(isSendingTime(monday('08:59'))).toBe(false)
    expect(isSendingTime(monday('09:00'))).toBe(true)
    expect(isSendingTime(monday('17:59'))).toBe(true)
    expect(isSendingTime(monday('18:00'))).toBe(false)
    expect(isSendingTime(new Date('2026-12-19T10:00:00+01:00'))).toBe(false) // Saturday
    expect(isSendingTime(new Date('2026-12-20T10:00:00+01:00'))).toBe(false) // Sunday
  })

  it('reads the hour in Paris, whatever the server clock says', () => {
    // 08:30 UTC is 09:30 in Paris.
    expect(isSendingTime(new Date('2026-12-21T08:30:00Z'))).toBe(true)
  })
  it('sends nothing on a public holiday, even a weekday', () => {
    expect(isSendingTime(new Date('2026-12-24T10:00:00+01:00'))).toBe(true) // Thursday
    expect(isSendingTime(new Date('2026-12-25T10:00:00+01:00'))).toBe(false) // Friday, Christmas
    expect(isSendingTime(new Date('2027-01-01T10:00:00+01:00'))).toBe(false) // Friday, New Year
    expect(isSendingTime(new Date('2027-05-06T10:00:00+02:00'))).toBe(false) // Thursday, Ascension
    expect(isSendingTime(new Date('2027-05-07T10:00:00+02:00'))).toBe(true)
  })
})

describe('passAllowance', () => {
  it('spreads the cap over the passes left in the day', () => {
    // 9:00: 54 passes left for 20 e-mails, one at a time.
    expect(passAllowance(20, 0, monday('09:00'))).toBe(1)
    // 17:00: 6 passes left for 18 e-mails.
    expect(passAllowance(20, 2, monday('17:00'))).toBe(3)
    // The last pass sends what is left.
    expect(passAllowance(20, 15, monday('17:55'))).toBe(5)
  })

  it('sends nothing once the cap is reached, or outside sending hours', () => {
    expect(passAllowance(20, 20, monday('10:00'))).toBe(0)
    expect(passAllowance(20, 25, monday('10:00'))).toBe(0)
    expect(passAllowance(20, 0, monday('19:00'))).toBe(0)
    expect(passAllowance(20, 0, new Date('2026-12-25T10:00:00+01:00'))).toBe(0)
  })
})

describe('automaticPause (MAIL-6)', () => {
  it('stops above 3 % of bounces', () => {
    expect(automaticPause({ sent: 100, bounced: 3, complained: 0 })).toBeNull()
    expect(automaticPause({ sent: 100, bounced: 4, complained: 0 })).toBe('bounces')
  })

  it('stops at the first complaint below a thousand sends, and names it before the bounces', () => {
    expect(automaticPause({ sent: 40, bounced: 0, complained: 1 })).toBe('complaints')
    expect(automaticPause({ sent: 40, bounced: 10, complained: 1 })).toBe('complaints')
    expect(automaticPause({ sent: 2000, bounced: 0, complained: 2 })).toBeNull()
  })

  it('says nothing without a send', () => {
    expect(automaticPause({ sent: 0, bounced: 1, complained: 1 })).toBeNull()
  })

  it('reads the last thirty days', () => {
    expect(rateWindowStart('2026-12-21')).toBe('2026-11-21T00:00:00Z')
  })
})

describe('brevoOutcome', () => {
  it('counts what reached nobody as a bounce, a spam report as a complaint', () => {
    expect(brevoOutcome('hard_bounce')).toBe('bounced')
    expect(brevoOutcome('invalid_email')).toBe('bounced')
    expect(brevoOutcome('blocked')).toBe('bounced')
    expect(brevoOutcome('spam')).toBe('complained')
    expect(brevoOutcome('unsubscribed')).toBe('opposed')
  })

  it('ignores what Brevo retries or what tracks the reader', () => {
    for (const event of ['soft_bounce', 'deferred', 'delivered', 'request', 'opened', 'click', 'unique_opened', 'proxy_open', 'error', '']) {
      expect(brevoOutcome(event)).toBeNull()
    }
  })
})

describe('parisMidnight', () => {
  it('starts the day at midnight in Paris, winter and summer time', () => {
    expect(parisMidnight('2026-12-21')).toBe('2026-12-21T00:00:00+01:00')
    expect(parisMidnight('2026-07-14')).toBe('2026-07-14T00:00:00+02:00')
  })

  it('keeps the offset of the night on the days the time changes', () => {
    expect(parisMidnight('2026-03-29')).toBe('2026-03-29T00:00:00+01:00')
    expect(parisMidnight('2026-10-25')).toBe('2026-10-25T00:00:00+02:00')
  })
})

describe('withoutAddresses (R14)', () => {
  it('masks an address quoted by a refusal, whatever surrounds it', () => {
    expect(withoutAddresses('550 5.1.1 <jean.dupont@plomberie.fr>: Recipient address rejected')).toBe(
      '550 5.1.1 <<adresse>>: Recipient address rejected',
    )
    expect(withoutAddresses('to a.b+c@x.fr, then d@y.com')).toBe('to <adresse>, then <adresse>')
    expect(withoutAddresses('Connection timeout')).toBe('Connection timeout')
  })
})
