using At.Web.Streaming;

namespace At.Web.Tests;

internal sealed class EventBroadcasterTests
{
  [Test]
  public async Task Publish_DeliversToSubscribers()
  {
    var broadcaster = new EventBroadcaster();
    using var subscription = broadcaster.Subscribe();

    broadcaster.Publish("hello");

    await Assert.That(await subscription.Reader.ReadAsync()).IsEqualTo("hello");
  }

  [Test]
  public async Task MultipleSubscribers_EachReceive()
  {
    var broadcaster = new EventBroadcaster();
    using var first = broadcaster.Subscribe();
    using var second = broadcaster.Subscribe();

    broadcaster.Publish("hello");

    await Assert.That(await first.Reader.ReadAsync()).IsEqualTo("hello");
    await Assert.That(await second.Reader.ReadAsync()).IsEqualTo("hello");
  }

  [Test]
  public async Task DisposedSubscription_StopsReceiving()
  {
    var broadcaster = new EventBroadcaster();
    var subscription = broadcaster.Subscribe();

    subscription.Dispose();
    broadcaster.Publish("hello");

    await Assert.That(await subscription.Reader.WaitToReadAsync()).IsFalse();
  }
}