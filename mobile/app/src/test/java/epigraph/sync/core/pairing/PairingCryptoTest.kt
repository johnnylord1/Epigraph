package epigraph.sync.core.pairing

import java.math.BigInteger
import java.security.MessageDigest
import org.junit.jupiter.api.Assertions.assertArrayEquals
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/**
 * Shared vectors. The desktop asserts the same values in `src-tauri/src/syncd/pairing_crypto.rs`;
 * a change on one side must break the other.
 */
class PairingCryptoTest {
    @Test
    fun `SRP math matches RFC 5054 appendix B`() {
        val group = SrpGroup(big(RFC5054_1024_N_HEX), BigInteger.valueOf(2), "SHA-1")
        val salt = PairingCrypto.fromHex("BEB25379D1A8581EB5A727673A2441EE")!!
        val a = big("60975527035CF2AD1989806F0407210BC81EDC04E2762A56AFD529DDDA2D4393")
        val b = big("E487CB59D31AC550471E81F00F6928E01DDA08E974A004F49E61F5D105284D20")

        assertEquals("7556AA045AEF2CDD07ABAF0F665C3E818913186F", hex(group.k))
        val x = group.x(salt, "alice", "password123")
        assertEquals("94B7555AABE9127CC58CCF4993DB6CF84D16C124", hex(x))
        val v = group.verifier(x)
        assertEquals(
            "7E273DE8696FFC4F4E337D05B4B375BEB0DDE1569E8FA00A9886D8129BADA1F1822223CA1A605B530E379BA4729FDC59F105B4787E5186F5C671085A1447B52A48CF1970B4FB6F8400BBF4CEBFBB168152E08AB5EA53D15C1AFF87B2B9DA6E04E058AD51CC72BFC9033B564E26480D78E955A5E29E7AB245DB2BE315E2099AFB",
            hex(v),
        )
        val aPub = group.clientPublic(a)
        assertEquals(
            "61D5E490F6F1B79547B0704C436F523DD0E560F0C64115BB72557EC44352E8903211C04692272D8B2D1A5358A2CF1B6E0BFCF99F921530EC8E39356179EAE45E42BA92AEACED825171E1E8B9AF6D9C03E1327F44BE087EF06530E69F66615261EEF54073CA11CF5858F0EDFDFE15EFEAB349EF5D76988A3672FAC47B0769447B",
            hex(aPub),
        )
        val bPub = group.hostPublic(b, v)
        assertEquals(
            "BD0C61512C692C0CB6D041FA01BB152D4916A1E77AF46AE105393011BAF38964DC46A0670DD125B95A981652236F99D9B681CBF87837EC996C6DA04453728610D0C6DDB58B318885D7D82C7F8DEB75CE7BD4FBAA37089E6F9C6059F388838E7A00030B331EB76840910440B1B27AAEAEEB4012B7D7665238A8E3FB004B117B58",
            hex(bPub),
        )
        val u = group.u(aPub, bPub)
        assertEquals("CE38B9593487DA98554ED47D70A7AE5F462EF019", hex(u))
        val premaster =
            "B0DC82BABCF30674AE450C0287745E7990A3381F63B387AAF271A10D233861E359B48220F7C4693C9AE12B0A6F67809F0876E2D013800D6C41BB59B6D5979B5C00A172B4A2A5903A0BDCAF8A709585EB2AFAFA8F3499B200210DCC1F10EB33943CD67FC88A2F39A4BE5BEC4EC0A3212DC346D7E474B29EDE8A469FFECA686E5A"
        assertEquals(premaster, hex(group.clientPremaster(bPub, a, x, u)))
        assertEquals(premaster, hex(group.hostPremaster(aPub, v, u, b)))
    }

    @Test
    fun `PIN key exchange matches the shared vector`() {
        val client = PinPakeClient(big(VECTOR_A_HEX))
        val salt = PairingCrypto.fromHex(VECTOR_SALT_HEX)!!
        val host = PinPakeHostRun.start(
            pin = VECTOR_PIN,
            hostFingerprint = VECTOR_FINGERPRINT,
            clientPublic = client.publicValue,
            salt = salt,
            b = big(VECTOR_B_HEX),
        )!!
        val keys = client.finish(VECTOR_PIN, VECTOR_FINGERPRINT, salt, host.hostPublic)!!

        assertEquals(VECTOR_A_PUB_SHA256, sha256Hex(client.publicHex))
        assertEquals(VECTOR_B_PUB_SHA256, sha256Hex(PairingCrypto.pinPakePublicHex(host.hostPublic)))
        assertEquals(VECTOR_M1, PairingCrypto.toHex(keys.clientProof()))
        assertEquals(VECTOR_M2, PairingCrypto.toHex(keys.hostProof()))
        assertTrue(host.keys.verifyClientProof(keys.clientProof()))
        assertTrue(keys.verifyHostProof(host.keys.hostProof()))
    }

    @Test
    fun `PIN key exchange fails for a wrong PIN or another certificate`() {
        val client = PinPakeClient()
        val host = PinPakeHostRun.start("418207", VECTOR_FINGERPRINT, client.publicValue)!!

        val wrongPin = client.finish("418208", VECTOR_FINGERPRINT, host.salt, host.hostPublic)!!
        assertFalse(host.keys.verifyClientProof(wrongPin.clientProof()))
        assertFalse(wrongPin.verifyHostProof(host.keys.hostProof()))

        val otherCertificate = client.finish("418207", "b".repeat(64), host.salt, host.hostPublic)!!
        assertFalse(host.keys.verifyClientProof(otherCertificate.clientProof()))

        // Fingerprint case and surrounding spaces do not change the binding.
        val sameCertificate = client.finish("418207", " ${VECTOR_FINGERPRINT.lowercase()} ", host.salt, host.hostPublic)!!
        assertTrue(host.keys.verifyClientProof(sameCertificate.clientProof()))
        assertTrue(sameCertificate.verifyHostProof(host.keys.hostProof()))
        assertFalse(sameCertificate.verifyHostProof(sameCertificate.clientProof()))
    }

    @Test
    fun `degenerate public values are refused on both sides`() {
        val group = PairingCrypto.pinPakeGroup
        val client = PinPakeClient()
        assertNull(client.finish("418207", VECTOR_FINGERPRINT, ByteArray(16), BigInteger.ZERO))
        assertNull(client.finish("418207", VECTOR_FINGERPRINT, ByteArray(16), group.n))
        assertNull(PinPakeHostRun.start("418207", VECTOR_FINGERPRINT, BigInteger.ZERO))
        assertNull(PinPakeHostRun.start("418207", VECTOR_FINGERPRINT, group.n))
        assertNull(PairingCrypto.parsePinPakePublic("00"))
        assertNull(PairingCrypto.parsePinPakePublic("00".repeat(group.length)))
        assertNull(PairingCrypto.parsePinPakePublic("ff".repeat(group.length)))
        assertNotNull(PairingCrypto.parsePinPakePublic(client.publicHex))
        assertEquals(group.length * 2, client.publicHex.length)
    }

    @Test
    fun `claim code matches the shared vector and binds the claiming device`() {
        val secret = ClaimVerificationSecret(ByteArray(32) { 0x33 })
        val hostNonce = ByteArray(32) { 0x44 }

        assertEquals(VECTOR_COMMITMENT, secret.commitmentHex)
        assertEquals(VECTOR_CODE, secret.verificationCode(VECTOR_FINGERPRINT, VECTOR_SESSION_ID, VECTOR_DEVICE_ID, hostNonce))
        assertEquals(
            VECTOR_CODE,
            secret.verificationCode(VECTOR_FINGERPRINT.lowercase(), VECTOR_SESSION_ID, VECTOR_DEVICE_ID, hostNonce),
        )
        assertNotEquals(VECTOR_CODE, secret.verificationCode(VECTOR_FINGERPRINT, VECTOR_SESSION_ID, "android-other", hostNonce))
        assertNotEquals(VECTOR_CODE, secret.verificationCode(VECTOR_FINGERPRINT, VECTOR_SESSION_ID, VECTOR_DEVICE_ID, ByteArray(32)))

        val fresh = ClaimVerificationSecret()
        assertArrayEquals(PairingCrypto.claimCommitment(fresh.nonce), fresh.commitment)
        assertNotEquals(fresh.commitmentHex, ClaimVerificationSecret().commitmentHex)
    }

    @Test
    fun `codes are formatted in two groups of three digits`() {
        assertEquals("418 207", formatVerificationCode("418207"))
        assertEquals("000 123", formatVerificationCode(" 000123 "))
        assertNull(formatVerificationCode(null))
        assertNull(formatVerificationCode("41820"))
        assertNull(formatVerificationCode("4182077"))
        assertNull(formatVerificationCode("418 207"))
        assertNull(formatVerificationCode("41a207"))
        assertNull(formatVerificationCode("٤١٨٢٠٧"))
    }

    @Test
    fun `hex helpers accept ASCII hex only`() {
        assertArrayEquals(byteArrayOf(0x0a, 0x0b), PairingCrypto.fromHex("0a0B"))
        assertNull(PairingCrypto.fromHex("abc"))
        assertNull(PairingCrypto.fromHex("zz"))
        assertNull(PairingCrypto.fromHex("٠١"))
        assertNull(PairingCrypto.fromHexExact("0a0b", 3))
        assertEquals("00ff10", PairingCrypto.toHex(byteArrayOf(0, -1, 16)))
        assertArrayEquals(
            byteArrayOf(0, 0, 0, 1, 7, 0, 0, 0, 0),
            PairingCrypto.lengthPrefixed(byteArrayOf(7), ByteArray(0)),
        )
    }

    private fun big(hexValue: String) = BigInteger(hexValue, 16)

    private fun hex(value: BigInteger): String = value.toString(16).uppercase()

    private fun sha256Hex(value: String): String =
        PairingCrypto.toHex(MessageDigest.getInstance("SHA-256").digest(value.toByteArray()))

    private companion object {
        const val RFC5054_1024_N_HEX =
            "EEAF0AB9ADB38DD69C33F80AFA8FC5E86072618775FF3C0B9EA2314C9C256576" +
                "D674DF7496EA81D3383B4813D692C6E0E0D5D8E250B98BE48E495C1D6089DAD1" +
                "5DC7D7B46154D6B6CE8EF4AD69B15D4982559B297BCF1885C529F566660E57EC" +
                "68EDBC3C05726CC02FD4CBF4976EAA9AFD5138FE8376435B9FC61D2FC0EB06E3"

        const val VECTOR_PIN = "418207"
        const val VECTOR_FINGERPRINT = "9F86D081884C7D659A2FEAA0C55AD015A3BF4F1B2B0B822CD15D6C15B0F00A08"
        const val VECTOR_SALT_HEX = "000102030405060708090a0b0c0d0e0f"
        const val VECTOR_A_HEX = "1111111111111111111111111111111111111111111111111111111111111111"
        const val VECTOR_B_HEX = "2222222222222222222222222222222222222222222222222222222222222222"
        const val VECTOR_A_PUB_SHA256 = "36143b1a00923da64decb21f819f954d2454f8ffad1be9aa7c8b4db887b77fed"
        const val VECTOR_B_PUB_SHA256 = "9265570319558c368e5fde5f1d8e38141c77330404526c22d54e2ef66d289e8a"
        const val VECTOR_M1 = "63ff4c9b90ea8d4b3a0debc97a86c8ace4787059cbd03d2ff42976b23991cd9c"
        const val VECTOR_M2 = "030b0407fd1d34a1dcb44d6f8d1490bfc140fca4a9fd5c84f58ee7369490e86d"

        const val VECTOR_SESSION_ID = "bootstrap-0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"
        const val VECTOR_DEVICE_ID = "android-7f3e2a"
        const val VECTOR_COMMITMENT = "66ae40eac2ce57f2c195e52c45a2b3d49d0842262e630de6a14321a54c855e8b"
        const val VECTOR_CODE = "963951"
    }
}
