using System.Diagnostics.CodeAnalysis;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;

using At.Web.Options;
using At.Web.Storage;
using At.Web.Streaming;

using Microsoft.Extensions.Options;

namespace At.Web.Jetstream;

internal sealed partial class JetstreamListener(
  IOptions<AtProtoOptions> atProtoOptions,
  IOptions<ArchiveOptions> archiveOptions,
  EventStore store,
  EventBroadcaster broadcaster,
  ArchiveStatus status,
  IHttpClientFactory httpClientFactory,
  ILogger<JetstreamListener> logger
) : BackgroundService
{
  private static readonly TimeSpan InitialBackoff = TimeSpan.FromSeconds(1);
  private static readonly TimeSpan MaxBackoff = TimeSpan.FromSeconds(30);
  private const int MaxCursorAttempts = 3;

  [SuppressMessage(
    "Design",
    "CA1031:Do not catch general exception types",
    Justification = "The listener must survive transient network and WebSocket failures and keep reconnecting."
  )]
  protected override async Task ExecuteAsync(CancellationToken stoppingToken)
  {
    if (!archiveOptions.Value.JetstreamEnabled)
    {
      LogDisabled(logger);
      return;
    }

    string? did = null;

    while (did is null && !stoppingToken.IsCancellationRequested)
    {
      did = await ResolveDidAsync(stoppingToken);

      if (did is null)
      {
        await Task.Delay(TimeSpan.FromSeconds(30), stoppingToken);
      }
    }

    if (did is null)
    {
      return;
    }

    status.Did = did;

    var backoff = InitialBackoff;
    var cursorAttempts = 0;

    while (!stoppingToken.IsCancellationRequested)
    {
      var cursor = await store.GetCursorAsync(stoppingToken);
      var useCursor = cursor is not null && cursorAttempts < MaxCursorAttempts;

      try
      {
        using var socket = new ClientWebSocket();
        socket.Options.KeepAliveInterval = TimeSpan.FromSeconds(30);
        socket.Options.KeepAliveTimeout = TimeSpan.FromSeconds(10);
        var url = BuildUrl(did, useCursor ? cursor : null);

        LogConnecting(logger, url);
        await socket.ConnectAsync(new Uri(url), stoppingToken);

        status.JetstreamConnected = true;
        status.LastError = null;
        backoff = InitialBackoff;

        await PumpAsync(socket, stoppingToken);

        LogConnectionClosed(logger);

        cursorAttempts = 0;
      }
      catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
      {
        break;
      }
      catch (Exception ex)
      {
        status.LastError = ex.Message;
        cursorAttempts = useCursor ? cursorAttempts + 1 : 0;
        LogConnectionFailed(logger, ex);
      }
      finally
      {
        status.JetstreamConnected = false;
      }

      try
      {
        await Task.Delay(backoff, stoppingToken);
      }
      catch (OperationCanceledException)
      {
        break;
      }

      backoff = TimeSpan.FromSeconds(Math.Min(backoff.TotalSeconds * 2, MaxBackoff.TotalSeconds));
    }
  }

  private async Task PumpAsync(ClientWebSocket socket, CancellationToken cancellationToken)
  {
    var buffer = new byte[16 * 1024];
    using var message = new MemoryStream();

    while (!cancellationToken.IsCancellationRequested)
    {
      var result = await socket.ReceiveAsync(buffer, cancellationToken);

      if (result.MessageType == WebSocketMessageType.Close)
      {
        return;
      }

      await message.WriteAsync(buffer.AsMemory(0, result.Count), cancellationToken);

      if (!result.EndOfMessage)
      {
        continue;
      }

      var json = Encoding.UTF8.GetString(message.GetBuffer(), 0, (int)message.Length);
      message.SetLength(0);

      if (!JetstreamEvent.TryParse(json, out var evt, out var error))
      {
        LogMalformedEvent(logger, error);
        continue;
      }

      if (await store.AppendAsync(evt, cancellationToken))
      {
        broadcaster.Publish(evt.Payload);
      }

      status.LastEventAt = DateTimeOffset.UtcNow;
    }
  }

  private async Task<string?> ResolveDidAsync(CancellationToken cancellationToken)
  {
    if (!string.IsNullOrWhiteSpace(atProtoOptions.Value.Did))
    {
      return atProtoOptions.Value.Did;
    }

    try
    {
      using var client = httpClientFactory.CreateClient();
      var url = new Uri(
        atProtoOptions.Value.AppViewUrl,
        $"xrpc/com.atproto.identity.resolveHandle?handle={Uri.EscapeDataString(atProtoOptions.Value.Handle)}"
      );
      using var response = await client.GetAsync(url, cancellationToken);

      if (!response.IsSuccessStatusCode)
      {
        LogResolveFailed(logger, atProtoOptions.Value.Handle, (int)response.StatusCode);
        return null;
      }

      using var document = await JsonDocument.ParseAsync(
        await response.Content.ReadAsStreamAsync(cancellationToken),
        cancellationToken: cancellationToken
      );

      return document.RootElement.TryGetProperty("did", out var didElement) ? didElement.GetString() : null;
    }
    catch (Exception ex) when (ex is not OperationCanceledException)
    {
      LogResolveException(logger, atProtoOptions.Value.Handle, ex);
      return null;
    }
  }

  private string BuildUrl(string did, long? cursor)
  {
    var query = $"wantedDids={Uri.EscapeDataString(did)}";

    if (cursor is not null)
    {
      query += $"&cursor={cursor.Value}";
    }

    return $"{atProtoOptions.Value.JetstreamUrl}?{query}";
  }

  [LoggerMessage(Level = LogLevel.Information, Message = "Jetstream listener is disabled by configuration.")]
  private static partial void LogDisabled(ILogger logger);

  [LoggerMessage(Level = LogLevel.Information, Message = "Connecting to Jetstream at {Url}")]
  private static partial void LogConnecting(ILogger logger, string url);

  [LoggerMessage(Level = LogLevel.Warning, Message = "Jetstream connection failed.")]
  private static partial void LogConnectionFailed(ILogger logger, Exception exception);

  [LoggerMessage(Level = LogLevel.Information, Message = "Jetstream connection closed.")]
  private static partial void LogConnectionClosed(ILogger logger);

  [LoggerMessage(Level = LogLevel.Debug, Message = "Skipping malformed Jetstream event: {Error}")]
  private static partial void LogMalformedEvent(ILogger logger, string? error);

  [LoggerMessage(Level = LogLevel.Warning, Message = "Could not resolve handle {Handle}: HTTP {Status}")]
  private static partial void LogResolveFailed(ILogger logger, string handle, int status);

  [LoggerMessage(Level = LogLevel.Warning, Message = "Could not resolve handle {Handle}.")]
  private static partial void LogResolveException(ILogger logger, string handle, Exception exception);
}