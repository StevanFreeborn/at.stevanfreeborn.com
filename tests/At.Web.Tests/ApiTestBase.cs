using System.Diagnostics.CodeAnalysis;

using At.Web.Storage;

using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

using TUnit.AspNetCore;

namespace At.Web.Tests;

[SuppressMessage(
  "Performance",
  "CA1812:Avoid uninstantiated internal classes",
  Justification = "Instantiated by the TUnit test infrastructure."
)]
internal sealed class AtWebApplicationFactory : TestWebApplicationFactory<Program> { }

internal abstract class ApiTestBase : WebApplicationTest<AtWebApplicationFactory, Program>
{
  protected string DatabasePath { get; private set; } = null!;

  internal EventStore Store => Factory.Services.GetRequiredService<EventStore>();

  protected override void ConfigureTestConfiguration(IConfigurationBuilder config)
  {
    DatabasePath = Path.Combine(
      Path.GetTempPath(),
      "at-web-tests",
      GetIsolatedName("archive"),
      "archive.db"
    );
    Directory.CreateDirectory(Path.GetDirectoryName(DatabasePath)!);

    config.AddInMemoryCollection(
      new Dictionary<string, string?>
      {
        ["Archive:DatabasePath"] = DatabasePath,
        ["Archive:JetstreamEnabled"] = "false",
      }
    );
  }

  [After(Test)]
  public void Cleanup()
  {
    SqliteConnection.ClearAllPools();

    var directory = Path.GetDirectoryName(DatabasePath);

    if (directory is not null && Directory.Exists(directory))
    {
      Directory.Delete(directory, recursive: true);
    }
  }
}