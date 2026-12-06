//! Pairing cryptography shared by the host (syncd), the desktop client and Epigraph Core on Android.
//!
//! Two independent mechanisms live here; `docs/sync/pairing-protocol.md` describes the protocol and
//! the Kotlin port (`epigraph.sync.core.pairing.PairingCrypto`) must produce the same bytes. The
//! shared test vectors at the bottom of this file are asserted on both sides.
//!
//! 1. **PIN pairing (SRP-6a).** The six-digit PIN never crosses the network. Both sides run SRP-6a
//!    (RFC 5054 math, 2048-bit group, SHA-256) with the PIN as password, then prove the shared key
//!    with HMAC confirmations bound to the host's TLS certificate fingerprint. A relay that terminates
//!    TLS with its own certificate makes the host reject the client proof, and a fake host learns
//!    nothing it can test offline: each run is one online guess.
//! 2. **Claim verification code (commit-reveal).** Every claim commits to a client nonce before the
//!    host picks its nonce; the six-digit code mixes both nonces, the certificate fingerprint, the
//!    session and the device id. Both screens show it so the person approves the exact device.

use hmac::{Hmac, Mac};
use num_bigint::BigUint;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

/// RFC 5054 Appendix A, 2048-bit group (generator 2).
pub const SRP_2048_N_HEX: &str = concat!(
    "AC6BDB41324A9A9BF166DE5E1389582FAF72B6651987EE07FC3192943DB56050",
    "A37329CBB4A099ED8193E0757767A13DD52312AB4B03310DCD7F48A9DA04FD50",
    "E8083969EDB767B0CF6095179A163AB3661A05FBD5FAAAE82918A9962F0B93B8",
    "55F97993EC975EEAA80D740ADBF4FF747359D041D5C33EA71D281E446B14773B",
    "CA97B43A23FB801676BD207A436C6481F1D2B9078717461A5B9D32E688F87748",
    "544523B524B0D57D5EA77A2775D2ECFA032CFBDBF52FB3786160279004E57AE6",
    "AF874E7303CE53299CCC041C7BC308D82A5698F3A8D0C38271AE35F8E9DBFBB6",
    "94B5C803D89F7AE435DE236D525F54759B65E372FCD68EF20FA7111F9E4AFF73",
);
pub const SRP_2048_G: u32 = 2;

/// SRP user name. The PIN is the only secret; the name only separates this use of SRP.
pub const PIN_PAKE_IDENTITY: &str = "epigraph-pin";
pub const PIN_PAKE_DOMAIN: &str = "epigraph/pairing-pin-pake/v1";
pub const PIN_PAKE_CLIENT_LABEL: &str = "client";
pub const PIN_PAKE_HOST_LABEL: &str = "host";
pub const PIN_PAKE_SALT_LEN: usize = 16;
pub const PIN_PAKE_SECRET_LEN: usize = 32;

pub const CLAIM_COMMIT_DOMAIN: &str = "epigraph/pairing-commit/v1";
pub const CLAIM_CODE_DOMAIN: &str = "epigraph/pairing-code/v1";
pub const CLAIM_NONCE_LEN: usize = 32;
pub const VERIFICATION_CODE_DIGITS: usize = 6;

type HmacSha256 = Hmac<Sha256>;

/// SRP group parameters with the hash that `k`, `x`, `u` and `K` use.
pub struct SrpGroup<D: Digest> {
    pub n: BigUint,
    pub g: BigUint,
    _digest: std::marker::PhantomData<D>,
}

impl<D: Digest> SrpGroup<D> {
    pub fn new(n_hex: &str, g: u32) -> Self {
        Self {
            n: BigUint::parse_bytes(n_hex.as_bytes(), 16).expect("SRP group prime must be hex"),
            g: BigUint::from(g),
            _digest: std::marker::PhantomData,
        }
    }

    pub fn len(&self) -> usize {
        self.n.to_bytes_be().len()
    }

    /// Left-pads to the byte length of N (RFC 5054 `PAD`).
    pub fn pad(&self, value: &BigUint) -> Vec<u8> {
        let raw = value.to_bytes_be();
        let mut padded = vec![0u8; self.len().saturating_sub(raw.len())];
        padded.extend_from_slice(&raw);
        padded
    }

    fn hash(parts: &[&[u8]]) -> Vec<u8> {
        let mut digest = D::new();
        for part in parts {
            digest.update(part);
        }
        digest.finalize().to_vec()
    }

    /// k = H(N | PAD(g))
    pub fn k(&self) -> BigUint {
        BigUint::from_bytes_be(&Self::hash(&[&self.n.to_bytes_be(), &self.pad(&self.g)]))
    }

    /// x = H(s | H(I | ":" | P))
    pub fn x(&self, salt: &[u8], identity: &str, password: &str) -> BigUint {
        let inner = Self::hash(&[identity.as_bytes(), b":", password.as_bytes()]);
        BigUint::from_bytes_be(&Self::hash(&[salt, &inner]))
    }

    /// v = g^x % N
    pub fn verifier(&self, x: &BigUint) -> BigUint {
        self.g.modpow(x, &self.n)
    }

    /// A = g^a % N
    pub fn client_public(&self, a: &BigUint) -> BigUint {
        self.g.modpow(a, &self.n)
    }

    /// B = (k*v + g^b) % N
    pub fn host_public(&self, b: &BigUint, v: &BigUint) -> BigUint {
        (self.k() * v + self.g.modpow(b, &self.n)) % &self.n
    }

    /// u = H(PAD(A) | PAD(B))
    pub fn u(&self, a_pub: &BigUint, b_pub: &BigUint) -> BigUint {
        BigUint::from_bytes_be(&Self::hash(&[&self.pad(a_pub), &self.pad(b_pub)]))
    }

    /// Client premaster secret: S = (B - k*g^x) ^ (a + u*x) % N
    pub fn client_premaster(
        &self,
        b_pub: &BigUint,
        a: &BigUint,
        x: &BigUint,
        u: &BigUint,
    ) -> BigUint {
        let kgx = (self.k() * self.g.modpow(x, &self.n)) % &self.n;
        let base = ((b_pub % &self.n) + &self.n - kgx) % &self.n;
        base.modpow(&(a + u * x), &self.n)
    }

    /// Host premaster secret: S = (A * v^u) ^ b % N
    pub fn host_premaster(
        &self,
        a_pub: &BigUint,
        v: &BigUint,
        u: &BigUint,
        b: &BigUint,
    ) -> BigUint {
        ((a_pub * v.modpow(u, &self.n)) % &self.n).modpow(b, &self.n)
    }

    /// A public value is usable only when it is in [1, N-1].
    pub fn is_valid_public(&self, value: &BigUint) -> bool {
        let zero = BigUint::from(0u32);
        *value != zero && *value < self.n
    }
}

pub fn pin_pake_group() -> SrpGroup<Sha256> {
    SrpGroup::new(SRP_2048_N_HEX, SRP_2048_G)
}

/// Length-prefixed concatenation: each field is a 4-byte big-endian length followed by its bytes.
pub fn length_prefixed(fields: &[&[u8]]) -> Vec<u8> {
    let mut out = Vec::new();
    for field in fields {
        out.extend_from_slice(&(field.len() as u32).to_be_bytes());
        out.extend_from_slice(field);
    }
    out
}

/// Certificate fingerprints are compared and hashed as lowercase hex without surrounding space.
pub fn normalize_fingerprint(raw: &str) -> String {
    raw.trim().to_ascii_lowercase()
}

pub fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

pub fn from_hex(raw: &str) -> Option<Vec<u8>> {
    let raw = raw.trim();
    if raw.len() % 2 != 0 {
        return None;
    }
    (0..raw.len())
        .step_by(2)
        .map(|index| u8::from_str_radix(raw.get(index..index + 2)?, 16).ok())
        .collect()
}

/// Decodes exactly `len` bytes of hex.
pub fn from_hex_exact(raw: &str, len: usize) -> Option<Vec<u8>> {
    from_hex(raw).filter(|bytes| bytes.len() == len)
}

/// Decodes exactly `N` bytes of hex into an array.
pub fn from_hex_array<const N: usize>(raw: &str) -> Option<[u8; N]> {
    from_hex(raw)?.try_into().ok()
}

/// Compares two secrets without leaking where they differ; different lengths are unequal.
pub fn constant_time_eq(left: &[u8], right: &[u8]) -> bool {
    left.len() == right.len() && bool::from(left.ct_eq(right))
}

pub fn random_bytes<const N: usize>() -> [u8; N] {
    let mut bytes = [0u8; N];
    getrandom::getrandom(&mut bytes).expect("the operating system random source failed");
    bytes
}

/// Session key and transcript of one PIN pairing run, after both public values are known.
pub struct PinPakeKeys {
    key: [u8; 32],
    transcript: [u8; 32],
}

impl PinPakeKeys {
    /// K = SHA-256(PAD(S)); transcript = SHA-256(lp(domain, fingerprint, PAD(A), PAD(B), salt)).
    fn derive(
        group: &SrpGroup<Sha256>,
        premaster: &BigUint,
        fingerprint: &str,
        a_pub: &BigUint,
        b_pub: &BigUint,
        salt: &[u8],
    ) -> Self {
        let key: [u8; 32] = Sha256::digest(group.pad(premaster)).into();
        let fingerprint = normalize_fingerprint(fingerprint);
        let transcript: [u8; 32] = Sha256::digest(length_prefixed(&[
            PIN_PAKE_DOMAIN.as_bytes(),
            fingerprint.as_bytes(),
            &group.pad(a_pub),
            &group.pad(b_pub),
            salt,
        ]))
        .into();
        Self { key, transcript }
    }

    fn confirmation(&self, label: &str) -> [u8; 32] {
        let mut mac = HmacSha256::new_from_slice(&self.key).expect("HMAC accepts any key length");
        mac.update(&length_prefixed(&[label.as_bytes(), &self.transcript]));
        mac.finalize().into_bytes().into()
    }

    /// M1 = HMAC-SHA256(K, lp("client", transcript))
    pub fn client_proof(&self) -> [u8; 32] {
        self.confirmation(PIN_PAKE_CLIENT_LABEL)
    }

    /// M2 = HMAC-SHA256(K, lp("host", transcript))
    pub fn host_proof(&self) -> [u8; 32] {
        self.confirmation(PIN_PAKE_HOST_LABEL)
    }

    pub fn verify_client_proof(&self, proof: &[u8]) -> bool {
        bool::from(self.client_proof().ct_eq(proof))
    }

    pub fn verify_host_proof(&self, proof: &[u8]) -> bool {
        bool::from(self.host_proof().ct_eq(proof))
    }
}

/// Host side of one PIN pairing run: everything needed to check the client's proof.
pub struct PinPakeHostRun {
    pub salt: Vec<u8>,
    pub b_pub: BigUint,
    pub keys: PinPakeKeys,
}

/// Starts the host side for the client's `A`, with a fresh salt and private value.
pub fn pin_pake_host_start(
    pin: &str,
    host_fingerprint: &str,
    a_pub: &BigUint,
) -> Option<PinPakeHostRun> {
    pin_pake_host_start_with(
        pin,
        host_fingerprint,
        a_pub,
        &random_bytes::<PIN_PAKE_SALT_LEN>(),
        &BigUint::from_bytes_be(&random_bytes::<PIN_PAKE_SECRET_LEN>()),
    )
}

pub fn pin_pake_host_start_with(
    pin: &str,
    host_fingerprint: &str,
    a_pub: &BigUint,
    salt: &[u8],
    b: &BigUint,
) -> Option<PinPakeHostRun> {
    let group = pin_pake_group();
    if !group.is_valid_public(a_pub) {
        return None;
    }
    let x = group.x(salt, PIN_PAKE_IDENTITY, pin);
    let v = group.verifier(&x);
    let b_pub = group.host_public(b, &v);
    let u = group.u(a_pub, &b_pub);
    if u == BigUint::from(0u32) {
        return None;
    }
    let premaster = group.host_premaster(a_pub, &v, &u, b);
    let keys = PinPakeKeys::derive(&group, &premaster, host_fingerprint, a_pub, &b_pub, salt);
    Some(PinPakeHostRun {
        salt: salt.to_vec(),
        b_pub,
        keys,
    })
}

/// Client side of one PIN pairing run, created before the host answers.
pub struct PinPakeClient {
    a: BigUint,
    pub a_pub: BigUint,
}

impl PinPakeClient {
    pub fn new() -> Self {
        Self::with_secret(BigUint::from_bytes_be(
            &random_bytes::<PIN_PAKE_SECRET_LEN>(),
        ))
    }

    pub fn with_secret(a: BigUint) -> Self {
        let a_pub = pin_pake_group().client_public(&a);
        Self { a, a_pub }
    }

    /// Hex of PAD(A), as sent to the host.
    pub fn a_pub_hex(&self) -> String {
        to_hex(&pin_pake_group().pad(&self.a_pub))
    }

    /// Derives the keys for the host's answer. `pinned_fingerprint` is the certificate the client's
    /// TLS connection was pinned to, so the proof only verifies at the host holding that certificate.
    pub fn finish(
        &self,
        pin: &str,
        pinned_fingerprint: &str,
        salt: &[u8],
        b_pub: &BigUint,
    ) -> Option<PinPakeKeys> {
        let group = pin_pake_group();
        if !group.is_valid_public(b_pub) {
            return None;
        }
        let u = group.u(&self.a_pub, b_pub);
        if u == BigUint::from(0u32) {
            return None;
        }
        let x = group.x(salt, PIN_PAKE_IDENTITY, pin);
        let premaster = group.client_premaster(b_pub, &self.a, &x, &u);
        Some(PinPakeKeys::derive(
            &group,
            &premaster,
            pinned_fingerprint,
            &self.a_pub,
            b_pub,
            salt,
        ))
    }
}

impl Default for PinPakeClient {
    fn default() -> Self {
        Self::new()
    }
}

/// Parses a public value sent as the hex of PAD(value) (exactly the byte length of N).
pub fn parse_pin_pake_public(raw: &str) -> Option<BigUint> {
    let group = pin_pake_group();
    let bytes = from_hex_exact(raw, group.len())?;
    let value = BigUint::from_bytes_be(&bytes);
    group.is_valid_public(&value).then_some(value)
}

pub fn pin_pake_public_hex(value: &BigUint) -> String {
    to_hex(&pin_pake_group().pad(value))
}

/// commitment = SHA-256(lp("epigraph/pairing-commit/v1", nonce))
pub fn claim_commitment(client_nonce: &[u8]) -> [u8; 32] {
    Sha256::digest(length_prefixed(&[
        CLAIM_COMMIT_DOMAIN.as_bytes(),
        client_nonce,
    ]))
    .into()
}

/// Six decimal digits both screens show for one claim:
/// SHA-256(lp(domain, fingerprint, sessionId, deviceId, commitment, hostNonce, clientNonce)),
/// first four bytes as a big-endian integer, modulo 10^6, zero padded.
pub fn claim_verification_code(
    fingerprint: &str,
    session_id: &str,
    device_id: &str,
    commitment: &[u8],
    host_nonce: &[u8],
    client_nonce: &[u8],
) -> String {
    let fingerprint = normalize_fingerprint(fingerprint);
    let digest = Sha256::digest(length_prefixed(&[
        CLAIM_CODE_DOMAIN.as_bytes(),
        fingerprint.as_bytes(),
        session_id.as_bytes(),
        device_id.as_bytes(),
        commitment,
        host_nonce,
        client_nonce,
    ]));
    let value = u32::from_be_bytes([digest[0], digest[1], digest[2], digest[3]]) % 1_000_000;
    format!("{value:06}")
}

/// Client half of the commit-reveal: a fresh nonce and its commitment.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ClaimVerificationSecret {
    pub nonce: [u8; CLAIM_NONCE_LEN],
    pub commitment: [u8; 32],
}

impl ClaimVerificationSecret {
    pub fn new() -> Self {
        Self::from_nonce(random_bytes::<CLAIM_NONCE_LEN>())
    }

    pub fn from_nonce(nonce: [u8; CLAIM_NONCE_LEN]) -> Self {
        Self {
            nonce,
            commitment: claim_commitment(&nonce),
        }
    }

    pub fn nonce_hex(&self) -> String {
        to_hex(&self.nonce)
    }

    pub fn commitment_hex(&self) -> String {
        to_hex(&self.commitment)
    }
}

impl Default for ClaimVerificationSecret {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RFC5054_1024_N_HEX: &str = concat!(
        "EEAF0AB9ADB38DD69C33F80AFA8FC5E86072618775FF3C0B9EA2314C9C256576",
        "D674DF7496EA81D3383B4813D692C6E0E0D5D8E250B98BE48E495C1D6089DAD1",
        "5DC7D7B46154D6B6CE8EF4AD69B15D4982559B297BCF1885C529F566660E57EC",
        "68EDBC3C05726CC02FD4CBF4976EAA9AFD5138FE8376435B9FC61D2FC0EB06E3",
    );

    fn big(hex: &str) -> BigUint {
        BigUint::parse_bytes(hex.replace(' ', "").as_bytes(), 16).unwrap()
    }

    fn hex_upper(value: &BigUint) -> String {
        format!("{value:X}")
    }

    /// RFC 5054 Appendix B (SHA-1, 1024-bit group): the SRP math matches the standard.
    #[test]
    fn srp_math_matches_rfc5054_appendix_b() {
        let group: SrpGroup<sha1::Sha1> = SrpGroup::new(RFC5054_1024_N_HEX, 2);
        let salt = from_hex("BEB25379D1A8581EB5A727673A2441EE").unwrap();
        let a = big("60975527 035CF2AD 1989806F 0407210B C81EDC04 E2762A56 AFD529DD DA2D4393");
        let b = big("E487CB59 D31AC550 471E81F0 0F6928E0 1DDA08E9 74A004F4 9E61F5D1 05284D20");

        assert_eq!(
            hex_upper(&group.k()),
            "7556AA045AEF2CDD07ABAF0F665C3E818913186F"
        );
        let x = group.x(&salt, "alice", "password123");
        assert_eq!(hex_upper(&x), "94B7555AABE9127CC58CCF4993DB6CF84D16C124");
        let v = group.verifier(&x);
        assert_eq!(
            hex_upper(&v),
            "7E273DE8696FFC4F4E337D05B4B375BEB0DDE1569E8FA00A9886D8129BADA1F1822223CA1A605B530E379BA4729FDC59F105B4787E5186F5C671085A1447B52A48CF1970B4FB6F8400BBF4CEBFBB168152E08AB5EA53D15C1AFF87B2B9DA6E04E058AD51CC72BFC9033B564E26480D78E955A5E29E7AB245DB2BE315E2099AFB"
        );
        let a_pub = group.client_public(&a);
        assert_eq!(
            hex_upper(&a_pub),
            "61D5E490F6F1B79547B0704C436F523DD0E560F0C64115BB72557EC44352E8903211C04692272D8B2D1A5358A2CF1B6E0BFCF99F921530EC8E39356179EAE45E42BA92AEACED825171E1E8B9AF6D9C03E1327F44BE087EF06530E69F66615261EEF54073CA11CF5858F0EDFDFE15EFEAB349EF5D76988A3672FAC47B0769447B"
        );
        let b_pub = group.host_public(&b, &v);
        assert_eq!(
            hex_upper(&b_pub),
            "BD0C61512C692C0CB6D041FA01BB152D4916A1E77AF46AE105393011BAF38964DC46A0670DD125B95A981652236F99D9B681CBF87837EC996C6DA04453728610D0C6DDB58B318885D7D82C7F8DEB75CE7BD4FBAA37089E6F9C6059F388838E7A00030B331EB76840910440B1B27AAEAEEB4012B7D7665238A8E3FB004B117B58"
        );
        let u = group.u(&a_pub, &b_pub);
        assert_eq!(hex_upper(&u), "CE38B9593487DA98554ED47D70A7AE5F462EF019");
        let premaster = "B0DC82BABCF30674AE450C0287745E7990A3381F63B387AAF271A10D233861E359B48220F7C4693C9AE12B0A6F67809F0876E2D013800D6C41BB59B6D5979B5C00A172B4A2A5903A0BDCAF8A709585EB2AFAFA8F3499B200210DCC1F10EB33943CD67FC88A2F39A4BE5BEC4EC0A3212DC346D7E474B29EDE8A469FFECA686E5A";
        assert_eq!(
            hex_upper(&group.client_premaster(&b_pub, &a, &x, &u)),
            premaster
        );
        assert_eq!(
            hex_upper(&group.host_premaster(&a_pub, &v, &u, &b)),
            premaster
        );
    }

    /// Shared production vector. `PairingCryptoTest` on Android asserts the same values.
    pub(crate) const VECTOR_PIN: &str = "418207";
    pub(crate) const VECTOR_FINGERPRINT: &str =
        "9F86D081884C7D659A2FEAA0C55AD015A3BF4F1B2B0B822CD15D6C15B0F00A08";
    pub(crate) const VECTOR_SALT_HEX: &str = "000102030405060708090a0b0c0d0e0f";
    pub(crate) const VECTOR_A_HEX: &str =
        "1111111111111111111111111111111111111111111111111111111111111111";
    pub(crate) const VECTOR_B_HEX: &str =
        "2222222222222222222222222222222222222222222222222222222222222222";

    #[test]
    fn pin_pake_runs_agree_and_bind_the_fingerprint() {
        let client = PinPakeClient::with_secret(big(VECTOR_A_HEX));
        let salt = from_hex(VECTOR_SALT_HEX).unwrap();
        let host = pin_pake_host_start_with(
            VECTOR_PIN,
            VECTOR_FINGERPRINT,
            &client.a_pub,
            &salt,
            &big(VECTOR_B_HEX),
        )
        .unwrap();

        let client_keys = client
            .finish(
                VECTOR_PIN,
                &VECTOR_FINGERPRINT.to_ascii_lowercase(),
                &salt,
                &host.b_pub,
            )
            .unwrap();
        assert!(host.keys.verify_client_proof(&client_keys.client_proof()));
        assert!(client_keys.verify_host_proof(&host.keys.host_proof()));

        let wrong_pin = client
            .finish("418208", VECTOR_FINGERPRINT, &salt, &host.b_pub)
            .unwrap();
        assert!(!host.keys.verify_client_proof(&wrong_pin.client_proof()));

        let relayed = client
            .finish(VECTOR_PIN, &"0".repeat(64), &salt, &host.b_pub)
            .unwrap();
        assert!(!host.keys.verify_client_proof(&relayed.client_proof()));
    }

    #[test]
    fn pin_pake_matches_the_shared_vector() {
        let client = PinPakeClient::with_secret(big(VECTOR_A_HEX));
        let salt = from_hex(VECTOR_SALT_HEX).unwrap();
        let host = pin_pake_host_start_with(
            VECTOR_PIN,
            VECTOR_FINGERPRINT,
            &client.a_pub,
            &salt,
            &big(VECTOR_B_HEX),
        )
        .unwrap();
        let keys = client
            .finish(VECTOR_PIN, VECTOR_FINGERPRINT, &salt, &host.b_pub)
            .unwrap();

        let a_pub = client.a_pub_hex();
        let b_pub = pin_pake_public_hex(&host.b_pub);
        let m1 = to_hex(&keys.client_proof());
        let m2 = to_hex(&keys.host_proof());
        println!("A={a_pub}\nB={b_pub}\nM1={m1}\nM2={m2}");
        assert_eq!(sha_hex(&a_pub), VECTOR_A_PUB_SHA256);
        assert_eq!(sha_hex(&b_pub), VECTOR_B_PUB_SHA256);
        assert_eq!(m1, VECTOR_M1);
        assert_eq!(m2, VECTOR_M2);
    }

    fn sha_hex(value: &str) -> String {
        to_hex(&Sha256::digest(value.as_bytes()))
    }

    // Frozen, and cross-checked against an independent Python implementation; Android asserts
    // the same values. The public values are long, so the vector pins their SHA-256 instead.
    const VECTOR_A_PUB_SHA256: &str =
        "36143b1a00923da64decb21f819f954d2454f8ffad1be9aa7c8b4db887b77fed";
    const VECTOR_B_PUB_SHA256: &str =
        "9265570319558c368e5fde5f1d8e38141c77330404526c22d54e2ef66d289e8a";
    const VECTOR_M1: &str = "63ff4c9b90ea8d4b3a0debc97a86c8ace4787059cbd03d2ff42976b23991cd9c";
    const VECTOR_M2: &str = "030b0407fd1d34a1dcb44d6f8d1490bfc140fca4a9fd5c84f58ee7369490e86d";

    pub(crate) const VECTOR_SESSION_ID: &str = "bootstrap-0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
    pub(crate) const VECTOR_DEVICE_ID: &str = "android-7f3e2a";
    const VECTOR_CLIENT_NONCE: [u8; 32] = [0x33; 32];
    const VECTOR_HOST_NONCE: [u8; 32] = [0x44; 32];

    #[test]
    fn claim_verification_matches_the_shared_vector() {
        let secret = ClaimVerificationSecret::from_nonce(VECTOR_CLIENT_NONCE);
        let code = claim_verification_code(
            VECTOR_FINGERPRINT,
            VECTOR_SESSION_ID,
            VECTOR_DEVICE_ID,
            &secret.commitment,
            &VECTOR_HOST_NONCE,
            &secret.nonce,
        );
        println!("commitment={} code={code}", secret.commitment_hex());
        assert_eq!(secret.commitment_hex(), VECTOR_COMMITMENT);
        assert_eq!(code, VECTOR_CODE);
        assert_eq!(code.len(), VERIFICATION_CODE_DIGITS);

        let other_device = claim_verification_code(
            VECTOR_FINGERPRINT,
            VECTOR_SESSION_ID,
            "android-other",
            &secret.commitment,
            &VECTOR_HOST_NONCE,
            &secret.nonce,
        );
        assert_ne!(other_device, code);
    }

    const VECTOR_COMMITMENT: &str =
        "66ae40eac2ce57f2c195e52c45a2b3d49d0842262e630de6a14321a54c855e8b";
    const VECTOR_CODE: &str = "963951";

    #[test]
    fn hex_helpers_reject_malformed_input() {
        assert_eq!(from_hex("0a0B"), Some(vec![0x0a, 0x0b]));
        assert_eq!(from_hex("abc"), None);
        assert_eq!(from_hex("zz"), None);
        assert_eq!(from_hex_exact("0a0b", 3), None);
        assert!(parse_pin_pake_public("00").is_none());
        assert!(parse_pin_pake_public(&"00".repeat(256)).is_none());
        assert!(parse_pin_pake_public(&"ff".repeat(256)).is_none());
    }
}
