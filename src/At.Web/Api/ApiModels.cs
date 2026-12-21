using System.Text.Json;
using System.Text.Json.Serialization;

namespace At.Web.Api;

internal sealed record ArchiveEventDto(long Id, JsonElement Event);

internal sealed record ArchiveCountsDto(long Events, long Posts, long Documents);

internal sealed record EventsResponse(
  IReadOnlyList<ArchiveEventDto> Events,
  ArchiveCountsDto Counts,
  long? Cursor
);

internal sealed record HealthResponse(
  string Status,
  string? Did,
  long? Cursor,
  long Events,
  long Posts,
  long Documents,
  string Jetstream,
  string? LastError
);

[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase)]
[JsonSerializable(typeof(EventsResponse))]
[JsonSerializable(typeof(HealthResponse))]
internal sealed partial class ApiJsonContext : JsonSerializerContext;