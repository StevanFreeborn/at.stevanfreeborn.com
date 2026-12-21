using System.Text.Json;

using At.Web.Jetstream;
using At.Web.Storage;

using Microsoft.Data.Sqlite;

namespace At.Web.Tests;

internal sealed class EventStoreTests
{
  private string _directory = null!;
  private EventStore _store = null!;

  [Before(Test)]
  public void Setup()
  {
    _directory = Path.Combine(Path.GetTempPath(), "at-web-tests", Guid.NewGuid().ToString("N"));
    _store = new EventStore(Path.Combine(_directory, "archive.db"));
  }

  [After(Test)]
  public void Cleanup()
  {
    _store.Dispose();
    SqliteConnection.ClearAllPools();

    if (Directory.Exists(_directory))
    {
      Directory.Delete(_directory, recursive: true);
    }
  }

  [Test]
  public async Task Cursor_IsNull_WhenNothingStored()
  {
    await Assert.That(await _store.GetCursorAsync()).IsNull();
  }

  [Test]
  public async Task Append_StoresEventAndAdvancesCursor()
  {
    var inserted = await _store.AppendAsync(Parse(CommitPayload(100)));

    await Assert.That(inserted).IsTrue();
    await Assert.That(await _store.GetCursorAsync()).IsEqualTo(100L);

    var events = await _store.ListRecentAsync(10);

    await Assert.That(events.Count).IsEqualTo(1);
    await Assert.That(events[0].TimeUs).IsEqualTo(100L);
  }

  [Test]
  public async Task Append_Duplicate_ReturnsFalseAndDoesNotGrow()
  {
    var payload = CommitPayload(100);

    await _store.AppendAsync(Parse(payload));
    var insertedAgain = await _store.AppendAsync(Parse(payload));

    await Assert.That(insertedAgain).IsFalse();
    await Assert.That((await _store.ListRecentAsync(10)).Count).IsEqualTo(1);
  }

  [Test]
  public async Task Counts_SplitPostsAndDocuments()
  {
    await _store.AppendAsync(Parse(CommitPayload(1, "app.bsky.feed.post", "a", "r1")));
    await _store.AppendAsync(Parse(CommitPayload(2, "app.bsky.feed.post", "b", "r2")));
    await _store.AppendAsync(Parse(CommitPayload(3, "site.standard.document", "c", "r3")));
    await _store.AppendAsync(Parse("""{"did":"did:plc:test","time_us":4,"kind":"identity"}"""));

    var counts = await _store.GetCountsAsync();

    await Assert.That(counts.Events).IsEqualTo(4L);
    await Assert.That(counts.Posts).IsEqualTo(2L);
    await Assert.That(counts.Documents).IsEqualTo(1L);
  }

  [Test]
  public async Task ListRecent_ReturnsNewestFirst_AndPaginates()
  {
    for (var i = 1; i <= 3; i++)
    {
      await _store.AppendAsync(Parse(CommitPayload(i, "app.bsky.feed.post", $"k{i}", $"r{i}")));
    }

    var firstPage = await _store.ListRecentAsync(2);

    await Assert.That(firstPage.Count).IsEqualTo(2);
    await Assert.That(firstPage[0].TimeUs).IsEqualTo(3L);
    await Assert.That(firstPage[1].TimeUs).IsEqualTo(2L);

    var secondPage = await _store.ListRecentAsync(2, beforeId: firstPage[1].Id);

    await Assert.That(secondPage.Count).IsEqualTo(1);
    await Assert.That(secondPage[0].TimeUs).IsEqualTo(1L);
  }

  [Test]
  public async Task ListAfter_ReturnsOnlyNewerEvents_InAscendingOrder()
  {
    for (var i = 1; i <= 3; i++)
    {
      await _store.AppendAsync(Parse(CommitPayload(i * 10, rkey: $"k{i}", rev: $"r{i}")));
    }

    var events = await _store.ListAfterAsync(10, 10);

    await Assert.That(events.Count).IsEqualTo(2);
    await Assert.That(events[0].TimeUs).IsEqualTo(20L);
    await Assert.That(events[1].TimeUs).IsEqualTo(30L);
  }

  private static JetstreamEvent Parse(string payload)
  {
    var parsed = JetstreamEvent.TryParse(payload, out var evt, out var error);

    if (!parsed)
    {
      throw new InvalidOperationException($"Could not parse test payload: {error}");
    }

    return evt!;
  }

  private static string CommitPayload(
    long timeUs,
    string collection = "app.bsky.feed.post",
    string rkey = "3kabc",
    string rev = "rev1"
  ) =>
    JsonSerializer.Serialize(
      new
      {
        did = "did:plc:test",
        time_us = timeUs,
        kind = "commit",
        commit = new
        {
          rev,
          operation = "create",
          collection,
          rkey,
          cid = $"bafy{rev}",
        },
      }
    );
}