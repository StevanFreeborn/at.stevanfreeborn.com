using System.Net;
using System.Text.Json;

using At.Web.Jetstream;
using At.Web.Streaming;

using Microsoft.Extensions.DependencyInjection;

namespace At.Web.Tests;

internal sealed class StreamTests : ApiTestBase
{
  [Test]
  public async Task Stream_SendsEventStreamHeaders()
  {
    using var client = Factory.CreateClient();
    using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));

    using var response = await client.GetAsync(
      new Uri("/api/stream", UriKind.Relative),
      HttpCompletionOption.ResponseHeadersRead,
      timeout.Token
    );

    await Assert.That(response.StatusCode).IsEqualTo(HttpStatusCode.OK);
    await Assert.That(response.Content.Headers.ContentType?.MediaType).IsEqualTo("text/event-stream");
    await Assert.That(response.Headers.CacheControl?.NoStore ?? false).IsTrue();
  }

  [Test]
  public async Task Stream_ForwardsPublishedEvents()
  {
    using var client = Factory.CreateClient();
    using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
    using var response = await client.GetAsync(
      new Uri("/api/stream", UriKind.Relative),
      HttpCompletionOption.ResponseHeadersRead,
      timeout.Token
    );
    await using var stream = await response.Content.ReadAsStreamAsync(timeout.Token);
    using var reader = new StreamReader(stream);

    var broadcaster = Factory.Services.GetRequiredService<EventBroadcaster>();
    var payload = CommitPayload(123);
    broadcaster.Publish(payload);

    var data = await ReadDataAsync(reader, timeout.Token);

    await Assert.That(data).IsEqualTo(payload);
  }

  [Test]
  public async Task Stream_ReplaysArchivedEventsAfterCursor()
  {
    await Store.AppendAsync(ParseEvent(CommitPayload(10, rkey: "a", rev: "r1")));
    await Store.AppendAsync(ParseEvent(CommitPayload(20, rkey: "b", rev: "r2")));

    using var client = Factory.CreateClient();
    using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
    using var response = await client.GetAsync(
      new Uri("/api/stream?cursor=10", UriKind.Relative),
      HttpCompletionOption.ResponseHeadersRead,
      timeout.Token
    );
    await using var stream = await response.Content.ReadAsStreamAsync(timeout.Token);
    using var reader = new StreamReader(stream);

    var data = await ReadDataAsync(reader, timeout.Token);

    await Assert.That(ParseTimeUs(data)).IsEqualTo(20L);
  }

  [Test]
  public async Task Stream_UsesLastEventIdHeaderWhenCursorIsMissing()
  {
    await Store.AppendAsync(ParseEvent(CommitPayload(10, rkey: "a", rev: "r1")));
    await Store.AppendAsync(ParseEvent(CommitPayload(20, rkey: "b", rev: "r2")));

    using var client = Factory.CreateClient();
    using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
    using var request = new HttpRequestMessage(HttpMethod.Get, new Uri("/api/stream", UriKind.Relative));
    request.Headers.Add("Last-Event-ID", "10");
    using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
    await using var stream = await response.Content.ReadAsStreamAsync(timeout.Token);
    using var reader = new StreamReader(stream);

    var data = await ReadDataAsync(reader, timeout.Token);

    await Assert.That(ParseTimeUs(data)).IsEqualTo(20L);
  }

  private static async Task<string> ReadDataAsync(StreamReader reader, CancellationToken cancellationToken)
  {
    while (true)
    {
      var line = await reader.ReadLineAsync(cancellationToken);

      if (line is null)
      {
        throw new EndOfStreamException("The stream ended before a data line arrived.");
      }

      if (line.StartsWith("data: ", StringComparison.Ordinal) && line.Length > "data: ".Length)
      {
        return line["data: ".Length..];
      }
    }
  }

  private static long ParseTimeUs(string payload)
  {
    using var document = JsonDocument.Parse(payload);

    return document.RootElement.GetProperty("time_us").GetInt64();
  }

  private static JetstreamEvent ParseEvent(string payload)
  {
    if (!JetstreamEvent.TryParse(payload, out var evt, out var error))
    {
      throw new InvalidOperationException($"Could not parse test payload: {error}");
    }

    return evt;
  }

  private static string CommitPayload(long timeUs, string rkey = "abc", string rev = "rev1") =>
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
          collection = "app.bsky.feed.post",
          rkey,
          cid = $"bafy{rev}",
        },
      }
    );
}