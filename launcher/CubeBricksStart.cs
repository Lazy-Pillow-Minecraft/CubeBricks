using System;
using System.Diagnostics;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("CubeBricks")]
[assembly: AssemblyProduct("CubeBricks")]
[assembly: AssemblyCompany("CubeBricks")]

internal static class CubeBricksStart
{
    [STAThread]
    private static void Main(string[] arguments)
    {
        string root = Path.GetDirectoryName(Process.GetCurrentProcess().MainModule.FileName);
        bool registerOnly = arguments.Length == 1 && arguments[0] == "--register-file-icons";
        try
        {
            RegisterModelFileIcon(root);
        }
        catch (Exception error)
        {
            // An icon registration failure must not prevent the editor opening.
            Console.Error.WriteLine("CubeBricks file icon: " + error.Message);
            if (registerOnly) Environment.ExitCode = 1;
        }
        if (registerOnly) return;
        string electron = Path.Combine(root, "node_modules", "electron", "dist", "electron.exe");
        if (!File.Exists(electron))
        {
            MessageBox.Show("找不到開發版 Electron。請先在此項目目錄執行 npm install。", "CubeBricks",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
            return;
        }

        try
        {
            string executable = electron;
            try
            {
                using (var prepare = Process.Start(new ProcessStartInfo
                {
                    FileName = "node.exe",
                    Arguments = Quote(Path.Combine(root, "scripts", "start-desktop.cjs")) + " --prepare-runtime",
                    WorkingDirectory = root,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true
                }))
                {
                    string path = prepare.StandardOutput.ReadToEnd().Trim();
                    prepare.WaitForExit();
                    if (prepare.ExitCode == 0 && File.Exists(path)) executable = path;
                }
            }
            catch (Exception)
            {
                // The dependency can still launch directly if branding setup is unavailable.
            }
            var command = new StringBuilder(Quote(root));
            foreach (string argument in arguments)
            {
                command.Append(' ').Append(Quote(argument));
            }
            if (executable != electron)
            {
                try
                {
                    using (var startup = StartEditor(executable, command.ToString(), root))
                    {
                        if (!startup.WaitForExit(4000) || startup.ExitCode == 0) return;
                    }
                }
                catch (System.ComponentModel.Win32Exception)
                {
                    // Retry the installed development runtime if Windows rejects the copy.
                }
            }
            using (var startup = StartEditor(electron, command.ToString(), root))
            {
                if (startup.WaitForExit(4000) && startup.ExitCode != 0)
                    throw new InvalidOperationException("Electron 在啟動時退出（" + startup.ExitCode + "）。");
            }
        }
        catch (Exception error)
        {
            MessageBox.Show("CubeBricks 啟動失敗：\n" + error.Message, "CubeBricks",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    [DllImport("shell32.dll")]
    private static extern void SHChangeNotify(uint eventId, uint flags, IntPtr item1, IntPtr item2);

    private static bool SetUserClassValue(string key, string name, string value)
    {
        using (var entry = Registry.CurrentUser.CreateSubKey(@"Software\Classes\" + key))
        {
            if (String.Equals(entry.GetValue(name) as string, value, StringComparison.Ordinal)) return false;
            entry.SetValue(name, value, RegistryValueKind.String);
            return true;
        }
    }

    private static string ReadDefault(RegistryKey root, string key)
    {
        using (var entry = root.OpenSubKey(key)) return entry == null ? null : entry.GetValue("") as string;
    }

    private static void RegisterModelFileIcon(string root)
    {
        string icon = Path.Combine(root, "src", "assets", "cbmodel.ico");
        if (!File.Exists(icon)) return;
        // An association notification alone does not evict an overwritten ICO
        // from Explorer's cache. Change its location when the bytes change.
        byte[] iconBytes = File.ReadAllBytes(icon);
        string fingerprint;
        using (var sha = SHA256.Create())
            fingerprint = BitConverter.ToString(sha.ComputeHash(iconBytes)).Replace("-", "").ToLowerInvariant().Substring(0, 16);
        string versionedIcon = Path.Combine(Path.GetDirectoryName(icon), "cbmodel-" + fingerprint + ".ico");
        if (!File.Exists(versionedIcon)) File.WriteAllBytes(versionedIcon, iconBytes);
        icon = versionedIcon;
        string launcher = Process.GetCurrentProcess().MainModule.FileName;
        string application = @"Applications\" + Path.GetFileName(launcher);
        const string modelClass = "CubeBricks.CBModel.Development";
        string open = Quote(launcher) + " \"%1\"";
        string iconLocation = Quote(icon) + ",0";

        // Advertise this launcher without changing .cbmodel's default or the
        // protected UserChoice selection Windows stores for the current user.
        bool changed = SetUserClassValue(modelClass, "", "CubeBricks Model");
        changed |= SetUserClassValue(modelClass + @"\DefaultIcon", "", iconLocation);
        changed |= SetUserClassValue(modelClass + @"\shell\open\command", "", open);
        changed |= SetUserClassValue(@".cbmodel\OpenWithProgids", modelClass, "");
        changed |= SetUserClassValue(application, "FriendlyAppName", "CubeBricks");
        changed |= SetUserClassValue(application + @"\SupportedTypes", ".cbmodel", "");
        changed |= SetUserClassValue(application + @"\DefaultIcon", "", iconLocation);
        changed |= SetUserClassValue(application + @"\shell\open\command", "", open);

        // Browsing to an EXE in Open With can produce an automatic file class.
        // Update its icon only when its existing command targets this launcher.
        var classes = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        string defaultClass = ReadDefault(Registry.ClassesRoot, ".cbmodel");
        if (!String.IsNullOrEmpty(defaultClass)) classes.Add(defaultClass);
        using (var choice = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.cbmodel\UserChoice"))
        {
            string chosenClass = choice == null ? null : choice.GetValue("ProgId") as string;
            if (!String.IsNullOrEmpty(chosenClass)) classes.Add(chosenClass);
        }
        foreach (string id in classes)
        {
            string command = ReadDefault(Registry.ClassesRoot, id + @"\shell\open\command");
            if (command != null && (command.Equals(Quote(launcher), StringComparison.OrdinalIgnoreCase)
                || command.StartsWith(Quote(launcher) + " ", StringComparison.OrdinalIgnoreCase)))
                changed |= SetUserClassValue(id + @"\DefaultIcon", "", iconLocation);
        }
        if (changed) SHChangeNotify(0x08000000, 0, IntPtr.Zero, IntPtr.Zero);
    }

    private static Process StartEditor(string executable, string arguments, string root)
    {
        return Process.Start(new ProcessStartInfo
            {
                FileName = executable,
                Arguments = arguments,
                WorkingDirectory = root,
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden
            });
    }

    private static string Quote(string value)
    {
        // Windows interprets runs of backslashes differently before a quote.
        var result = new StringBuilder("\"");
        int slashes = 0;
        foreach (char character in value)
        {
            if (character == '\\')
            {
                slashes++;
                continue;
            }
            if (character == '"')
            {
                result.Append('\\', slashes * 2 + 1).Append('"');
                slashes = 0;
                continue;
            }
            result.Append('\\', slashes).Append(character);
            slashes = 0;
        }
        result.Append('\\', slashes * 2).Append('"');
        return result.ToString();
    }
}
