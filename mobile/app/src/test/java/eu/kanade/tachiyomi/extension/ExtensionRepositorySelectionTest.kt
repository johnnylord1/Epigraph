package eu.kanade.tachiyomi.extension

import eu.kanade.tachiyomi.extension.model.Extension
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class ExtensionRepositorySelectionTest {
    private fun installed(signatureHash: String = "signer-b") = Extension.Installed(
        name = "Example",
        pkgName = "comic.pkg",
        versionName = "1.0",
        versionCode = 1,
        libVersion = 1.0,
        lang = "en",
        isNsfw = false,
        pkgFactory = null,
        sources = emptyList(),
        icon = null,
        isShared = false,
        signatureHash = signatureHash,
    )

    private fun available(repoUrl: String) = Extension.Available(
        name = "Example",
        pkgName = "comic.pkg",
        versionName = "1.0",
        versionCode = 1,
        libVersion = 1.0,
        lang = "en",
        isNsfw = false,
        apkName = "example.apk",
        iconUrl = "https://example.com/icon.png",
        sources = emptyList(),
        repoUrl = repoUrl,
    )

    @Test
    fun `selects the available package with matching signer`() {
        val wrong = available("https://repo-a.example")
        val right = available("https://repo-b.example")

        assertEquals(
            right,
            findAvailableExtensionForInstalled(
                installed(),
                listOf(wrong, right),
                mapOf("https://repo-a.example/" to "signer-a", "https://repo-b.example/" to "signer-b"),
            ),
        )
    }

    @Test
    fun `does not guess when multiple package matches exist without signer evidence`() {
        assertNull(
            findAvailableExtensionForInstalled(
                installed(signatureHash = ""),
                listOf(available("https://repo-a.example"), available("https://repo-b.example")),
                emptyMap(),
            ),
        )
    }

    @Test
    fun `picks newest version across mirror repositories sharing the same signer`() {
        val olderMirror = available("https://mirror-a.example").copy(versionCode = 10, versionName = "1.0.10")
        val newerMirror = available("https://mirror-b.example").copy(versionCode = 12, versionName = "1.0.12")
        val wrongSigner = available("https://fork-c.example").copy(versionCode = 99, versionName = "9.9.99")

        assertEquals(
            newerMirror,
            findAvailableExtensionForInstalled(
                installed(signatureHash = "signer-b"),
                listOf(olderMirror, newerMirror, wrongSigner),
                mapOf(
                    "https://mirror-a.example/" to "signer-b",
                    "https://mirror-b.example/" to "signer-b",
                    "https://fork-c.example/" to "signer-c",
                ),
            ),
        )
    }
}
