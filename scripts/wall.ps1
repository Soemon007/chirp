Add-Type 'using System.Runtime.InteropServices; public class W { [DllImport("user32.dll", CharSet = CharSet.Auto)] public static extern int SystemParametersInfo(int a, int b, string c, int d); }'
$k = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'
New-Item $k -Force -ErrorAction SilentlyContinue | Out-Null
Set-ItemProperty $k EnableTransparency 1 -Type DWord
[W]::SystemParametersInfo(20, 0, "$PWD\scripts\wall.png", 3) | Out-Null
(New-Object -ComObject Shell.Application).MinimizeAll()
"build $([Environment]::OSVersion.Version) transparency $((Get-ItemProperty $k).EnableTransparency)"
