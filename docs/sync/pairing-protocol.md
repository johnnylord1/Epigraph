# Pairing protocol

This document describes the current Epigraph Desktop and Android pairing flows. The wire protocol
version remains `1`.

## Trust paths

### QR and bootstrap bundle

The QR bundle carries the desktop TLS certificate's SHA-256 fingerprint. Android pins TLS requests
to that fingerprint and checks that the bootstrap payload names the same certificate. This trust
path is unchanged. A current desktop and phone also compare the per-claim verification code below
before the desktop approves the device. A pairing PIN is not needed for QR pairing.

### PIN and LAN discovery

LAN discovery advertises the desktop name, endpoint and `tls_sha256` fingerprint through mDNS.
Those discovery records are unauthenticated: another host can advertise the same name and its own
fingerprint, so it may appear as a duplicate. The phone pins its TLS connection to the advertised
fingerprint, then uses the PIN PAKE below. A host that does not know the PIN cannot prove the shared
key or return a bootstrap bundle. The former four-digit check, derived from FNV-1a of the
certificate fingerprint modulo 10,000 and shown with discovery and older pairing flows, was
removed. It did not identify the device asking to pair; an attacker could also choose an mDNS
fingerprint and force a collision in that check.

The six-digit PIN is derived from the session's random pairing code and never sent over the network.
The pairing code is six OS-random bytes encoded as twelve uppercase hexadecimal characters. The
PIN is the first four bytes of `SHA-256(pairingCode)` interpreted as an unsigned big-endian integer,
modulo `1,000,000`, padded to six decimal digits.

## PIN PAKE

PIN exchange uses SRP-6a PAKE with the RFC 5054 2048-bit group, generator `2`, SHA-256 and identity
`epigraph-pin`. Public values are left-padded to the group's 256-byte length and encoded as 512 hex
characters. Both requests use TLS pinned to the fingerprint learned from the QR bundle or mDNS.

1. `POST /v1/pairing/pin/start`

   Request:

   ```json
   {"clientPublic":"<512 hex>","clientVersion":"<version>","clientProtocolVersion":1}
   ```

   Response:

   ```json
   {"pakeId":"<attempt id>","salt":"<32 hex>","hostPublic":"<512 hex>"}
   ```

2. `POST /v1/pairing/pin/confirm`

   Request:

   ```json
   {"pakeId":"<attempt id>","clientProof":"<64 hex>"}
   ```

   Response:

   ```json
   {"hostProof":"<64 hex>","bootstrap":{}}
   ```

   The phone verifies `hostProof` before using `bootstrap`, then checks that its certificate
   fingerprint and server identity match the discovered host. A fake host without the PIN cannot
   finish the PAKE. Each completed attempt tests one PIN guess; failed proofs count toward the host's
   rate limit.

The derivations use `PAD` for a 256-byte left-padded SRP integer and `lp(x, ...)` for each field
encoded as a four-byte big-endian byte length followed by the field bytes:

```text
K  = SHA-256(PAD(S))
T  = SHA-256(lp("epigraph/pairing-pin-pake/v1", lowercase fingerprint,
               PAD(A), PAD(B), salt))
M1 = HMAC-SHA-256(K, lp("client", T))
M2 = HMAC-SHA-256(K, lp("host", T))
```

Here `A` and `B` are the client and host SRP public values, `S` is the SRP premaster secret, and
`M1`/`M2` are the client and host key confirmations.

## Per-claim approval code

QR and PIN flows both continue through the same claim and desktop-approval step. Current clients
use commit-reveal so both screens show a code tied to this specific device claim:

1. The claiming client creates a random 32-byte nonce `nD` and sends the claim with
   `verificationCommitment = SHA-256(lp("epigraph/pairing-commit/v1", nD))`.
2. The host replies with status `awaiting_verification`, `claimedDeviceId` and a random 32-byte
   `hostNonce` (`nH`).
3. The client resends the claim with the same commitment and `verificationNonce = nD`. The host
   checks the reveal, stores the claim, and proceeds to `pending_approval` (or the normal
   `approved` flow if it was already approved).

Both sides derive the six-digit code as follows:

```text
digest = SHA-256(lp("epigraph/pairing-code/v1", lowercase fingerprint, sessionId,
                    deviceId, commitment, nH, nD))
code = first 4 bytes of digest as unsigned big-endian integer modulo 1,000,000,
       padded to six digits
```

The desktop shows “<device> wants to pair”, the code grouped like `418 207`, and **Deny** / **Pair**;
**Pair** stays disabled until the code arrives. The phone shows “Waiting for approval…” with the
same code and tells the user to select **Pair** only if the desktop shows it. A matching code binds
the approval prompt to the device that made the claim.

The host reuses a commitment idempotently. Once the nonce has been revealed, a different
commitment returns `409 PAIRING_VERIFICATION_MISMATCH`; a claim with no commitment returns
`426 CLIENT_VERSION_TOO_OLD`.

## Errors and troubleshooting

| HTTP | Error | Meaning and action |
| --- | --- | --- |
| 404 | `PAIRING_PIN_NO_SESSION` | No pairing is open. Reopen **Add device** on the desktop. |
| 404 | `PAIRING_PIN_ATTEMPT_NOT_FOUND` | The PAKE attempt expired or is unknown. Enter the PIN again. |
| 404 | `PAIRING_PIN_NOT_FOUND` | The PIN proof did not match an open pairing. Check the PIN and retry. |
| 409 | `PAIRING_PIN_LOCKED` | Eight failed proofs in 60 seconds lock PIN pairing and expire open sessions. Reopen **Add device** on the desktop to start a fresh session. |
| 409 | `PAIRING_VERIFICATION_MISMATCH` | The claim no longer matches the code already revealed. Deny the request, reopen pairing, and start again. Approve only when both screens show the same code. |
| 410 | `PAIRING_SESSION_EXPIRED` | The pairing session closed. Reopen **Add device** and start again. |
| 426 | `CLIENT_VERSION_TOO_OLD` | Update the client that initiated pairing. Current desktop rejects old claim requests, checks client versions on PIN start, and returns this status from the retired PIN resolver. |

If Android reports **“Update Epigraph on the desktop to pair with a PIN. The QR code still works.”**,
the desktop does not implement the PIN PAKE routes yet. Update Desktop to use PIN pairing, or scan
the QR code. If the phone and the desktop show different codes, do not approve: select **Deny** on
the desktop and restart pairing.

## Compatibility and limitations

- `EPIGRAPH_SYNCD_PROTOCOL_VERSION` remains `1`. Already-paired devices keep their existing tokens
  and continue working.
- Old Android or Desktop clients acting as the device that initiates a claim receive
  `426 CLIENT_VERSION_TOO_OLD` when the claim omits the commitment. Old versions also receive 426
  when starting PIN pairing. `POST /v1/pairing/pin/resolve` always returns 426; it is retired because
  it returned the bootstrap bundle to anyone who supplied the PIN.
- A new phone can still QR-pair with an older desktop. That desktop ignores the added claim fields,
  so the approval flow has no verification code. A new phone using PIN against an older desktop
  sees a missing `pin/start` route (`404` or `405`); Android maps this to
  `HOST_UPGRADE_REQUIRED` and shows the update message above.
- The first device to commit a claim wins the session. Someone holding the QR or PIN secret can
  occupy the open session; the desktop can reopen pairing to create another one.
- A spoofed mDNS host with the same displayed name may appear as a duplicate entry, but without the
  PIN it cannot complete the PAKE.

## Shared test vectors

The Rust and Android pairing crypto tests assert these same vectors.

### PIN PAKE

```text
PIN         = 418207
fingerprint = 9F86D081884C7D659A2FEAA0C55AD015A3BF4F1B2B0B822CD15D6C15B0F00A08
salt        = 000102030405060708090a0b0c0d0e0f
a           = 0x11 repeated 32 bytes
b           = 0x22 repeated 32 bytes
M1          = 63ff4c9b90ea8d4b3a0debc97a86c8ace4787059cbd03d2ff42976b23991cd9c
M2          = 030b0407fd1d34a1dcb44d6f8d1490bfc140fca4a9fd5c84f58ee7369490e86d
```

### Claim code

```text
sessionId   = bootstrap-0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b
deviceId    = android-7f3e2a
nD          = 0x33 repeated 32 bytes
nH          = 0x44 repeated 32 bytes
commitment  = 66ae40eac2ce57f2c195e52c45a2b3d49d0842262e630de6a14321a54c855e8b
code        = 963951
```

Implementation and test references: [desktop PAKE](../../src-tauri/src/syncd/pairing_crypto.rs),
[desktop pairing routes](../../src-tauri/src/syncd/routes/pairing.rs),
[Android PAKE](../../mobile/app/src/main/java/epigraph/sync/core/pairing/PairingCrypto.kt), and
[Android crypto vectors](../../mobile/app/src/test/java/epigraph/sync/core/pairing/PairingCryptoTest.kt).
