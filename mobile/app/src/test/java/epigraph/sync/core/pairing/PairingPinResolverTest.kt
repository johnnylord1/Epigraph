package epigraph.sync.core.pairing

import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class PairingPinResolverTest {
    private val now = System.currentTimeMillis()

    @Test
    fun `pin derivation and normalization match the desktop host`() {
        assertEquals("377299", PairingPin.derive("0192A7C4E5F1"))
        assertEquals("152805", PairingPin.derive(" 019F777E758B "))
        assertEquals("123456", PairingPin.normalize(" 123-456 "))
        assertNull(PairingPin.normalize("12345"))
        assertNull(PairingPin.normalize("1234567"))
        assertNull(PairingPin.normalize("12a456"))
        assertNull(PairingPin.normalize("١٢٣٤٥٦"))
    }

    @Test
    fun `typed computer address becomes a LAN HTTPS origin with the installed Core port`() {
        assertEquals("https://192.168.15.3:4777", CoreHostAddress.toOrigin(" 192.168.15.3 "))
        assertEquals("https://192.168.15.3:4787", CoreHostAddress.toOrigin("192.168.15.3:4787"))
        assertEquals("https://192.168.15.3:4787", CoreHostAddress.toOrigin("https://192.168.15.3:4787/"))
        assertEquals("https://desktop.local:4777", CoreHostAddress.toOrigin("desktop.local"))
        assertNull(CoreHostAddress.toOrigin(""))
        assertNull(CoreHostAddress.toOrigin("http://192.168.15.3:4787"))
        assertNull(CoreHostAddress.toOrigin("8.8.8.8"))
        assertNull(CoreHostAddress.toOrigin("192.168.15.3/v1"))
        assertNull(CoreHostAddress.toOrigin("192.168 .15.3"))
    }

    @Test
    fun `descriptor host is pinned to the certificate that answered`() {
        val host = DiscoveredCoreHost.fromDescriptor(
            origin = "https://192.168.15.3:4787",
            serverId = "server-a",
            descriptorTlsCertSha256 = FINGERPRINT.uppercase(),
            presentedTlsCertSha256 = FINGERPRINT,
            advertisedOrigin = "https://192.168.1.20:4777",
        )!!
        assertEquals("192.168.15.3:4787", host.instanceName)
        assertEquals(FINGERPRINT, host.tlsCertSha256)
        assertEquals(listOf("https://192.168.15.3:4787", "https://192.168.1.20:4777"), host.origins)

        assertNull(
            DiscoveredCoreHost.fromDescriptor(
                origin = "https://192.168.15.3:4787",
                serverId = "server-a",
                descriptorTlsCertSha256 = "b".repeat(64),
                presentedTlsCertSha256 = FINGERPRINT,
                advertisedOrigin = null,
            ),
        )
        assertNull(
            DiscoveredCoreHost.fromDescriptor(
                origin = "https://192.168.15.3:4787",
                serverId = "",
                descriptorTlsCertSha256 = FINGERPRINT,
                presentedTlsCertSha256 = FINGERPRINT,
                advertisedOrigin = null,
            ),
        )
    }

    @Test
    fun `resolved PIN becomes a bundle the strict parser accepts`() = runTest {
        val host = FakePinHost(pin = "377299", fingerprint = FINGERPRINT) { payload() }
        val resolver = PairingPinResolver(host)

        val raw = resolver.resolve(HOST, "377 299")
        val parsed = BootstrapBundleParser(PairingClock { now }).parse(raw)

        assertEquals(listOf(HOST.origins.first()), host.started)
        assertEquals("server-a", parsed.bundle.serverId)
        assertEquals(2, parsed.bundle.schemaVersion)
        assertEquals("DESKTOP-EPIGRAPH", parsed.bundle.deviceName)
        assertEquals("https://192.168.1.20:4777", parsed.endpoint.origin)
        assertEquals(FINGERPRINT, parsed.bundle.tlsCertSha256)
    }

    @Test
    fun `a wrong PIN fails at the host and a host without the PIN cannot prove itself`() = runTest {
        val wrongPin = FakePinHost(pin = "377299", fingerprint = FINGERPRINT) { payload() }
        assertEquals(PairingErrorCode.PIN_NOT_FOUND, codeOf { PairingPinResolver(wrongPin).resolve(HOST, "000000") })
        assertEquals(1, wrongPin.proofsSeen.size)

        // An impostor (a spoofed mDNS answer, say) that does not know the PIN, or that answers
        // for another certificate, accepts any client proof but cannot forge the host proof.
        val impostor = object : PairingPinTransport {
            private val real = FakePinHost(pin = "999999", fingerprint = FINGERPRINT) { payload() }
            override suspend fun startPin(
                endpoint: SyncdEndpoint,
                tlsCertSha256: String,
                request: PairingPinStartRequest,
            ) = real.startPin(endpoint, tlsCertSha256, request)

            override suspend fun confirmPin(
                endpoint: SyncdEndpoint,
                tlsCertSha256: String,
                request: PairingPinConfirmRequest,
            ) = PairingPinConfirmResponse(hostProof = "00".repeat(32), bootstrap = payload())
        }
        assertEquals(PairingErrorCode.INVALID_RESPONSE, codeOf { PairingPinResolver(impostor).resolve(HOST, "377299") })

        val otherCertificate = FakePinHost(pin = "377299", fingerprint = "b".repeat(64)) { payload() }
        assertEquals(
            PairingErrorCode.PIN_NOT_FOUND,
            codeOf { PairingPinResolver(otherCertificate).resolve(HOST, "377299") },
        )
    }

    @Test
    fun `malformed start answers are rejected before a proof is sent`() = runTest {
        fun answering(response: PairingPinStartResponse) = object : PairingPinTransport {
            override suspend fun startPin(
                endpoint: SyncdEndpoint,
                tlsCertSha256: String,
                request: PairingPinStartRequest,
            ) = response

            override suspend fun confirmPin(
                endpoint: SyncdEndpoint,
                tlsCertSha256: String,
                request: PairingPinConfirmRequest,
            ): PairingPinConfirmResponse = error("must not send a proof")
        }
        val valid = PairingCrypto.pinPakePublicHex(java.math.BigInteger.valueOf(5))
        val zero = "00".repeat(PairingCrypto.pinPakeGroup.length)
        listOf(
            PairingPinStartResponse("p", salt = "", hostPublic = valid),
            PairingPinStartResponse("p", salt = "zz", hostPublic = valid),
            PairingPinStartResponse("p", salt = "00".repeat(16), hostPublic = "05"),
            PairingPinStartResponse("p", salt = "00".repeat(16), hostPublic = zero),
            PairingPinStartResponse("p", salt = "00".repeat(16), hostPublic = PairingCrypto.toHex(PairingCrypto.pinPakeGroup.pad(PairingCrypto.pinPakeGroup.n))),
        ).forEach { response ->
            assertEquals(PairingErrorCode.INVALID_RESPONSE, codeOf { PairingPinResolver(answering(response)).resolve(HOST, "377299") })
        }
    }

    @Test
    fun `network failure falls through to the next advertised origin only`() = runTest {
        var tried: List<String> = emptyList()
        var calls = 0
        val resolver = PairingPinResolver(
            FakePinHost(
                pin = "377299",
                fingerprint = FINGERPRINT,
                failure = { if (++calls == 1) PairingErrorCode.NETWORK else null },
            ) { payload() }.also { fake -> tried = fake.started },
        )
        val host = HOST.copy(origins = listOf("https://192.168.1.21:4777", "https://192.168.1.20:4777"))

        resolver.resolve(host, "377299")

        assertEquals(host.origins, tried)

        val notFoundHost = FakePinHost(
            pin = "377299",
            fingerprint = FINGERPRINT,
            failure = { PairingErrorCode.PIN_NOT_FOUND },
        ) { payload() }
        assertEquals(PairingErrorCode.PIN_NOT_FOUND, codeOf { PairingPinResolver(notFoundHost).resolve(host, "000000") })
        assertEquals(listOf(host.origins.first()), notFoundHost.started)

        val outdated = FakePinHost(
            pin = "377299",
            fingerprint = FINGERPRINT,
            failure = { PairingErrorCode.HOST_UPGRADE_REQUIRED },
        ) { payload() }
        assertEquals(
            PairingErrorCode.HOST_UPGRADE_REQUIRED,
            codeOf { PairingPinResolver(outdated).resolve(host, "377299") },
        )
        assertEquals(listOf(host.origins.first()), outdated.started)

        val offline = PairingPinResolver(
            FakePinHost(pin = "377299", fingerprint = FINGERPRINT, failure = { PairingErrorCode.NETWORK }) { payload() },
        )
        assertEquals(PairingErrorCode.NETWORK, codeOf { offline.resolve(host, "000000") })
        assertEquals(
            PairingErrorCode.HOST_NOT_FOUND,
            codeOf { offline.resolve(host.copy(origins = emptyList()), "000000") },
        )
    }

    @Test
    fun `rejects invalid PIN and payloads for another certificate or server`() = runTest {
        val untouched = FakePinHost(pin = "377299", fingerprint = FINGERPRINT) { error("must not send an invalid PIN") }
        assertEquals(PairingErrorCode.PIN_INVALID, codeOf { PairingPinResolver(untouched).resolve(HOST, "12345") })
        assertEquals(emptyList<String>(), untouched.started)

        val otherCert = PairingPinResolver(
            FakePinHost(pin = "377299", fingerprint = FINGERPRINT) { payload(fingerprint = "b".repeat(64)) },
        )
        assertEquals(PairingErrorCode.TLS_MISMATCH, codeOf { otherCert.resolve(HOST, "377299") })

        val otherServer = PairingPinResolver(
            FakePinHost(pin = "377299", fingerprint = FINGERPRINT) { payload(serverId = "server-b") },
        )
        assertEquals(PairingErrorCode.INVALID_RESPONSE, codeOf { otherServer.resolve(HOST, "377299") })
    }

    @Test
    fun `discovered hosts require sid and fingerprint and merge both service types`() {
        val txt = mapOf(
            "sid" to "server-a".toByteArray(),
            "tls_sha256" to FINGERPRINT.uppercase().toByteArray(),
            "origin" to "https://192.168.1.20:4777".toByteArray(),
        )
        val current = DiscoveredCoreHost.fromResolvedService("epigraph-syncd-a", txt, "fe80::1%wlan0", 4777)
        val legacy = DiscoveredCoreHost.fromResolvedService("epigraph-syncd-a", txt, "192.168.1.20", 4777)

        assertEquals(FINGERPRINT, current?.tlsCertSha256)
        assertEquals("https://192.168.1.20:4777", current?.origins?.last())
        assertEquals(listOf("https://192.168.1.20:4777"), legacy?.origins)
        assertNull(DiscoveredCoreHost.fromResolvedService("x", txt - "sid", "192.168.1.20", 4777))
        assertNull(DiscoveredCoreHost.fromResolvedService("x", txt - "tls_sha256", "192.168.1.20", 4777))
        assertNull(
            DiscoveredCoreHost.fromResolvedService("x", txt - "origin", "8.8.8.8", 4777),
        )

        val merged = DiscoveredCoreHost.merge(listOfNotNull(legacy, current))
        assertEquals(1, merged.size)
        assertEquals(legacy!!.origins.first(), merged.single().origins.first())
    }

    private fun payload(
        fingerprint: String = FINGERPRINT,
        serverId: String = "server-a",
    ) = BootstrapPayloadResponse(
        schemaVersion = 2,
        serverId = serverId,
        pairingSessionId = "bootstrap-019f57b6-1c7b-7862-bc7b-15d17593f9d3",
        pairingCode = "0192A7C4E5F1",
        syncdBaseUrl = "https://192.168.1.20:4777",
        claimUrl = "https://192.168.1.20:4777/v1/pairing/claim",
        profileId = "main",
        expiresAtMs = now + 60_000,
        tlsCertSha256 = fingerprint,
        mdnsServiceName = "_epigraph-sync._tcp.local.",
        deviceName = "DESKTOP-EPIGRAPH",
    )

    private suspend fun codeOf(block: suspend () -> Unit): PairingErrorCode = try {
        block()
        error("expected a pairing failure")
    } catch (failure: PairingTransportException) {
        failure.error.code
    }

    private fun failure(code: PairingErrorCode) = PairingTransportException(PairingError(code))

    private companion object {
        val FINGERPRINT = "a".repeat(64)
        val HOST = DiscoveredCoreHost(
            instanceName = "epigraph-syncd-a",
            serverId = "server-a",
            tlsCertSha256 = FINGERPRINT,
            origins = listOf("https://192.168.1.20:4777"),
        )
    }
}
