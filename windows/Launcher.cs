using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

internal static class Launcher
{
    [STAThread]
    private static void Main()
    {
        string directory = AppDomain.CurrentDomain.BaseDirectory;
        const string runtimePath = "node_modules\\electron\\dist\\electron.exe";
        string runtime = Path.Combine(directory, runtimePath);
        if (!File.Exists(runtime))
            runtime = Path.GetFullPath(Path.Combine(directory, "..", runtimePath));
        if (!File.Exists(runtime))
        {
            MessageBox.Show("Instale as dependências com pnpm install --frozen-lockfile.", "PokeIdle Deck");
            return;
        }

        try
        {
            var options = new ProcessStartInfo
            {
                FileName = runtime,
                Arguments = "\"" + Path.Combine(directory, ".") + "\"",
                WorkingDirectory = directory,
                UseShellExecute = false
            };
            options.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
            using (Process.Start(options)) { }
        }
        catch (Exception)
        {
            MessageBox.Show("Não foi possível abrir o Electron.", "PokeIdle Deck");
        }
    }
}
