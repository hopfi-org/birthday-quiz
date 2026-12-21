import type { NetworkInterfaceInfo } from "node:os";
import { describe, expect, it } from "vitest";
import { pickLanIp } from "../../src/server/lan-ip.ts";

const v4 = (address: string, internal = false) =>
  ({ address, family: "IPv4", internal }) as NetworkInterfaceInfo;

describe("pickLanIp", () => {
  it("skips Docker bridges and VPNs listed before the Wi-Fi address", () => {
    expect(
      pickLanIp({
        lo: [v4("127.0.0.1", true)],
        docker0: [v4("172.17.0.1")],
        "br-1a2b": [v4("172.18.0.1")],
        tun0: [v4("10.8.0.2")],
        wlan0: [v4("192.168.1.20")],
      }),
    ).toBe("192.168.1.20");
  });

  it("falls back to localhost when there is no LAN address", () => {
    expect(pickLanIp({ lo: [v4("127.0.0.1", true)], docker0: [v4("172.17.0.1")] })).toBe("localhost");
  });
});
