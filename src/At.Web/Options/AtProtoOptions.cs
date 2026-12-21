namespace At.Web.Options;

internal sealed class AtProtoOptions
{
  public const string SectionName = "AtProto";

  public string Handle { get; set; } = "stevanfreeborn.com";
  public string Did { get; set; } = "";
  public Uri JetstreamUrl { get; set; } = new("wss://jetstream2.us-east.bsky.network/subscribe");
  public Uri AppViewUrl { get; set; } = new("https://public.api.bsky.app");
}