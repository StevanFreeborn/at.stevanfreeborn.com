using System.Threading.Channels;

namespace At.Web.Streaming;

internal sealed class EventBroadcaster
{
  private readonly object _gate = new();
  private readonly List<Channel<string>> _subscribers = [];

  public Subscription Subscribe()
  {
    var channel = Channel.CreateBounded<string>(
      new BoundedChannelOptions(512)
      {
        FullMode = BoundedChannelFullMode.DropOldest,
        SingleReader = true,
        SingleWriter = false,
      }
    );

    lock (_gate)
    {
      _subscribers.Add(channel);
    }

    return new Subscription(this, channel);
  }

  public void Publish(string payload)
  {
    lock (_gate)
    {
      foreach (var subscriber in _subscribers)
      {
        subscriber.Writer.TryWrite(payload);
      }
    }
  }

  private void Unsubscribe(Channel<string> channel)
  {
    lock (_gate)
    {
      _subscribers.Remove(channel);
    }

    channel.Writer.TryComplete();
  }

  internal sealed class Subscription(EventBroadcaster owner, Channel<string> channel) : IDisposable
  {
    public ChannelReader<string> Reader => channel.Reader;

    public void Dispose() => owner.Unsubscribe(channel);
  }
}