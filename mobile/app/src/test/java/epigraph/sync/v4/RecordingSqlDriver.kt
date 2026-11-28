package epigraph.sync.v4

import app.cash.sqldelight.db.QueryResult
import app.cash.sqldelight.db.SqlDriver
import app.cash.sqldelight.db.SqlPreparedStatement

internal class RecordingSqlDriver(private val delegate: SqlDriver) : SqlDriver by delegate {
    data class Statement(val sql: String, val parameterCount: Int)

    val statements = mutableListOf<Statement>()
    val notifications = mutableListOf<List<String>>()

    override fun execute(
        identifier: Int?,
        sql: String,
        parameters: Int,
        binders: (SqlPreparedStatement.() -> Unit)?,
    ): QueryResult<Long> {
        statements += Statement(sql, parameters)
        return delegate.execute(identifier, sql, parameters, binders)
    }

    override fun notifyListeners(vararg queryKeys: String) {
        notifications += queryKeys.toList()
        delegate.notifyListeners(*queryKeys)
    }

    fun clearRecorded() {
        statements.clear()
        notifications.clear()
    }
}
