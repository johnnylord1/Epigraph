package yokai.core.archive

import android.os.ParcelFileDescriptor
import android.system.Os
import android.system.OsConstants
import java.io.Closeable
import java.io.InputStream

class ArchiveReader(pfd: ParcelFileDescriptor) : Closeable {
    private val size = pfd.statSize
    private val address = Os.mmap(0, size, OsConstants.PROT_READ, OsConstants.MAP_PRIVATE, pfd.fileDescriptor, 0)
    private val mapping = SharedRelease { Os.munmap(address, size) }

    fun <T> useEntries(block: (Sequence<ArchiveEntry>) -> T): T = openStream().use {
        block(generateSequence { it.getNextEntry() })
    }

    fun getInputStream(entryName: String): InputStream? {
        val archive = openStream()
        try {
            while (true) {
                val entry = archive.getNextEntry() ?: break
                if (entry.name == entryName) {
                    return archive
                }
            }
        } catch (e: Throwable) {
            archive.close()
            throw e
        }
        archive.close()
        return null
    }

    private fun openStream(): ArchiveInputStream {
        mapping.enter()
        return try {
            ArchiveInputStream(address, size, onClosed = mapping::leave)
        } catch (e: Throwable) {
            mapping.leave()
            throw e
        }
    }

    /** Streams already open stay readable; new ones fail with an [java.io.IOException]. */
    override fun close() = mapping.close()
}
