using At.Web.Jetstream;

using Microsoft.Data.Sqlite;

namespace At.Web.Storage;

internal sealed record StoredEvent(long Id, long TimeUs, string Payload);

internal sealed record ArchiveCounts(long Events, long Posts, long Documents);

internal sealed class EventStore(string databasePath) : IDisposable
{
  private const string Schema = """
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS events (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      time_us     INTEGER NOT NULL,
      key         TEXT NOT NULL UNIQUE,
      kind        TEXT NOT NULL,
      collection  TEXT,
      rkey        TEXT,
      operation   TEXT,
      payload     TEXT NOT NULL,
      received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    CREATE INDEX IF NOT EXISTS ix_events_time ON events (time_us DESC);
    CREATE INDEX IF NOT EXISTS ix_events_collection ON events (collection, time_us DESC);

    CREATE TABLE IF NOT EXISTS cursor (
      id         INTEGER PRIMARY KEY CHECK (id = 1),
      time_us    INTEGER NOT NULL,
      updated_at TEXT NOT NULL
    );
    """;

  private readonly SemaphoreSlim _initLock = new(1, 1);
  private bool _initialized;

  public async Task InitializeAsync(CancellationToken cancellationToken = default)
  {
    if (_initialized)
    {
      return;
    }

    await _initLock.WaitAsync(cancellationToken);

    try
    {
      if (_initialized)
      {
        return;
      }

      var directory = Path.GetDirectoryName(Path.GetFullPath(databasePath));

      if (!string.IsNullOrEmpty(directory))
      {
        Directory.CreateDirectory(directory);
      }

      await using var connection = await OpenAsync(cancellationToken);
      await using var command = connection.CreateCommand();

      command.CommandText = Schema;
      await command.ExecuteNonQueryAsync(cancellationToken);

      _initialized = true;
    }
    finally
    {
      _initLock.Release();
    }
  }

  public async Task<bool> AppendAsync(JetstreamEvent evt, CancellationToken cancellationToken = default)
  {
    ArgumentNullException.ThrowIfNull(evt);

    await InitializeAsync(cancellationToken);

    await using var connection = await OpenAsync(cancellationToken);
    await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

    await using var insert = connection.CreateCommand();
    insert.Transaction = (SqliteTransaction)transaction;
    insert.CommandText = """
      INSERT OR IGNORE INTO events (time_us, key, kind, collection, rkey, operation, payload)
      VALUES ($timeUs, $key, $kind, $collection, $rkey, $operation, $payload);
      """;
    insert.Parameters.AddWithValue("$timeUs", evt.TimeUs);
    insert.Parameters.AddWithValue("$key", evt.Key);
    insert.Parameters.AddWithValue("$kind", evt.Kind);
    insert.Parameters.AddWithValue("$collection", (object?)evt.Collection ?? DBNull.Value);
    insert.Parameters.AddWithValue("$rkey", (object?)evt.Rkey ?? DBNull.Value);
    insert.Parameters.AddWithValue("$operation", (object?)evt.Operation ?? DBNull.Value);
    insert.Parameters.AddWithValue("$payload", evt.Payload);

    var inserted = await insert.ExecuteNonQueryAsync(cancellationToken) > 0;

    await using var updateCursor = connection.CreateCommand();
    updateCursor.Transaction = (SqliteTransaction)transaction;
    updateCursor.CommandText = """
      INSERT INTO cursor (id, time_us, updated_at)
      VALUES (1, $timeUs, $now)
      ON CONFLICT (id) DO UPDATE SET time_us = excluded.time_us, updated_at = excluded.updated_at;
      """;
    updateCursor.Parameters.AddWithValue("$timeUs", evt.TimeUs);
    updateCursor.Parameters.AddWithValue("$now", DateTimeOffset.UtcNow.ToString("O"));
    await updateCursor.ExecuteNonQueryAsync(cancellationToken);

    await transaction.CommitAsync(cancellationToken);

    return inserted;
  }

  public async Task<long?> GetCursorAsync(CancellationToken cancellationToken = default)
  {
    await InitializeAsync(cancellationToken);

    await using var connection = await OpenAsync(cancellationToken);
    await using var command = connection.CreateCommand();

    command.CommandText = "SELECT time_us FROM cursor WHERE id = 1;";

    var result = await command.ExecuteScalarAsync(cancellationToken);

    return result is null or DBNull ? null : Convert.ToInt64(result);
  }

  public async Task<IReadOnlyList<StoredEvent>> ListRecentAsync(
    int limit,
    long? beforeId = null,
    CancellationToken cancellationToken = default
  )
  {
    await InitializeAsync(cancellationToken);

    await using var connection = await OpenAsync(cancellationToken);
    await using var command = connection.CreateCommand();

    command.CommandText = """
      SELECT id, time_us, payload
      FROM events
      WHERE $before IS NULL OR id < $before
      ORDER BY time_us DESC, id DESC
      LIMIT $limit;
      """;
    command.Parameters.AddWithValue("$before", beforeId.HasValue ? beforeId.Value : DBNull.Value);
    command.Parameters.AddWithValue("$limit", Math.Clamp(limit, 1, 500));

    var events = new List<StoredEvent>();
    await using var reader = await command.ExecuteReaderAsync(cancellationToken);

    while (await reader.ReadAsync(cancellationToken))
    {
      events.Add(new StoredEvent(reader.GetInt64(0), reader.GetInt64(1), reader.GetString(2)));
    }

    return events;
  }

  public async Task<IReadOnlyList<StoredEvent>> ListAfterAsync(
    long afterTimeUs,
    int limit,
    CancellationToken cancellationToken = default
  )
  {
    await InitializeAsync(cancellationToken);

    await using var connection = await OpenAsync(cancellationToken);
    await using var command = connection.CreateCommand();

    command.CommandText = """
      SELECT id, time_us, payload
      FROM events
      WHERE time_us > $after
      ORDER BY time_us ASC, id ASC
      LIMIT $limit;
      """;
    command.Parameters.AddWithValue("$after", afterTimeUs);
    command.Parameters.AddWithValue("$limit", Math.Clamp(limit, 1, 500));

    var events = new List<StoredEvent>();
    await using var reader = await command.ExecuteReaderAsync(cancellationToken);

    while (await reader.ReadAsync(cancellationToken))
    {
      events.Add(new StoredEvent(reader.GetInt64(0), reader.GetInt64(1), reader.GetString(2)));
    }

    return events;
  }

  public async Task<ArchiveCounts> GetCountsAsync(CancellationToken cancellationToken = default)
  {
    await InitializeAsync(cancellationToken);

    await using var connection = await OpenAsync(cancellationToken);
    await using var command = connection.CreateCommand();

    command.CommandText = """
      SELECT
        COUNT(*),
        COALESCE(SUM(CASE WHEN collection = 'app.bsky.feed.post' THEN 1 ELSE 0 END), 0),
        COALESCE(SUM(CASE WHEN collection = 'site.standard.document' THEN 1 ELSE 0 END), 0)
      FROM events;
      """;

    await using var reader = await command.ExecuteReaderAsync(cancellationToken);
    await reader.ReadAsync(cancellationToken);

    return new ArchiveCounts(reader.GetInt64(0), reader.GetInt64(1), reader.GetInt64(2));
  }

  private async Task<SqliteConnection> OpenAsync(CancellationToken cancellationToken)
  {
    var connectionString = new SqliteConnectionStringBuilder
    {
      DataSource = databasePath,
      Mode = SqliteOpenMode.ReadWriteCreate,
      Pooling = true,
    }.ToString();

    var connection = new SqliteConnection(connectionString);
    await connection.OpenAsync(cancellationToken);

    return connection;
  }

  public void Dispose()
  {
    _initLock.Dispose();
  }
}