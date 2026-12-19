import { describe, expect, it } from 'vitest'
import { isPublicAddress } from './public-address'

describe('isPublicAddress — refuse tout ce qui n est pas Internet (R12)', () => {
  it.each([
    // Les cas du cadrage.
    ['127.0.0.1', 'bouclage'],
    ['127.255.255.254', 'bouclage, fin de plage'],
    ['10.0.0.1', '10/8'],
    ['10.255.255.255', '10/8, fin de plage'],
    ['172.16.0.1', '172.16/12'],
    ['172.31.255.255', '172.16/12, fin de plage'],
    ['172.18.0.3', 'reseau Docker par defaut (l indexer)'],
    ['192.168.1.1', '192.168/16'],
    ['169.254.169.254', 'metadonnees de l hebergeur'],
    ['::1', 'bouclage IPv6'],
    ['fc00::1', 'fc00::/7'],
    ['fd12:3456:789a::1', 'fc00::/7, adresse locale unique'],
    // Les autres plages speciales.
    ['0.0.0.0', 'ce reseau'],
    ['100.64.0.1', 'NAT des operateurs'],
    ['192.0.0.8', 'attributions IETF'],
    ['192.0.2.10', 'documentation'],
    ['198.18.0.1', 'bancs de mesure'],
    ['198.51.100.7', 'documentation'],
    ['203.0.113.9', 'documentation'],
    ['224.0.0.251', 'multicast'],
    ['255.255.255.255', 'diffusion'],
    ['::', 'adresse non specifiee'],
    ['fe80::1', 'lien local IPv6'],
    ['fec0::1', 'site local IPv6'],
    ['ff02::1', 'multicast IPv6'],
    ['::ffff:127.0.0.1', 'IPv4 en notation IPv6'],
    ['::ffff:10.0.0.1', 'IPv4 privee en notation IPv6'],
    ['::127.0.0.1', 'IPv4 compatible (obsolete)'],
    ['64:ff9b::a00:1', 'NAT64 vers 10.0.0.1'],
    ['2002:a00:1::1', '6to4 vers 10.0.0.1'],
    ['2001:0:4136:e378::1', 'Teredo'],
    ['2001:db8::1', 'documentation IPv6'],
  ])('refuse %s (%s)', (address) => {
    expect(isPublicAddress(address)).toBe(false)
  })

  it.each([
    ['93.184.215.14', 'IPv4 publique'],
    ['8.8.8.8', 'IPv4 publique'],
    ['172.15.255.255', 'juste avant 172.16/12'],
    ['172.32.0.0', 'juste apres 172.16/12'],
    ['100.63.255.255', 'juste avant le NAT des operateurs'],
    ['169.253.255.255', 'juste avant le lien local'],
    ['2606:4700:4700::1111', 'IPv6 publique'],
    ['2a01:4f8::1', 'IPv6 publique'],
    ['2001:4860:4860::8888', 'IPv6 publique hors 2001::/23'],
  ])('laisse passer %s (%s)', (address) => {
    expect(isPublicAddress(address)).toBe(true)
  })

  it.each([['localhost'], ['127.000.000.001'], ['fe80::1%eth0'], [''], ['not an address']])('refuse ce qui n est pas une adresse lisible : %s', (value) => {
    expect(isPublicAddress(value)).toBe(false)
  })
})
