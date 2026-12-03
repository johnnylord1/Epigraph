package epigraph.books.reader

import eu.kanade.tachiyomi.core.preference.Preference

/** A preference that persists a converted value to a second, independent preference key. */
fun <A, B> Preference<A>.mirroredTo(other: Preference<B>, convert: (A) -> B): Preference<A> =
    object : Preference<A> by this {
        override fun set(value: A) {
            this@mirroredTo.set(value)
            other.set(convert(value))
        }
    }
