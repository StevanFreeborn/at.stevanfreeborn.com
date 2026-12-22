using System.Net;

namespace At.Web.Tests;

internal sealed class StaticFileTests : ApiTestBase
{
  [Test]
  public async Task Root_ServesIndexHtml_WithNoCache()
  {
    var client = Factory.CreateClient();

    var response = await client.GetAsync(new Uri("/", UriKind.Relative));
    var html = await response.Content.ReadAsStringAsync();

    await Assert.That(response.StatusCode).IsEqualTo(HttpStatusCode.OK);
    await Assert.That(response.Content.Headers.ContentType?.MediaType).IsEqualTo("text/html");
    await Assert.That(response.Headers.CacheControl?.NoCache ?? false).IsTrue();
    await Assert.That(html.Contains("at.stevanfreeborn.com", StringComparison.Ordinal)).IsTrue();
  }

  [Test]
  public async Task Script_ServesWithShortCache()
  {
    var client = Factory.CreateClient();

    var response = await client.GetAsync(new Uri("/js/main.js", UriKind.Relative));
    var maxAge = response.Headers.CacheControl?.MaxAge;

    await Assert.That(response.StatusCode).IsEqualTo(HttpStatusCode.OK);
    await Assert.That(maxAge).IsNotNull();
    await Assert.That(maxAge!.Value).IsEqualTo(TimeSpan.FromSeconds(300));
  }

  [Test]
  public async Task UnknownPath_FallsBackToIndex()
  {
    var client = Factory.CreateClient();

    var response = await client.GetAsync(new Uri("/some/unknown/path", UriKind.Relative));
    var html = await response.Content.ReadAsStringAsync();

    await Assert.That(response.StatusCode).IsEqualTo(HttpStatusCode.OK);
    await Assert.That(html.Contains("<!doctype html>", StringComparison.OrdinalIgnoreCase)).IsTrue();
  }

  [Test]
  public async Task Api_IsNotCached()
  {
    var client = Factory.CreateClient();

    var response = await client.GetAsync(new Uri("/api/events", UriKind.Relative));

    await Assert.That(response.Headers.CacheControl?.NoStore ?? false).IsTrue();
  }
}