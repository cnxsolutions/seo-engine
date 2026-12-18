// ─────────────────────────────────────────────────────────────────────────────
// Network guard (R12) — which addresses are the public Internet
// docs/cadrage-leads.md R12 (P3)
// ─────────────────────────────────────────────────────────────────────────────
//
// A domain picked by a stranger can point anywhere: at the server itself, at
// the indexer logged into the owner's Google account, at the other application
// of the VPS, at the host's metadata service (169.254.169.254). What the
// crawler reads there would end up on a PUBLIC audit page. So an address is
// refused unless it is plainly on the Internet.
//
// IPv4: everything except the special-purpose blocks of the IANA registry.
// IPv6: only global unicast (2000::/3) — which already leaves out loopback,
// unique local (fc00::/7), link-local (fe80::/10), multicast, the IPv4-mapped
// and NAT64 forms — minus the blocks inside it that are not plain Internet:
// 2001::/23 (Teredo among them), documentation, and 6to4 (2002::/16), whose
// address carries an IPv4 one that could be private.

import { BlockList, isIP } from 'node:net'

const SPECIAL_IPV4: ReadonlyArray<[string, number]> = [
  ['0.0.0.0', 8], //        « this network »
  ['10.0.0.0', 8], //       private
  ['100.64.0.0', 10], //    carrier-grade NAT
  ['127.0.0.0', 8], //      loopback
  ['169.254.0.0', 16], //   link-local — the cloud metadata service lives here
  ['172.16.0.0', 12], //    private — Docker's bridge networks among them
  ['192.0.0.0', 24], //     IETF protocol assignments
  ['192.0.2.0', 24], //     documentation
  ['192.88.99.0', 24], //   6to4 relay (deprecated)
  ['192.168.0.0', 16], //   private
  ['198.18.0.0', 15], //    benchmarking
  ['198.51.100.0', 24], //  documentation
  ['203.0.113.0', 24], //   documentation
  ['224.0.0.0', 4], //      multicast
  ['240.0.0.0', 4], //      reserved, broadcast included
]

const SPECIAL_IPV6_IN_GLOBAL: ReadonlyArray<[string, number]> = [
  ['2001::', 23], //    IETF protocol assignments, Teredo included
  ['2001:db8::', 32], // documentation
  ['2002::', 16], //    6to4
  ['3fff::', 20], //    documentation
]

const blockedV4 = new BlockList()
for (const [network, prefix] of SPECIAL_IPV4) blockedV4.addSubnet(network, prefix, 'ipv4')

const globalV6 = new BlockList()
globalV6.addSubnet('2000::', 3, 'ipv6')

const blockedV6 = new BlockList()
for (const [network, prefix] of SPECIAL_IPV6_IN_GLOBAL) blockedV6.addSubnet(network, prefix, 'ipv6')

/** True only for an address of the public Internet. Anything unreadable is refused. */
export function isPublicAddress(address: string): boolean {
  try {
    switch (isIP(address)) {
      case 4:
        return !blockedV4.check(address, 'ipv4')
      case 6:
        return globalV6.check(address, 'ipv6') && !blockedV6.check(address, 'ipv6')
      default:
        return false
    }
  } catch {
    // A zone index (fe80::1%eth0) or any form BlockList cannot read.
    return false
  }
}
