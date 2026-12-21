using System.Text.Json;

using At.Web.Jetstream;

namespace At.Web.Tests;

internal sealed class JetstreamEventTests
{
  [Test]
  public async Task TryParse_Commit_ExtractsIdentifiers()
  {
    var payload = JsonSerializer.Serialize(
      new
      {
        did = "did:plc:abc",
        time_us = 1_700_000_000_000_000L,
        kind = "commit",
        commit = new
        {
          rev = "3krev",
          operation = "create",
          collection = "app.bsky.feed.post",
          rkey = "3krkey",
          cid = "bafy",
        },
      }
    );

    var parsed = JetstreamEvent.TryParse(payload, out var evt, out var error);

    await Assert.That(parsed).IsTrue();
    await Assert.That(error).IsNull();
    await Assert.That(evt).IsNotNull();
    await Assert.That(evt!.TimeUs).IsEqualTo(1_700_000_000_000_000L);
    await Assert.That(evt.Kind).IsEqualTo("commit");
    await Assert.That(evt.Collection).IsEqualTo("app.bsky.feed.post");
    await Assert.That(evt.Rkey).IsEqualTo("3krkey");
    await Assert.That(evt.Rev).IsEqualTo("3krev");
    await Assert.That(evt.Operation).IsEqualTo("create");
    await Assert.That(evt.Key).IsEqualTo("commit:app.bsky.feed.post:3krkey:3krev");
  }

  [Test]
  public async Task TryParse_Identity_UsesKindAndTimeForKey()
  {
    const string payload = """{"did":"did:plc:abc","time_us":123,"kind":"identity"}""";

    var parsed = JetstreamEvent.TryParse(payload, out var evt, out _);

    await Assert.That(parsed).IsTrue();
    await Assert.That(evt!.Key).IsEqualTo("identity:123");
  }

  [Test]
  [Arguments("{not json")]
  [Arguments("{}")]
  [Arguments("""{"kind":"commit","time_us":1}""")]
  [Arguments(
    """{"kind":"commit","time_us":1,"commit":{"collection":"app.bsky.feed.post","rkey":"abc"}}"""
  )]
  public async Task TryParse_Malformed_ReturnsFalse(string payload)
  {
    var parsed = JetstreamEvent.TryParse(payload, out var evt, out var error);

    await Assert.That(parsed).IsFalse();
    await Assert.That(evt).IsNull();
    await Assert.That(error).IsNotNull();
  }
}