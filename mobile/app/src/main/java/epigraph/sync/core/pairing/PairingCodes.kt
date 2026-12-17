package epigraph.sync.core.pairing

import java.security.MessageDigest

/** Six-digit desktop pairing PIN (`syncd/pairing_pin.rs`). */
object PairingPin {
    const val LENGTH = 6

    /** Accepts only a complete PIN; spaces and dashes people type or paste are ignored. */
    fun normalize(raw: String): String? {
        val digits = raw.filterNot { it.isWhitespace() || it == '-' }
        return digits.takeIf { it.length == LENGTH && it.all { char -> char in '0'..'9' } }
    }

    /** Same derivation as the host: SHA-256 of the trimmed pairing code, first 4 bytes BE, mod 1e6. */
    fun derive(pairingCode: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(pairingCode.trim().toByteArray(Charsets.UTF_8))
        val value = ((digest[0].toLong() and 0xff) shl 24) or
            ((digest[1].toLong() and 0xff) shl 16) or
            ((digest[2].toLong() and 0xff) shl 8) or
            (digest[3].toLong() and 0xff)
        return (value % 1_000_000).toString().padStart(LENGTH, '0')
    }
}
