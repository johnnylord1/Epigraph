export interface SocksProxyInput {
  enabled: boolean;
  host: string;
  port: string;
  version: number;
  username: string;
  password: string;
}

export interface NormalizedSocksProxyInput extends SocksProxyInput {
  port: string;
  version: 4 | 5;
}

/** Reads "host", "host:port" and "[::1]:port", with or without "socks5://"; a bare IPv6 address keeps its colons. Null when it is none of them. */
export function parseSocksAddress(value: string): { host: string; port: string } | null {
  const text = value.trim().replace(/^socks[45]?[ah]?:\/\//i, "");
  const match = text.match(/^(\[[0-9a-f:.]+\]|[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?)(?::(\d{1,5}))?$/i);
  if (match) {
    const port = match[2] ?? "1080";
    return Number(port) >= 1 && Number(port) <= 65535 ? { host: match[1], port } : null;
  }
  return /^[0-9a-f:.]+$/i.test(text) && text.split(":").length > 2 ? { host: text, port: "1080" } : null;
}

export function normalizeSocksProxyInput(input: SocksProxyInput): NormalizedSocksProxyInput {
  const normalized = {
    enabled: input.enabled,
    host: input.host.trim(),
    port: input.port.trim(),
    version: input.version,
    username: input.username.trim(),
    password: input.password.trim(),
  };

  if (normalized.version !== 4 && normalized.version !== 5) {
    throw new Error("SOCKS version must be 4 or 5.");
  }
  if (!normalized.enabled) return normalized as NormalizedSocksProxyInput;
  if (!normalized.host) throw new Error("SOCKS host is required when the proxy is enabled.");
  if (!/^\d+$/.test(normalized.port)) throw new Error("SOCKS port must be a number between 1 and 65535.");
  const port = Number(normalized.port);
  if (port < 1 || port > 65535) throw new Error("SOCKS port must be a number between 1 and 65535.");
  if (Boolean(normalized.username) !== Boolean(normalized.password)) {
    throw new Error("SOCKS username and password must be provided together.");
  }

  return normalized as NormalizedSocksProxyInput;
}
