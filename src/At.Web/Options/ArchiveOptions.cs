namespace At.Web.Options;

internal sealed class ArchiveOptions
{
  public const string SectionName = "Archive";

  public string DatabasePath { get; set; } = "data/archive.db";
  public int MaxApiLimit { get; set; } = 200;
  public bool JetstreamEnabled { get; set; } = true;
}