$ErrorActionPreference='Stop'
$root=Join-Path $PSScriptRoot '..\src-tauri\src\windows-print.ps1'
$env:JACC_PRINT_MODE='list'
$raw=& powershell.exe -NoProfile -NonInteractive -File $root
if($LASTEXITCODE -ne 0){throw 'Printer enumeration failed.'}
$printers=ConvertFrom-Json -InputObject ($raw -join "`n")
foreach($p in @($printers)){
 if($null -eq $p){continue}
 if(-not $p.id.StartsWith('win:') -or -not $p.name -or $null -eq $p.direct -or $null -eq $p.isDefault){throw 'Invalid printer record.'}
}
Write-Host "Windows spooler enumeration verified."
$pdfPrinter=@($printers | Where-Object {$_.name -eq 'Microsoft Print to PDF'}) | Select-Object -First 1
if(-not $pdfPrinter){Write-Host 'Virtual PDF printer not installed on runner; actual spool submission test unavailable.';exit 0}
Add-Type -AssemblyName System.Drawing
$dir=Join-Path $env:RUNNER_TEMP ('cyber-print-'+[Guid]::NewGuid().ToString())
New-Item -ItemType Directory $dir | Out-Null
try{
 for($i=0;$i -lt 2;$i++){
  $bmp=[Drawing.Bitmap]::new(1240,1754)
  $g=[Drawing.Graphics]::FromImage($bmp)
  try{$g.Clear([Drawing.Color]::White);$g.FillRectangle([Drawing.Brushes]::Black,100,100,300,200);$bmp.Save((Join-Path $dir ('page-{0:D4}.jpg' -f $i)),[Drawing.Imaging.ImageFormat]::Jpeg)}finally{$g.Dispose();$bmp.Dispose()}
 }
 $manifest=Join-Path $dir 'manifest.json'
 @{printer=$pdfPrinter.name;name='QA';width=210;height=297;color=$false;duplex=$false;pages=2;dpi=150}|ConvertTo-Json|Set-Content -Encoding UTF8 $manifest
 $env:JACC_PRINT_MODE='print'
 $env:JACC_PRINT_MANIFEST=$manifest
 $env:JACC_PRINT_JOB=[Guid]::NewGuid().ToString()
 $env:JACC_TEST_OUTPUT=Join-Path $dir 'spool.pdf'
 & powershell.exe -NoProfile -NonInteractive -File $root
 if($LASTEXITCODE -ne 0){throw 'Windows direct print pipeline failed.'}
 for($i=0;$i -lt 25 -and -not (Test-Path $env:JACC_TEST_OUTPUT);$i++){Start-Sleep -Seconds 1}
 if(-not (Test-Path $env:JACC_TEST_OUTPUT)){throw 'Virtual printer did not produce its PDF.'}
 $file=[IO.File]::ReadAllBytes($env:JACC_TEST_OUTPUT)
 if($file.Length -lt 100 -or [Text.Encoding]::ASCII.GetString($file,0,4) -ne '%PDF'){throw 'Invalid virtual spool output.'}
 Write-Host 'Direct Windows two-page spooler round trip passed (virtual printer).'
}finally{Remove-Item -Recurse -Force $dir -ErrorAction SilentlyContinue;Remove-Item Env:JACC_TEST_OUTPUT -ErrorAction SilentlyContinue}
