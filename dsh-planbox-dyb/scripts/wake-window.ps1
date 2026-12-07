# wake-window.ps1 - restore/raise the DSH Electron main window on Windows.
#
# Contract: powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File wake-window.ps1
#   * stdout 最后一行是 WAKE=1 或 WAKE=0；始终 exit 0，不抛错。
#   * 只做两步：找到 DSH 主窗口；若最小化则 SW_RESTORE，并尝试 SetForegroundWindow。
#   * 不隐藏、不最小化、不结束进程；找不到窗口就输出 WAKE=0。
#
# ASCII only, UTF-8 without BOM (works with Windows PowerShell 5.1).

$ErrorActionPreference = 'SilentlyContinue'

$cs = @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public class WakeNative
{
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

    [DllImport("user32.dll")]
    public static extern int GetWindowLong(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    public const uint GW_OWNER = 4;
    public const int GWL_EXSTYLE = -20;
    public const int WS_EX_TOOLWINDOW = 0x00000080;
    public const int SW_RESTORE = 9;
    public const string TARGET_CLASS = "Chrome_WidgetWin_1";

    public class WinInfo
    {
        public IntPtr Hwnd;
        public int Pid;
        public bool Visible;
        public bool HasOwner;
        public bool Iconic;
        public string ClassName;
        public string Title;
        public long Area;
        public bool ToolWindow;
    }

    public static List<WinInfo> ListTopWindows()
    {
        List<WinInfo> list = new List<WinInfo>();
        EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
        {
            WinInfo wi = new WinInfo();
            wi.Hwnd = hWnd;
            uint pid;
            GetWindowThreadProcessId(hWnd, out pid);
            wi.Pid = (int)pid;
            wi.Visible = IsWindowVisible(hWnd);
            wi.HasOwner = GetWindow(hWnd, GW_OWNER) != IntPtr.Zero;
            wi.Iconic = IsIconic(hWnd);
            StringBuilder cls = new StringBuilder(256);
            GetClassName(hWnd, cls, cls.Capacity);
            wi.ClassName = cls.ToString();
            StringBuilder title = new StringBuilder(512);
            GetWindowText(hWnd, title, title.Capacity);
            wi.Title = title.ToString();
            RECT r;
            if (GetWindowRect(hWnd, out r))
            {
                long w = Math.Abs((long)r.Right - (long)r.Left);
                long h = Math.Abs((long)r.Bottom - (long)r.Top);
                wi.Area = w * h;
            }
            wi.ToolWindow = (GetWindowLong(hWnd, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) != 0;
            list.Add(wi);
            return true;
        }, IntPtr.Zero);
        return list;
    }
}
'@

try {
    if (-not ('WakeNative' -as [type])) {
        Add-Type -TypeDefinition $cs -Language CSharp -ErrorAction Stop
    }
} catch {
    [Console]::Out.WriteLine('WAKE=0')
    exit 0
}

$processIds = @{}
$processStarts = @{}
foreach ($p in @(Get-Process -ErrorAction SilentlyContinue)) {
    if ($p.ProcessName -match 'DSH Desktop|DeepSeek') {
        $processIds[[int]$p.Id] = $true
        $processStarts[[int]$p.Id] = [long]$p.StartTime.Ticks
    }
}

$candidates = @()
foreach ($w in [WakeNative]::ListTopWindows()) {
    if ($w.HasOwner) { continue }
    if ($w.ToolWindow) { continue }
    $procMatch = $processIds.ContainsKey([int]$w.Pid)
    $titleMatch = ($w.Title -match 'DSH|DeepSeek|Harness')
    if (-not $procMatch -and -not $titleMatch) { continue }
    if ($w.ClassName -ne [WakeNative]::TARGET_CLASS) { continue }
    $started = 0L
    if ($processStarts.ContainsKey([int]$w.Pid)) { $started = [long]$processStarts[[int]$w.Pid] }
    $candidates += [pscustomobject]@{
        Hwnd      = $w.Hwnd
        Visible   = [bool]$w.Visible
        Iconic    = [bool]$w.Iconic
        Area      = [long]$w.Area
        ProcMatch = [bool]$procMatch
        StartedAt = [long]$started
    }
}

if ($candidates.Count -eq 0) {
    [Console]::Out.WriteLine('WAKE=0')
    exit 0
}

$chosen = $candidates | Sort-Object -Property @(
    @{ Expression = { [int]$_.ProcMatch }; Descending = $true }
    @{ Expression = { [long]$_.StartedAt }; Descending = $true }
    @{ Expression = { [int]$_.Visible }; Descending = $true }
    @{ Expression = { [long]$_.Area }; Descending = $true }
) | Select-Object -First 1

try {
    if ($chosen.Iconic) {
        [void][WakeNative]::ShowWindow($chosen.Hwnd, [WakeNative]::SW_RESTORE)
        Start-Sleep -Milliseconds 80
    }
    [void][WakeNative]::SetForegroundWindow($chosen.Hwnd)
} catch {
    [Console]::Out.WriteLine('WAKE=0')
    exit 0
}

[Console]::Out.WriteLine('WAKE=1')
exit 0
