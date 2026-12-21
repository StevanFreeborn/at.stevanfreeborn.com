using System.Net;

using Microsoft.Extensions.Configuration;

namespace At.Web.Tests;

internal sealed class RateLimitTests : ApiTestBase
{
  protected override void ConfigureTestConfiguration(IConfigurationBuilder config)
  {
    base.ConfigureTestConfiguration(config);

    config.AddInMemoryCollection(
      new Dictionary<string, string?>
      {
        ["RateLimiting:ApiPermitLimit"] = "2",
        ["RateLimiting:ApiWindowSeconds"] = "60",
        ["RateLimiting:StreamPermitLimit"] = "1",
      }
    );
  }

  [Test]
  public async Task Api_Returns429_AfterPermitLimit()
  {
    using var client = Factory.CreateClient();

    var first = await client.GetAsync(new Uri("/api/events", UriKind.Relative));
    var second = await client.GetAsync(new Uri("/api/events", UriKind.Relative));
    var third = await client.GetAsync(new Uri("/api/events", UriKind.Relative));

    await Assert.That(first.StatusCode).IsEqualTo(HttpStatusCode.OK);
    await Assert.That(second.StatusCode).IsEqualTo(HttpStatusCode.OK);
    await Assert.That(third.StatusCode).IsEqualTo(HttpStatusCode.TooManyRequests);
  }

  [Test]
  public async Task Stream_RejectsSecondConcurrentConnection()
  {
    using var client = Factory.CreateClient();
    using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));

    using var first = await client.GetAsync(
      new Uri("/api/stream", UriKind.Relative),
      HttpCompletionOption.ResponseHeadersRead,
      timeout.Token
    );

    using var second = await client.GetAsync(
      new Uri("/api/stream", UriKind.Relative),
      HttpCompletionOption.ResponseHeadersRead,
      timeout.Token
    );

    await Assert.That(first.StatusCode).IsEqualTo(HttpStatusCode.OK);
    await Assert.That(second.StatusCode).IsEqualTo(HttpStatusCode.TooManyRequests);
  }
}