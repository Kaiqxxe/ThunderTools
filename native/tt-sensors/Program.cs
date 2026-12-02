// ThunderTools - helper de sensores nativo (tt-sensors.exe)
//
// Lê a temperatura física do processador com LibreHardwareMonitorLib (driver PawnIO / Ring0)
// e emite uma linha JSON por ciclo no stdout. O ThunderTools (telemetry.js) consome
// essas linhas. Encerra sozinho quando o stdin é fechado (processo pai encerrou).
//
// Uso:
//   tt-sensors.exe                 loop contínuo (intervalo padrão 2000 ms)
//   tt-sensors.exe --interval 3000 loop com intervalo customizado
//   tt-sensors.exe --once          uma leitura e sai (diagnóstico)
//   tt-sensors.exe --dump          lista todos os sensores de temperatura e sai

using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using LibreHardwareMonitor.Hardware;

namespace TTSensors
{
    internal static class Program
    {
        // Ordem de preferência dos sensores térmicos do CPU (Intel e AMD Ryzen)
        private static readonly string[] CpuPreferred =
        {
            @"^CPU Package$",
            @"^Core \(Tctl/Tdie\)$",
            @"^Tctl/Tdie$",
            @"^Core \(Tctl\)$",
            @"^Tdie$",
            @"^Tctl$",
            @"^CCD.*\(Tdie\)$",
            @"^Core Max$",
            @"^Core Average$",
            @"^CPU Cores?$",
            @"^Core #\d+",
        };

        // Fallback: sensores do chip Super I/O da placa-mãe (ITE, Nuvoton, Fintek, Winbond)
        private static readonly string[] BoardPreferred =
        {
            @"^CPU Core$",
            @"^CPU$",
            @"^CPU Package$",
            @"^PECI",
            @"^CPUTIN$",
            @"^CPU Socket$",
            @"^System$"
        };

        private static volatile bool _running = true;

        private static int Main(string[] args)
        {
            Console.OutputEncoding = new UTF8Encoding(false);
            var once = args.Contains("--once");
            var dump = args.Contains("--dump");
            var interval = 2000;
            var idx = Array.IndexOf(args, "--interval");
            if (idx >= 0 && idx + 1 < args.Length && int.TryParse(args[idx + 1], out var ms))
                interval = Math.Max(500, Math.Min(60000, ms));

            var admin = IsAdmin();
            bool pawnInstalled = CheckPawnInstalled(out var pawnVersion);

            Computer computer = null;
            try
            {
                computer = new Computer { IsCpuEnabled = true, IsMotherboardEnabled = true };
                computer.Open();
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("Computer.Open initial warning: " + ex.Message);
            }

            if (!once && !dump)
            {
                // Se o processo pai (ThunderTools / Node) fechar o stdin, encerra imediatamente
                var watcher = new Thread(() =>
                {
                    try { while (Console.In.ReadLine() != null) { } } catch { }
                    _running = false;
                }) { IsBackground = true };
                watcher.Start();
            }

            var cpuName = "";
            var cycle = 0;

            try
            {
                while (_running)
                {
                    cycle++;
                    // A cada ~10 segundos (5 ciclos), re-checa se PawnIO foi instalado
                    if (!pawnInstalled && (cycle % 5 == 0))
                    {
                        if (CheckPawnInstalled(out pawnVersion))
                        {
                            pawnInstalled = true;
                            try
                            {
                                if (computer != null) { computer.Close(); }
                                computer = new Computer { IsCpuEnabled = true, IsMotherboardEnabled = true };
                                computer.Open();
                            }
                            catch (Exception ex)
                            {
                                Console.Error.WriteLine("Computer reload after PawnIO install: " + ex.Message);
                            }
                        }
                    }

                    var r = new Reading
                    {
                        Admin = admin,
                        PawnIo = pawnInstalled,
                        PawnIoVersion = pawnVersion
                    };

                    try
                    {
                        if (computer == null)
                        {
                            try
                            {
                                computer = new Computer { IsCpuEnabled = true, IsMotherboardEnabled = true };
                                computer.Open();
                            }
                            catch (Exception ex)
                            {
                                r.Error = "open: " + ex.Message;
                            }
                        }

                        if (computer != null)
                        {
                            UpdateAll(computer);
                            if (dump) { Dump(computer); return 0; }

                            var cpu = computer.Hardware.FirstOrDefault(h => h.HardwareType == HardwareType.Cpu);
                            if (cpu != null && !string.IsNullOrWhiteSpace(cpu.Name))
                                cpuName = cpu.Name;
                            r.Hardware = cpuName;

                            var pick = PickSensor(AllTemps(computer, HardwareType.Cpu), CpuPreferred);
                            if (pick != null)
                            {
                                r.Source = "cpu";
                            }
                            else
                            {
                                // Tenta sensores da placa-mãe (Super I/O)
                                pick = PickSensor(AllTemps(computer, HardwareType.Motherboard), BoardPreferred, requireMatch: true);
                                if (pick != null) r.Source = "board";
                            }

                            if (pick != null && pick.Value.HasValue)
                            {
                                r.Temp = Math.Round(pick.Value.Value, 1);
                                r.Sensor = pick.Name;
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        r.Error = ex.Message;
                    }

                    Emit(r);
                    if (once) break;

                    for (var waited = 0; waited < interval && _running; waited += 100)
                        Thread.Sleep(100);
                }
            }
            finally
            {
                if (computer != null)
                {
                    try { computer.Close(); } catch { }
                }
            }
            return 0;
        }

        private static bool CheckPawnInstalled(out string version)
        {
            version = null;
            try
            {
                if (LibreHardwareMonitor.PawnIo.PawnIo.IsInstalled)
                {
                    version = Convert.ToString(LibreHardwareMonitor.PawnIo.PawnIo.Version, CultureInfo.InvariantCulture);
                    return true;
                }
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("PawnIO check warning: " + ex.Message);
            }
            return false;
        }

        private static void UpdateAll(Computer computer)
        {
            foreach (var hw in computer.Hardware)
            {
                hw.Update();
                foreach (var sub in hw.SubHardware) sub.Update();
            }
        }

        private static List<ISensor> AllTemps(Computer computer, HardwareType type)
        {
            var list = new List<ISensor>();
            foreach (var hw in computer.Hardware.Where(h => h.HardwareType == type))
            {
                list.AddRange(hw.Sensors);
                foreach (var sub in hw.SubHardware) list.AddRange(sub.Sensors);
            }
            return list.Where(s => s.SensorType == SensorType.Temperature && s.Value.HasValue
                                   && s.Value.Value > 5 && s.Value.Value < 125).ToList();
        }

        private static ISensor PickSensor(List<ISensor> temps, string[] preferred, bool requireMatch = false)
        {
            if (temps.Count == 0) return null;
            foreach (var pattern in preferred)
            {
                var hits = temps.Where(s => Regex.IsMatch(s.Name, pattern, RegexOptions.IgnoreCase)).ToList();
                if (hits.Count > 0) return hits.OrderByDescending(s => s.Value.Value).First();
            }
            return requireMatch ? null : temps.OrderByDescending(s => s.Value.Value).First();
        }

        private static void Dump(Computer computer)
        {
            foreach (var hw in computer.Hardware)
            {
                Console.WriteLine("[" + hw.HardwareType + "] " + hw.Name);
                foreach (var s in hw.Sensors.Where(x => x.SensorType == SensorType.Temperature))
                    Console.WriteLine("    " + s.Name + " = " + (s.Value.HasValue ? s.Value.Value.ToString("0.0", CultureInfo.InvariantCulture) : "null"));
                foreach (var sub in hw.SubHardware)
                {
                    Console.WriteLine("  [" + sub.HardwareType + "] " + sub.Name);
                    foreach (var s in sub.Sensors.Where(x => x.SensorType == SensorType.Temperature))
                        Console.WriteLine("      " + s.Name + " = " + (s.Value.HasValue ? s.Value.Value.ToString("0.0", CultureInfo.InvariantCulture) : "null"));
                }
            }
        }

        private static bool IsAdmin()
        {
            try
            {
                using (var id = WindowsIdentity.GetCurrent())
                    return new WindowsPrincipal(id).IsInRole(WindowsBuiltInRole.Administrator);
            }
            catch { return false; }
        }

        private sealed class Reading
        {
            public double? Temp;
            public string Sensor;
            public string Source;
            public string Hardware;
            public bool Admin;
            public bool PawnIo;
            public string PawnIoVersion;
            public string Error;
        }

        private static void Emit(Reading r)
        {
            var sb = new StringBuilder("{");
            sb.Append("\"temp\":").Append(r.Temp.HasValue ? r.Temp.Value.ToString("0.0", CultureInfo.InvariantCulture) : "null");
            sb.Append(",\"sensor\":").Append(Str(r.Sensor));
            sb.Append(",\"source\":").Append(Str(r.Source));
            sb.Append(",\"hw\":").Append(Str(r.Hardware));
            sb.Append(",\"admin\":").Append(r.Admin ? "true" : "false");
            sb.Append(",\"pawnio\":").Append(r.PawnIo ? "true" : "false");
            sb.Append(",\"pawnioVersion\":").Append(Str(r.PawnIoVersion));
            sb.Append(",\"error\":").Append(Str(r.Error));
            sb.Append('}');
            Console.Out.WriteLine(sb.ToString());
            Console.Out.Flush();
        }

        private static string Str(string s)
        {
            if (s == null) return "null";
            var sb = new StringBuilder("\"");
            foreach (var c in s)
            {
                switch (c)
                {
                    case '"': sb.Append("\\\""); break;
                    case '\\': sb.Append("\\\\"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 0x20) sb.Append("\\u").Append(((int)c).ToString("x4"));
                        else sb.Append(c);
                        break;
                }
            }
            return sb.Append('"').ToString();
        }
    }
}
