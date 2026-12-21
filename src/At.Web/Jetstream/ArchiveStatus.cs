namespace At.Web.Jetstream;

internal sealed class ArchiveStatus
{
  public string? Did { get; set; }
  public bool JetstreamConnected { get; set; }
  public string? LastError { get; set; }
  public DateTimeOffset? LastEventAt { get; set; }
}