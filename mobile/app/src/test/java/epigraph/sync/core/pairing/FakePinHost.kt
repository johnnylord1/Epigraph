package epigraph.sync.core.pairing

/**
 * A desktop that runs the real host half of the PIN PAKE, so resolver and controller tests
 * exercise the same exchange the desktop does.
 */
internal class FakePinHost(
    private val pin: String,
    private val fingerprint: String,
    private val failure: () -> PairingErrorCode? = { null },
    private val bootstrap: () -> BootstrapPayloadResponse,
) : PairingPinTransport {
    val started = mutableListOf<String>()
    val proofsSeen = mutableListOf<String>()
    private val runs = mutableMapOf<String, PinPakeHostRun>()

    override suspend fun startPin(
        endpoint: SyncdEndpoint,
        tlsCertSha256: String,
        request: PairingPinStartRequest,
    ): PairingPinStartResponse {
        started += endpoint.origin
        failure()?.let { throw PairingTransportException(PairingError(it)) }
        val clientPublic = PairingCrypto.parsePinPakePublic(request.clientPublic)
            ?: throw PairingTransportException(PairingError(PairingErrorCode.INVALID_RESPONSE))
        val run = PinPakeHostRun.start(pin, fingerprint, clientPublic)!!
        val pakeId = "pake-${runs.size}"
        runs[pakeId] = run
        return PairingPinStartResponse(
            pakeId = pakeId,
            salt = PairingCrypto.toHex(run.salt),
            hostPublic = PairingCrypto.pinPakePublicHex(run.hostPublic),
        )
    }

    override suspend fun confirmPin(
        endpoint: SyncdEndpoint,
        tlsCertSha256: String,
        request: PairingPinConfirmRequest,
    ): PairingPinConfirmResponse {
        proofsSeen += request.clientProof
        val run = runs.remove(request.pakeId)
            ?: throw PairingTransportException(PairingError(PairingErrorCode.PIN_NOT_FOUND))
        val proof = PairingCrypto.fromHexExact(request.clientProof, 32)
        if (proof == null || !run.keys.verifyClientProof(proof)) {
            throw PairingTransportException(PairingError(PairingErrorCode.PIN_NOT_FOUND))
        }
        return PairingPinConfirmResponse(
            hostProof = PairingCrypto.toHex(run.keys.hostProof()),
            bootstrap = bootstrap(),
        )
    }
}
