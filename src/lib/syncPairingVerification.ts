/**
 * Six-digit code both screens show while a pairing waits for approval, grouped as "418 207". Core
 * derives it per claim from both sides' secrets and the certificate the claimant pinned, so a
 * request from another device, or one passing through a different computer, shows another code.
 * See docs/sync/pairing-protocol.md.
 */
export function formatVerificationCode(code: string | null | undefined): string {
  const digits = (code ?? "").replace(/\D/g, "");
  if (digits.length !== 6) return "";
  return `${digits.slice(0, 3)} ${digits.slice(3)}`;
}
