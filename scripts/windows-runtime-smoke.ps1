param(
 [Parameter(Mandatory=$true)][string]$ArtifactRoot,
 [Parameter(Mandatory=$true)][string]$OutputDirectory,
 [string]$PreviousArtifactRoot,
 [string]$PreviousSource
)
$ErrorActionPreference="Stop"
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
function Get-VerifiedInstaller([string]$Root){
 $installer=@(Get-ChildItem $Root -Recurse -Filter "*setup.exe" -File)
 if($installer.Count -ne 1){throw "Exactly one NSIS installer required"}
 $report=@(Get-ChildItem $Root -Recurse -Filter "windows-verification.json" -File)
 if($report.Count -ne 1){throw "Build report unavailable"}
 $entries=ConvertFrom-Json -InputObject (Get-Content $report[0].FullName -Raw)
 $expected=@(foreach($entry in $entries){if($entry.file -eq $installer[0].Name){$entry}})
 if($expected.Count -ne 1){throw "Build report does not identify exactly one matching installer"}
 $actualHash=(Get-FileHash -LiteralPath $installer[0].FullName -Algorithm SHA256).Hash.ToLowerInvariant()
 if($actualHash -ne [string]$expected[0].sha256){throw "Installer SHA-256 mismatch"}
 return @{file=$installer[0].FullName;report=$expected[0]}
}
function Install-WindowsApp([string]$Installer){
 $install=Start-Process -FilePath $Installer -ArgumentList "/S" -Wait -PassThru
 if($install.ExitCode -ne 0){throw "Silent installation failed: $($install.ExitCode)"}
 $roots=@("$env:ProgramFiles\DS Mobile & Digital Hub","${env:ProgramFiles(x86)}\DS Mobile & Digital Hub","$env:LOCALAPPDATA\DS Mobile & Digital Hub")
 $apps=@(foreach($root in $roots){if(Test-Path $root){Get-ChildItem $root -Recurse -File -Filter "ds_mobile_digital_hub.exe"}})
 if($apps.Count -ne 1){throw "Exactly one installed application executable required"}
 return $apps[0].FullName
}
$candidate=Get-VerifiedInstaller $ArtifactRoot
$previous=$null
$upgrade=$false
$proc=$null
# Enable native accessibility exposure for this isolated acceptance runner.
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--force-renderer-accessibility"
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
function Get-NativeNodes {
 $proc.Refresh()
 if($proc.HasExited){throw "Installed application exited"}
 if($proc.MainWindowHandle -eq 0){return @()}
 try{
  $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
  return @($root.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition))
 }catch{return @()}
}
function Wait-Native([string]$Pattern,[string]$Phase) {
 for($i=0;$i -lt 40;$i++){
  $nodes=@(Get-NativeNodes)
  $names=@(foreach($node in $nodes){$node.Current.Name})
  $names | Set-Content (Join-Path $OutputDirectory "$Phase-accessibility.txt")
  if(($names -join " ") -match $Pattern){return}
  Start-Sleep -Seconds 2
 }
 throw "Native accessibility contract failed: $Phase"
}
function Invoke-NativeButton([string]$Pattern){
 # The WebView can expose heading and input nodes before the button's UIA
 # InvokePattern is ready. Wait for the exact enabled button, not just text.
 for($attempt=0;$attempt -lt 40;$attempt++){
  try{
   $nodes=@(Get-NativeNodes)
   $matches=@($nodes|Where-Object{$_.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button -and $_.Current.IsEnabled -and -not $_.Current.IsOffscreen -and $_.Current.Name -match $Pattern})
   if($matches.Count -gt 1){throw "Ambiguous native button: $Pattern"}
   if($matches.Count -eq 1){
    $patternObj=$null
    if($matches[0].TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern,[ref]$patternObj)){
     ([System.Windows.Automation.InvokePattern]$patternObj).Invoke()
     return
    }
   }
  }catch [System.Windows.Automation.ElementNotAvailableException]{}
  Start-Sleep -Milliseconds 750
 }
 $nodes=@(Get-NativeNodes)
 @($nodes|ForEach-Object{"$($_.Current.ControlType.ProgrammaticName) | $($_.Current.Name) | enabled=$($_.Current.IsEnabled) | offscreen=$($_.Current.IsOffscreen)"}) | Set-Content (Join-Path $OutputDirectory "button-readiness-failure.txt")
 throw "Native button readiness timed out: $Pattern"
}
try{
 if($PreviousArtifactRoot){
  $previous=Get-VerifiedInstaller $PreviousArtifactRoot
  if(!$PreviousSource -or $previous.report.source -ne $PreviousSource){throw "Previous Windows source mismatch"}
  $previousExe=Install-WindowsApp $previous.file
  $previousHash=(Get-FileHash -LiteralPath $previousExe -Algorithm SHA256).Hash
  $proc=Start-Process $previousExe -PassThru
  Wait-Native "Owner Confidential Area" "previous-selection"
  $appData=Join-Path $env:LOCALAPPDATA "com.dsmobile.digitalhub"
  $profile=Join-Path $appData "EBWebView\Default"
  $registrations=Join-Path $profile "Service Worker\Database"
  $legacyWorker=!(Test-Path (Join-Path $appData "embedded-service-worker-v1"))
  if($legacyWorker){
   for($i=0;$i -lt 10 -and !(Test-Path $registrations);$i++){Start-Sleep -Seconds 1}
   if(!(Test-Path $registrations)){throw "Previous install did not create a service worker registration database"}
  }
  if(!$proc.CloseMainWindow()){throw "Could not close the previous Windows app"}
  if(!$proc.WaitForExit(15000)){throw "Previous Windows app did not exit"}
  $proc=$null
 }
 $exe=Install-WindowsApp $candidate.file
 if($previous){
  if($exe -ne $previousExe -or (Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash -eq $previousHash){
   throw "Upgrade must replace the old executable in its installed location"
  }
  $upgrade=$true
 }
 $proc=Start-Process $exe -PassThru
 Wait-Native "Owner Confidential Area.*Login \(ID / Password\)|Login \(ID / Password\).*Owner Confidential Area" "selection"
 if($upgrade -and $legacyWorker -and !(Test-Path "$registrations.before-embedded-v1")){
  throw "The upgraded app did not migrate the old WebView2 registration database"
 }
 Invoke-NativeButton "^Login \(ID / Password\)"
 Wait-Native "Android Access Area.*Login ID.*Password" "credentials"
 Invoke-NativeButton "^Login$"
 Wait-Native "Login ID aur Password dono bharo" "empty-credential-validation"
 Invoke-NativeButton "Back to selection"
 Wait-Native "Owner Confidential Area" "selection-return"
 Invoke-NativeButton "^Owner Confidential Area"
 Wait-Native "Create a private device PIN|Enter Owner Device PIN|Authorized personnel only" "owner-pin"
 # No production credentials, no real transactions. Check owner PIN gate and return.
 @{installed=$true;loginScreenVerified=$true;emptyCredentialRejectionVerified=$true;backNavigationVerified=$true;ownerPinGateVerified=$true;source=$candidate.report.source;version=$candidate.report.version;inPlaceUpgradeVerified=$upgrade;previousVersion=$previous.report.version;scope="Hosted Windows runner with verified installer artifacts"} | ConvertTo-Json | Set-Content (Join-Path $OutputDirectory "windows-runtime.json")
 Write-Host "PASS installed Windows app login selection, credential validation, back navigation and owner PIN gate"
}finally{if($proc -and !$proc.HasExited){Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue}}
