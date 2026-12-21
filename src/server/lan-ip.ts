import type { NetworkInterfaceInfo } from "node:os";

// Docker bridges, VMs and VPNs: phones on the party Wi-Fi cannot reach these.
const VIRTUAL_INTERFACE = /^(docker|br-|veth|virbr|vboxnet|vmnet|utun|tun|tap|wg|zt|tailscale)/i;

/** Picks the address phones on the LAN can open: the first IPv4 address of a physical interface. */
export function pickLanIp(interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>): string {
  for (const [name, addrs] of Object.entries(interfaces)) {
    if (VIRTUAL_INTERFACE.test(name)) continue;
    for (const a of addrs ?? []) if (a.family === "IPv4" && !a.internal) return a.address;
  }
  return "localhost";
}
