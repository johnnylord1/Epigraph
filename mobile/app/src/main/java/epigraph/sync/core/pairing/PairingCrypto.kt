package epigraph.sync.core.pairing

import java.math.BigInteger
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * Pairing cryptography shared with the desktop (`src-tauri/src/syncd/pairing_crypto.rs`).
 *
 * Both sides must produce the same bytes; `PairingCryptoTest` asserts the shared vectors the Rust
 * tests assert. `docs/sync/pairing-protocol.md` on the desktop describes the protocol.
 *
 * 1. **PIN pairing (SRP-6a).** The six-digit PIN never crosses the network. Both sides run SRP-6a
 *    (RFC 5054 math, 2048-bit group, SHA-256) with the PIN as password and prove the shared key with
 *    HMAC confirmations bound to the host's TLS certificate fingerprint. A relay that terminates TLS
 *    with its own certificate fails the host's check, and a fake host gets one online guess per run.
 * 2. **Claim verification code (commit-reveal).** Every claim commits to a phone nonce before the
 *    host picks its nonce; the six-digit code mixes both nonces, the fingerprint, the session and the
 *    device id. Both screens show it so the person approves this exact phone.
 */
object PairingCrypto {
    const val PIN_PAKE_IDENTITY = "epigraph-pin"
    const val PIN_PAKE_DOMAIN = "epigraph/pairing-pin-pake/v1"
    const val PIN_PAKE_SECRET_LEN = 32
    const val PIN_PAKE_SALT_LEN = 16
    const val CLAIM_COMMIT_DOMAIN = "epigraph/pairing-commit/v1"
    const val CLAIM_CODE_DOMAIN = "epigraph/pairing-code/v1"
    const val CLAIM_NONCE_LEN = 32
    const val VERIFICATION_CODE_DIGITS = 6

    /** RFC 5054 Appendix A, 2048-bit group (generator 2). */
    const val SRP_2048_N_HEX =
        "AC6BDB41324A9A9BF166DE5E1389582FAF72B6651987EE07FC3192943DB56050" +
            "A37329CBB4A099ED8193E0757767A13DD52312AB4B03310DCD7F48A9DA04FD50" +
            "E8083969EDB767B0CF6095179A163AB3661A05FBD5FAAAE82918A9962F0B93B8" +
            "55F97993EC975EEAA80D740ADBF4FF747359D041D5C33EA71D281E446B14773B" +
            "CA97B43A23FB801676BD207A436C6481F1D2B9078717461A5B9D32E688F87748" +
            "544523B524B0D57D5EA77A2775D2ECFA032CFBDBF52FB3786160279004E57AE6" +
            "AF874E7303CE53299CCC041C7BC308D82A5698F3A8D0C38271AE35F8E9DBFBB6" +
            "94B5C803D89F7AE435DE236D525F54759B65E372FCD68EF20FA7111F9E4AFF73"

    val pinPakeGroup = SrpGroup(BigInteger(SRP_2048_N_HEX, 16), BigInteger.valueOf(2), "SHA-256")

    private val random = SecureRandom()

    fun randomBytes(length: Int): ByteArray = ByteArray(length).also(random::nextBytes)

    /** Each field as a 4-byte big-endian length followed by its bytes. */
    fun lengthPrefixed(vararg fields: ByteArray): ByteArray {
        val buffer = ByteBuffer.allocate(fields.sumOf { it.size + 4 })
        fields.forEach { field ->
            buffer.putInt(field.size)
            buffer.put(field)
        }
        return buffer.array()
    }

    /** Fingerprints are hashed as lowercase hex without surrounding space. */
    fun normalizeFingerprint(raw: String): String = raw.trim().lowercase()

    fun sha256(vararg parts: ByteArray): ByteArray {
        val digest = MessageDigest.getInstance("SHA-256")
        parts.forEach(digest::update)
        return digest.digest()
    }

    fun toHex(bytes: ByteArray): String = buildString(bytes.size * 2) {
        bytes.forEach { byte ->
            append(HEX_DIGITS[(byte.toInt() shr 4) and 0xf])
            append(HEX_DIGITS[byte.toInt() and 0xf])
        }
    }

    fun fromHex(raw: String): ByteArray? {
        val hex = raw.trim()
        if (hex.length % 2 != 0) return null
        val out = ByteArray(hex.length / 2)
        for (index in out.indices) {
            val high = hexValue(hex[index * 2])
            val low = hexValue(hex[index * 2 + 1])
            if (high < 0 || low < 0) return null
            out[index] = ((high shl 4) or low).toByte()
        }
        return out
    }

    // ASCII only: Character.digit would also accept other scripts' digits.
    private fun hexValue(char: Char): Int = when (char) {
        in '0'..'9' -> char - '0'
        in 'a'..'f' -> char - 'a' + 10
        in 'A'..'F' -> char - 'A' + 10
        else -> -1
    }

    fun fromHexExact(raw: String, length: Int): ByteArray? = fromHex(raw)?.takeIf { it.size == length }

    /** Compares secrets without leaking where they differ; different lengths are unequal. */
    fun constantTimeEquals(left: ByteArray, right: ByteArray): Boolean = MessageDigest.isEqual(left, right)

    /** Parses a public value sent as the hex of PAD(value): exactly the byte length of N, in [1, N-1]. */
    fun parsePinPakePublic(raw: String): BigInteger? {
        val bytes = fromHexExact(raw, pinPakeGroup.length) ?: return null
        return BigInteger(1, bytes).takeIf(pinPakeGroup::isValidPublic)
    }

    fun pinPakePublicHex(value: BigInteger): String = toHex(pinPakeGroup.pad(value))

    /** commitment = SHA-256(lp("epigraph/pairing-commit/v1", nonce)) */
    fun claimCommitment(clientNonce: ByteArray): ByteArray =
        sha256(lengthPrefixed(CLAIM_COMMIT_DOMAIN.toByteArray(), clientNonce))

    /**
     * Six digits both screens show for one claim:
     * SHA-256(lp(domain, fingerprint, sessionId, deviceId, commitment, hostNonce, clientNonce)),
     * first four bytes as an unsigned big-endian integer, modulo 10^6, zero padded.
     */
    fun claimVerificationCode(
        fingerprint: String,
        sessionId: String,
        deviceId: String,
        commitment: ByteArray,
        hostNonce: ByteArray,
        clientNonce: ByteArray,
    ): String {
        val digest = sha256(
            lengthPrefixed(
                CLAIM_CODE_DOMAIN.toByteArray(),
                normalizeFingerprint(fingerprint).toByteArray(),
                sessionId.toByteArray(),
                deviceId.toByteArray(),
                commitment,
                hostNonce,
                clientNonce,
            ),
        )
        val value = ByteBuffer.wrap(digest, 0, 4).int.toLong() and 0xffff_ffffL
        return (value % 1_000_000).toString().padStart(VERIFICATION_CODE_DIGITS, '0')
    }

    private const val HEX_DIGITS = "0123456789abcdef"
}

/** SRP-6a group math (RFC 5054) with the hash that `k`, `x` and `u` use. */
class SrpGroup(val n: BigInteger, val g: BigInteger, private val digestName: String) {
    /** Byte length of N. */
    val length: Int = (n.bitLength() + 7) / 8

    /** Left-pads to the byte length of N (RFC 5054 `PAD`). */
    fun pad(value: BigInteger): ByteArray {
        val raw = value.toUnsignedBytes()
        require(raw.size <= length) { "SRP value is larger than N" }
        return ByteArray(length - raw.size) + raw
    }

    private fun hash(vararg parts: ByteArray): ByteArray {
        val digest = MessageDigest.getInstance(digestName)
        parts.forEach(digest::update)
        return digest.digest()
    }

    /** k = H(N | PAD(g)) */
    val k: BigInteger by lazy { BigInteger(1, hash(n.toUnsignedBytes(), pad(g))) }

    /** x = H(s | H(I | ":" | P)) */
    fun x(salt: ByteArray, identity: String, password: String): BigInteger {
        val inner = hash(identity.toByteArray(), ":".toByteArray(), password.toByteArray())
        return BigInteger(1, hash(salt, inner))
    }

    fun verifier(x: BigInteger): BigInteger = g.modPow(x, n)

    fun clientPublic(a: BigInteger): BigInteger = g.modPow(a, n)

    /** B = (k*v + g^b) % N */
    fun hostPublic(b: BigInteger, v: BigInteger): BigInteger = k.multiply(v).add(g.modPow(b, n)).mod(n)

    /** u = H(PAD(A) | PAD(B)) */
    fun u(aPub: BigInteger, bPub: BigInteger): BigInteger = BigInteger(1, hash(pad(aPub), pad(bPub)))

    /** S = (B - k*g^x) ^ (a + u*x) % N */
    fun clientPremaster(bPub: BigInteger, a: BigInteger, x: BigInteger, u: BigInteger): BigInteger {
        val base = bPub.subtract(k.multiply(g.modPow(x, n))).mod(n)
        return base.modPow(a.add(u.multiply(x)), n)
    }

    /** S = (A * v^u) ^ b % N */
    fun hostPremaster(aPub: BigInteger, v: BigInteger, u: BigInteger, b: BigInteger): BigInteger =
        aPub.multiply(v.modPow(u, n)).mod(n).modPow(b, n)

    /** A public value is usable only in [1, N-1]. */
    fun isValidPublic(value: BigInteger): Boolean = value.signum() > 0 && value < n
}

private fun BigInteger.toUnsignedBytes(): ByteArray {
    val bytes = toByteArray()
    return if (bytes.size > 1 && bytes[0] == 0.toByte()) bytes.copyOfRange(1, bytes.size) else bytes
}

/** Session key and transcript of one PIN pairing run, after both public values are known. */
class PinPakeKeys internal constructor(private val key: ByteArray, private val transcript: ByteArray) {
    /** M1 = HMAC-SHA256(K, lp("client", transcript)) */
    fun clientProof(): ByteArray = confirmation(CLIENT_LABEL)

    /** M2 = HMAC-SHA256(K, lp("host", transcript)) */
    fun hostProof(): ByteArray = confirmation(HOST_LABEL)

    fun verifyClientProof(proof: ByteArray): Boolean = PairingCrypto.constantTimeEquals(clientProof(), proof)

    fun verifyHostProof(proof: ByteArray): Boolean = PairingCrypto.constantTimeEquals(hostProof(), proof)

    private fun confirmation(label: String): ByteArray {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(key, "HmacSHA256"))
        return mac.doFinal(PairingCrypto.lengthPrefixed(label.toByteArray(), transcript))
    }

    override fun toString(): String = "PinPakeKeys(<redacted>)"

    companion object {
        private const val CLIENT_LABEL = "client"
        private const val HOST_LABEL = "host"

        /** K = SHA-256(PAD(S)); transcript = SHA-256(lp(domain, fingerprint, PAD(A), PAD(B), salt)). */
        internal fun derive(
            premaster: BigInteger,
            fingerprint: String,
            aPub: BigInteger,
            bPub: BigInteger,
            salt: ByteArray,
        ): PinPakeKeys {
            val group = PairingCrypto.pinPakeGroup
            val key = PairingCrypto.sha256(group.pad(premaster))
            val transcript = PairingCrypto.sha256(
                PairingCrypto.lengthPrefixed(
                    PairingCrypto.PIN_PAKE_DOMAIN.toByteArray(),
                    PairingCrypto.normalizeFingerprint(fingerprint).toByteArray(),
                    group.pad(aPub),
                    group.pad(bPub),
                    salt,
                ),
            )
            return PinPakeKeys(key, transcript)
        }
    }
}

/** Phone side of one PIN pairing run, created before the host answers. */
class PinPakeClient internal constructor(private val a: BigInteger) {
    constructor() : this(BigInteger(1, PairingCrypto.randomBytes(PairingCrypto.PIN_PAKE_SECRET_LEN)))

    val publicValue: BigInteger = PairingCrypto.pinPakeGroup.clientPublic(a)

    /** Hex of PAD(A), as sent to the host. */
    val publicHex: String get() = PairingCrypto.pinPakePublicHex(publicValue)

    /**
     * Keys for the host's answer, or null when the answer is unusable. [pinnedFingerprint] is the
     * certificate the TLS connection was pinned to, so the proof verifies only at that host.
     */
    fun finish(pin: String, pinnedFingerprint: String, salt: ByteArray, hostPublic: BigInteger): PinPakeKeys? {
        val group = PairingCrypto.pinPakeGroup
        if (!group.isValidPublic(hostPublic)) return null
        val u = group.u(publicValue, hostPublic)
        if (u.signum() == 0) return null
        val x = group.x(salt, PairingCrypto.PIN_PAKE_IDENTITY, pin)
        val premaster = group.clientPremaster(hostPublic, a, x, u)
        return PinPakeKeys.derive(premaster, pinnedFingerprint, publicValue, hostPublic, salt)
    }

    override fun toString(): String = "PinPakeClient(<redacted>)"
}

/**
 * Host side of a PIN run. Production hosts are desktops; Android keeps this to check that both
 * implementations agree (shared vectors) and to fake a host in tests.
 */
internal class PinPakeHostRun(val salt: ByteArray, val hostPublic: BigInteger, val keys: PinPakeKeys) {
    companion object {
        fun start(
            pin: String,
            hostFingerprint: String,
            clientPublic: BigInteger,
            salt: ByteArray = PairingCrypto.randomBytes(PairingCrypto.PIN_PAKE_SALT_LEN),
            b: BigInteger = BigInteger(1, PairingCrypto.randomBytes(PairingCrypto.PIN_PAKE_SECRET_LEN)),
        ): PinPakeHostRun? {
            val group = PairingCrypto.pinPakeGroup
            if (!group.isValidPublic(clientPublic)) return null
            val v = group.verifier(group.x(salt, PairingCrypto.PIN_PAKE_IDENTITY, pin))
            val hostPublic = group.hostPublic(b, v)
            val u = group.u(clientPublic, hostPublic)
            if (u.signum() == 0) return null
            val premaster = group.hostPremaster(clientPublic, v, u, b)
            return PinPakeHostRun(
                salt = salt,
                hostPublic = hostPublic,
                keys = PinPakeKeys.derive(premaster, hostFingerprint, clientPublic, hostPublic, salt),
            )
        }
    }
}

/** Phone half of the claim commit-reveal: a fresh nonce and its commitment. */
class ClaimVerificationSecret internal constructor(private val nonceBytes: ByteArray) {
    constructor() : this(PairingCrypto.randomBytes(PairingCrypto.CLAIM_NONCE_LEN))

    init {
        require(nonceBytes.size == PairingCrypto.CLAIM_NONCE_LEN) { "claim nonce must be 32 bytes" }
    }

    val nonce: ByteArray get() = nonceBytes.copyOf()
    val commitment: ByteArray = PairingCrypto.claimCommitment(nonceBytes)
    val nonceHex: String get() = PairingCrypto.toHex(nonceBytes)
    val commitmentHex: String = PairingCrypto.toHex(commitment)

    /** The code for the host nonce of this claim. */
    fun verificationCode(fingerprint: String, sessionId: String, deviceId: String, hostNonce: ByteArray): String =
        PairingCrypto.claimVerificationCode(fingerprint, sessionId, deviceId, commitment, hostNonce, nonceBytes)

    override fun toString(): String = "ClaimVerificationSecret(commitment=$commitmentHex)"
}

/** "418207" → "418 207"; anything that is not six digits yields null. */
fun formatVerificationCode(code: String?): String? {
    val digits = code?.trim() ?: return null
    if (digits.length != PairingCrypto.VERIFICATION_CODE_DIGITS || digits.any { it !in '0'..'9' }) return null
    return "${digits.take(3)} ${digits.drop(3)}"
}
