using System.Diagnostics.CodeAnalysis;
using System.Text.Json;

namespace At.Web.Jetstream;

internal sealed record JetstreamEvent
{
  public required long TimeUs { get; init; }
  public required string Kind { get; init; }
  public required string Payload { get; init; }
  public string? Did { get; init; }
  public string? Collection { get; init; }
  public string? Rkey { get; init; }
  public string? Operation { get; init; }
  public string? Rev { get; init; }
  public string? Cid { get; init; }

  public string Key =>
    Kind == "commit" && Collection is not null && Rkey is not null && Rev is not null
      ? $"commit:{Collection}:{Rkey}:{Rev}"
      : $"{Kind}:{TimeUs}";

  public static bool TryParse(
    string payload,
    [NotNullWhen(true)] out JetstreamEvent? evt,
    out string? error
  )
  {
    evt = null;
    error = null;

    try
    {
      using var document = JsonDocument.Parse(payload);
      var root = document.RootElement;

      if (root.ValueKind != JsonValueKind.Object)
      {
        error = "event is not an object";
        return false;
      }

      if (!root.TryGetProperty("time_us", out var timeElement) || !timeElement.TryGetInt64(out var timeUs))
      {
        error = "missing time_us";
        return false;
      }

      if (
        !root.TryGetProperty("kind", out var kindElement) || 
        kindElement.ValueKind != JsonValueKind.String
      )
      {
        error = "missing kind";
        return false;
      }

      var kind = kindElement.GetString()!;
      string? collection = null;
      string? rkey = null;
      string? operation = null;
      string? rev = null;
      string? cid = null;

      if (kind is "commit")
      {
        if (
          !root.TryGetProperty("commit", out var commit) || 
          commit.ValueKind != JsonValueKind.Object
        )
        {
          error = "missing commit";
          return false;
        }

        collection = GetString(commit, "collection");
        rkey = GetString(commit, "rkey");
        operation = GetString(commit, "operation");
        rev = GetString(commit, "rev");
        cid = GetString(commit, "cid");

        if (collection is null || rkey is null || rev is null)
        {
          error = "incomplete commit";
          return false;
        }
      }

      evt = new JetstreamEvent
      {
        TimeUs = timeUs,
        Kind = kind,
        Payload = payload,
        Did = GetString(root, "did"),
        Collection = collection,
        Rkey = rkey,
        Operation = operation,
        Rev = rev,
        Cid = cid,
      };

      return true;
    }
    catch (JsonException ex)
    {
      error = ex.Message;
      return false;
    }
  }

  private static string? GetString(JsonElement element, string name) =>
    element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
      ? value.GetString()
      : null;
}