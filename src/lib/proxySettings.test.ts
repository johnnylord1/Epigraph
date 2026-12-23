import { describe, expect, it } from "vitest";

import { normalizeSocksProxyInput, parseSocksAddress } from "./proxySettings";

const valid = {
  enabled: true,
  host: " 127.0.0.1 ",
  port: " 1080 ",
  version: 5,
  username: "",
  password: "",
};

describe("SOCKS address field", () => {
  it.each([
    ["127.0.0.1:9050", { host: "127.0.0.1", port: "9050" }],
    [" proxy.local ", { host: "proxy.local", port: "1080" }],
    ["[::1]:1081", { host: "[::1]", port: "1081" }],
    ["socks5://127.0.0.1:1081", { host: "127.0.0.1", port: "1081" }],
    ["fe80::1", { host: "fe80::1", port: "1080" }],
  ])("reads %s", (text, address) => expect(parseSocksAddress(text)).toEqual(address));

  it.each(["not an address", "http://127.0.0.1:1080", "127.0.0.1:70000", "127.0.0.1:", ""])(
    "refuses %s", (text) => expect(parseSocksAddress(text)).toBeNull());
});

describe("SOCKS proxy configuration", () => {
  it("normalizes a valid anonymous proxy", () => {
    expect(normalizeSocksProxyInput(valid)).toMatchObject({ host: "127.0.0.1", port: "1080", version: 5 });
  });

  it("accepts disabled incomplete settings without sending credentials", () => {
    expect(normalizeSocksProxyInput({ ...valid, enabled: false, host: "", port: "" }).enabled).toBe(false);
  });

  it.each([
    [{ ...valid, host: "" }, "host"],
    [{ ...valid, port: "0" }, "port"],
    [{ ...valid, port: "65536" }, "port"],
    [{ ...valid, port: "not-a-port" }, "port"],
    [{ ...valid, version: 6 }, "version"],
    [{ ...valid, username: "user" }, "together"],
    [{ ...valid, password: "secret" }, "together"],
  ])("rejects invalid enabled configuration", (input, message) => {
    expect(() => normalizeSocksProxyInput(input)).toThrow(message);
  });
});
