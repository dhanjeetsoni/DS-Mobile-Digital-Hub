$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Drawing
function Get-CyberPrinters {
  $default=[System.Drawing.Printing.PrinterSettings]::new().PrinterName
  $records=@()
  try {
    foreach($p in @(Get-CimInstance -ClassName Win32_Printer -ErrorAction Stop)){
      $virtual=$p.Name -match 'Microsoft Print to PDF|XPS Document Writer|OneNote|Fax' -or $p.PortName -match '^(FILE:|PORTPROMPT:|NUL:)'
      $status='unknown'; $detail='Installed queue; Windows did not report physical connection.'
      if($p.WorkOffline -or $p.PrinterStatus -eq 7 -or $p.ExtendedPrinterStatus -in 7,11 -or $p.DetectedErrorState -eq 9){$status='offline';$detail='Windows reports printer offline.'}
      elseif($p.PrinterStatus -eq 6 -or $p.ExtendedPrinterStatus -in 6,8,9,16 -or $p.DetectedErrorState -in 4,6,7,8,10,11){$status='attention';$detail='Printer paused, jammed, out of supplies or needs attention.'}
      elseif($p.PrinterStatus -eq 4 -or $p.ExtendedPrinterStatus -in 4,10,13,17){$status='printing';$detail='Windows reports a busy printer.'}
      elseif($p.PrinterStatus -eq 3 -or $p.ExtendedPrinterStatus -eq 3){$status='ready';$detail='Windows queue reports ready; hardware connection may differ.'}
      if($virtual){$detail='Virtual document printer; choose an actual printer for direct printing.'}
      $records+=@{id="win:$($p.Name)";name=[string]$p.Name;kind='windows';status=$status;detail="$detail Port: $($p.PortName)";isDefault=($p.Default -or $p.Name -eq $default);direct=(-not $virtual)}
    }
  } catch {
    foreach($n in [System.Drawing.Printing.PrinterSettings]::InstalledPrinters){
      $virtual=$n -match 'Microsoft Print to PDF|XPS Document Writer|OneNote|Fax'
      $records+=@{id="win:$n";name=[string]$n;kind='windows';status='unknown';detail='Installed queue; hardware status unavailable.';isDefault=($n -eq $default);direct=(-not $virtual)}
    }
  }
  return $records
}
switch($env:JACC_PRINT_MODE){
 'list' { ConvertTo-Json -InputObject @(Get-CyberPrinters) -Depth 4 -Compress; break }
 'status' {
   try {
     $job=Get-CimInstance -ClassName Win32_PrintJob -ErrorAction Stop | Where-Object {$_.Document -eq "CyberCafe-$($env:JACC_PRINT_JOB)"} | Select-Object -First 1
     # Disappearance from the spooler does not prove a physical sheet was produced.
     if($job -and ($job.JobStatus -match 'Error|Offline|PaperOut|Blocked|Paused')){'failed'}else{'submitted'}
   }catch{'submitted'}
   break
 }
 'print' {
   $manifest=Get-Content -LiteralPath $env:JACC_PRINT_MANIFEST -Raw -Encoding UTF8 | ConvertFrom-Json
   $dir=Split-Path -Parent $env:JACC_PRINT_MANIFEST
   $document=[System.Drawing.Printing.PrintDocument]::new()
   try {
     $document.PrinterSettings.PrinterName=[string]$manifest.printer
     if(-not $document.PrinterSettings.IsValid){throw 'Selected printer is unavailable.'}
     $document.DocumentName="CyberCafe-$($env:JACC_PRINT_JOB)"
     $document.PrintController=[System.Drawing.Printing.StandardPrintController]::new()
     $document.PrinterSettings.Copies=1
     if($manifest.duplex){
       if(-not $document.PrinterSettings.CanDuplex){throw 'Selected printer does not support duplex.'}
       $document.PrinterSettings.Duplex=[System.Drawing.Printing.Duplex]::Vertical
     } elseif($document.PrinterSettings.CanDuplex){$document.PrinterSettings.Duplex=[System.Drawing.Printing.Duplex]::Simplex}
     $width=[int][Math]::Round($manifest.width/25.4*100);$height=[int][Math]::Round($manifest.height/25.4*100)
     $paper=$null;$landscape=$false
     foreach($p in $document.PrinterSettings.PaperSizes){
       if([Math]::Abs($p.Width-$width) -le 3 -and [Math]::Abs($p.Height-$height) -le 3){$paper=$p;$landscape=$false;break}
       if([Math]::Abs($p.Height-$width) -le 3 -and [Math]::Abs($p.Width-$height) -le 3){$paper=$p;$landscape=$true;break}
     }
     if($null -eq $paper){
       $landscape=$width -gt $height
       $paper=[System.Drawing.Printing.PaperSize]::new('CyberCafe custom',[Math]::Min($width,$height),[Math]::Max($width,$height))
     }
     $document.DefaultPageSettings.PaperSize=$paper
     $document.DefaultPageSettings.Landscape=$landscape
     $document.DefaultPageSettings.Margins=[System.Drawing.Printing.Margins]::new(0,0,0,0)
     if($manifest.color -and -not $document.PrinterSettings.SupportsColor){throw 'Selected printer does not support colour. Turn colour off.'}
     $document.DefaultPageSettings.Color=[bool]$manifest.color
     $document.OriginAtMargins=$false
     # CI only: virtual PDF round trip verifies the very same PrintDocument pipeline.
     if($env:JACC_TEST_OUTPUT){$document.PrinterSettings.PrintToFile=$true;$document.PrinterSettings.PrintFileName=$env:JACC_TEST_OUTPUT}
     $script:index=0
     $handler=[System.Drawing.Printing.PrintPageEventHandler]{
       param($sender,$e)
       if([Math]::Abs($e.PageBounds.Width-$width) -gt 3 -or [Math]::Abs($e.PageBounds.Height-$height) -gt 3){$e.Cancel=$true;throw 'Printer changed the requested paper size. Choose a supported paper size.'}
       $image=[System.Drawing.Image]::FromFile((Join-Path $dir ('page-{0:D4}.jpg' -f $script:index)))
       try{
         $e.Graphics.PageUnit=[System.Drawing.GraphicsUnit]::Display
         $e.Graphics.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
         # Paint at exact physical size, offset by the hardware printable origin.
         $dest=[System.Drawing.RectangleF]::new(-$e.PageSettings.HardMarginX,-$e.PageSettings.HardMarginY,$width,$height)
         $e.Graphics.DrawImage($image,$dest)
       }finally{$image.Dispose()}
       $script:index++
       $e.HasMorePages=$script:index -lt $manifest.pages
     }
     $document.add_PrintPage($handler)
     $document.Print()
     if($script:index -ne $manifest.pages){throw 'Spooler did not render every page. Check its queue before retrying.'}
     'submitted'
   }finally{$document.Dispose()}
   break
 }
 default {throw 'Unknown print operation.'}
}
