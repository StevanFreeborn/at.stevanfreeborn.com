using System.Globalization;
using System.Net.ServerSentEvents;
using System.Runtime.CompilerServices;
using System.Text.Json;
using System.Threading.RateLimiting;

using At.Web.Api;
using At.Web.Jetstream;
using At.Web.Options;
using At.Web.Storage;
using At.Web.Streaming;

using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Options;

var builder = WebApplication.CreateBuilder(args);

builder.Services.Configure<ArchiveOptions>(builder.Configuration.GetSection(ArchiveOptions.SectionName));
builder.Services.Configure<AtProtoOptions>(builder.Configuration.GetSection(AtProtoOptions.SectionName));
builder.Services.Configure<RateLimitOptions>(builder.Configuration.GetSection(RateLimitOptions.SectionName));
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
  options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
});

builder.Services.AddSingleton<ArchiveStatus>();
builder.Services.AddSingleton<EventBroadcaster>();
builder.Services.AddSingleton(serviceProvider =>
    new EventStore(serviceProvider.GetRequiredService<IOptions<ArchiveOptions>>().Value.DatabasePath)
);

builder.Services.AddHostedService<JetstreamListener>();
builder.Services.AddHttpClient();
builder.Services.AddRateLimiter(options =>
{
  options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;

  options.AddPolicy(
    "api",
    context =>
    {
      var limits = context.RequestServices.GetRequiredService<IOptions<RateLimitOptions>>().Value;

      return RateLimitPartition.GetFixedWindowLimiter(
        ClientKey(context),
        _ => new FixedWindowRateLimiterOptions
        {
          PermitLimit = limits.ApiPermitLimit,
          Window = TimeSpan.FromSeconds(limits.ApiWindowSeconds),
          QueueLimit = 0,
        }
      );
    }
  );

  options.AddPolicy(
    "stream",
    context =>
    {
      var limits = context.RequestServices.GetRequiredService<IOptions<RateLimitOptions>>().Value;

      return RateLimitPartition.GetConcurrencyLimiter(
        ClientKey(context),
        _ => new ConcurrencyLimiterOptions
        {
          PermitLimit = limits.StreamPermitLimit,
          QueueLimit = limits.StreamQueueLimit,
        }
      );
    }
  );
});

var app = builder.Build();

app.UseForwardedHeaders();
app.UseRateLimiter();

var embeddedFiles = new ManifestEmbeddedFileProvider(typeof(Program).Assembly, "wwwroot");

app.Use(
  async (context, next) =>
  {
    if (context.Request.Path.StartsWithSegments("/api"))
    {
      context.Response.Headers.CacheControl = "no-store";
    }

    await next(context);
  }
);

app.UseStaticFiles(
  new StaticFileOptions
  {
    FileProvider = embeddedFiles,
    OnPrepareResponse = context =>
    {
      var name = context.File.Name;
      var headers = context.Context.Response.Headers;

      if (name.EndsWith(".html", StringComparison.OrdinalIgnoreCase))
      {
        headers.CacheControl = "no-cache";
      }
      else if (
        name.EndsWith(".js", StringComparison.OrdinalIgnoreCase) || 
        name.EndsWith(".css", StringComparison.OrdinalIgnoreCase) || 
        name.EndsWith(".woff2", StringComparison.OrdinalIgnoreCase)
      )
      {
        headers.CacheControl = "public, max-age=300";
      }
    },
  }
);

app.MapGet(
  "/api/events",
  async (
    EventStore store,
    IOptions<ArchiveOptions> options,
    int? limit,
    long? before,
    CancellationToken cancellationToken
  ) =>
  {
    var take = Math.Clamp(limit ?? 50, 1, options.Value.MaxApiLimit);
    var events = await store.ListRecentAsync(take, before, cancellationToken);
    var counts = await store.GetCountsAsync(cancellationToken);
    var cursor = await store.GetCursorAsync(cancellationToken);

    var response = new EventsResponse(
      events.Select(e => new ArchiveEventDto(e.Id, ParsePayload(e.Payload))).ToArray(),
      new ArchiveCountsDto(counts.Events, counts.Posts, counts.Documents),
      cursor
    );

    return Results.Json(response, ApiJsonContext.Default.EventsResponse);
  }
).RequireRateLimiting("api");

app.MapGet(
  "/api/stream",
  (HttpContext context, EventStore store, EventBroadcaster broadcaster) =>
  {
    context.Response.Headers.CacheControl = "no-store";
    context.Response.Headers["X-Accel-Buffering"] = "no";

    long? cursor = null;

    if (long.TryParse(context.Request.Query["cursor"], out var queryCursor))
    {
      cursor = queryCursor;
    }
    else if (long.TryParse(context.Request.Headers["Last-Event-ID"], out var lastEventId))
    {
      cursor = lastEventId;
    }

    return Results.ServerSentEvents(StreamAsync(store, broadcaster, cursor, context.RequestAborted));
  }
).RequireRateLimiting("stream");

app.MapGet(
  "/api/health",
  async (
    EventStore store,
    ArchiveStatus status,
    IOptions<ArchiveOptions> options,
    CancellationToken cancellationToken
  ) =>
  {
    var counts = await store.GetCountsAsync(cancellationToken);
    var cursor = await store.GetCursorAsync(cancellationToken);
    var jetstream = options.Value.JetstreamEnabled
      ? status.JetstreamConnected
        ? "connected"
        : "disconnected"
      : "disabled";

    var response = new HealthResponse(
      "ok",
      status.Did,
      cursor,
      counts.Events,
      counts.Posts,
      counts.Documents,
      jetstream,
      status.LastError
    );

    return Results.Json(response, ApiJsonContext.Default.HealthResponse);
  }
).RequireRateLimiting("api");

app.MapFallback(
  async context =>
  {
    if (context.Request.Path.StartsWithSegments("/api"))
    {
      context.Response.StatusCode = StatusCodes.Status404NotFound;
      return;
    }

    var index = embeddedFiles.GetFileInfo("index.html");

    if (!index.Exists)
    {
      context.Response.StatusCode = StatusCodes.Status404NotFound;
      return;
    }

    context.Response.ContentType = "text/html";
    context.Response.Headers.CacheControl = "no-cache";
    await context.Response.SendFileAsync(index);
  }
);

app.Run();

static async IAsyncEnumerable<SseItem<string>> StreamAsync(
  EventStore store,
  EventBroadcaster broadcaster,
  long? cursor,
  [EnumeratorCancellation] CancellationToken cancellationToken
)
{
  using var subscription = broadcaster.Subscribe();
  var lastSent = cursor ?? 0;

  yield return new SseItem<string>("", "ping");

  while (true)
  {
    var batch = await store.ListAfterAsync(lastSent, 500, cancellationToken);

    if (batch.Count == 0)
    {
      break;
    }

    foreach (var stored in batch)
    {
      yield return new SseItem<string>(stored.Payload, "message")
      {
        EventId = stored.TimeUs.ToString(CultureInfo.InvariantCulture),
      };

      lastSent = stored.TimeUs;
    }

    if (batch.Count < 500)
    {
      break;
    }
  }

  while (!cancellationToken.IsCancellationRequested)
  {
    using var heartbeat = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
    heartbeat.CancelAfter(TimeSpan.FromSeconds(15));

    bool hasData;
    var timedOut = false;

    try
    {
      hasData = await subscription.Reader.WaitToReadAsync(heartbeat.Token);
    }
    catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
    {
      hasData = false;
      timedOut = true;
    }

    if (timedOut)
    {
      yield return new SseItem<string>("", "ping");
      continue;
    }

    if (!hasData)
    {
      yield break;
    }

    while (subscription.Reader.TryRead(out var payload))
    {
      if (!JetstreamEvent.TryParse(payload, out var evt, out _) || evt.TimeUs <= lastSent)
      {
        continue;
      }

      yield return new SseItem<string>(payload, "message")
      {
        EventId = evt.TimeUs.ToString(CultureInfo.InvariantCulture),
      };

      lastSent = evt.TimeUs;
    }
  }
}

static string ClientKey(HttpContext context) =>
  context.Connection.RemoteIpAddress?.ToString() ?? "unknown";

static JsonElement ParsePayload(string payload)
{
  using var document = JsonDocument.Parse(payload);
  return document.RootElement.Clone();
}