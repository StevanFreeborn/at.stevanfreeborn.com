using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

using At.Web.Jetstream;

namespace At.Web.Tests;

internal sealed class ApiTests : ApiTestBase
{
  [Test]
  public async Task GetEvents_WhenEmpty_ReturnsZeroedArchive()
  {
    var client = Factory.CreateClient();

    var response = await client.GetAsync(new Uri("/api/events", UriKind.Relative));
    var body = await response.Content.ReadFromJsonAsync<JsonElement>();

    await Assert.That(response.StatusCode).IsEqualTo(HttpStatusCode.OK);
    await Assert.That(body.GetProperty("events").GetArrayLength()).IsEqualTo(0);
    await Assert.That(body.GetProperty("counts").GetProperty("events").GetInt64()).IsEqualTo(0L);
    await Assert.That(body.GetProperty("cursor").ValueKind).IsEqualTo(JsonValueKind.Null);
  }

  [Test]
  public async Task GetEvents_ReturnsArchivedEventsNewestFirst()
  {
    await Store.AppendAsync(ParseEvent(CommitPayload(10, rkey: "a", rev: "r1")));
    await Store.AppendAsync(ParseEvent(CommitPayload(20, rkey: "b", rev: "r2")));

    var client = Factory.CreateClient();
    var body = await client.GetFromJsonAsync<JsonElement>("/api/events?limit=10");
    var events = body.GetProperty("events");

    await Assert.That(events.GetArrayLength()).IsEqualTo(2);
    await Assert.That(events[0].GetProperty("event").GetProperty("time_us").GetInt64()).IsEqualTo(20L);
    await Assert.That(events[1].GetProperty("event").GetProperty("time_us").GetInt64()).IsEqualTo(10L);
    await Assert.That(body.GetProperty("cursor").GetInt64()).IsEqualTo(20L);
    await Assert.That(body.GetProperty("counts").GetProperty("posts").GetInt64()).IsEqualTo(2L);
  }

  [Test]
  public async Task GetEvents_PaginatesWithBefore()
  {
    for (var i = 1; i <= 3; i++)
    {
      await Store.AppendAsync(ParseEvent(CommitPayload(i * 10, rkey: $"k{i}", rev: $"r{i}")));
    }

    var client = Factory.CreateClient();
    var first = await client.GetFromJsonAsync<JsonElement>("/api/events?limit=1");
    var firstId = first.GetProperty("events")[0].GetProperty("id").GetInt64();

    var second = await client.GetFromJsonAsync<JsonElement>($"/api/events?limit=1&before={firstId}");

    await Assert
      .That(second.GetProperty("events")[0].GetProperty("event").GetProperty("time_us").GetInt64())
      .IsEqualTo(20L);
  }

  [Test]
  public async Task Health_ReportsArchiveState()
  {
    await Store.AppendAsync(ParseEvent(CommitPayload(10)));

    var client = Factory.CreateClient();
    var body = await client.GetFromJsonAsync<JsonElement>("/api/health");

    await Assert.That(body.GetProperty("status").GetString()).IsEqualTo("ok");
    await Assert.That(body.GetProperty("events").GetInt64()).IsEqualTo(1L);
    await Assert.That(body.GetProperty("cursor").GetInt64()).IsEqualTo(10L);
    await Assert.That(body.GetProperty("jetstream").GetString()).IsEqualTo("disabled");
  }

  [Test]
  public async Task UnknownApiRoute_Returns404()
  {
    var client = Factory.CreateClient();

    var response = await client.GetAsync(new Uri("/api/nope", UriKind.Relative));

    await Assert.That(response.StatusCode).IsEqualTo(HttpStatusCode.NotFound);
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