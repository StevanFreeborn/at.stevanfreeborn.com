namespace At.Web.Options;

internal sealed class RateLimitOptions
{
  public const string SectionName = "RateLimiting";

  public int ApiPermitLimit { get; set; } = 120;
  public int ApiWindowSeconds { get; set; } = 60;
  public int StreamPermitLimit { get; set; } = 5;
  public int StreamQueueLimit { get; set; }
}