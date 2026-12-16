# Station Issuru - pont serie (couche 1, transport USB). Fichier en ASCII expres (PowerShell 5.1).
# Relie un port COM (carte de vol branchee en USB) a Node, sans rien installer (.NET SerialPort).
#   octets du port   -> sortie standard (binaire, tels quels)
#   entree standard  -> octets envoyes au port
#   sortie d'erreur  -> messages texte : PRET / ERREUR <texte> / FIN
# Lance par outils/usb/usb.mjs :
#   powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File pont-serie.ps1 -Port COM5
param(
  [Parameter(Mandatory = $true)][string]$Port,
  [int]$Vitesse = 115200,
  [switch]$Dtr   # lever DTR/RTS : seulement pour une carte en USB direct (jamais un adaptateur : RESET/BOOT0)
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$journal = New-Object System.IO.StreamWriter([Console]::OpenStandardError(), (New-Object System.Text.UTF8Encoding $false))
$journal.AutoFlush = $true

try {
  $sp = New-Object System.IO.Ports.SerialPort $Port, $Vitesse, ([System.IO.Ports.Parity]::None), 8, ([System.IO.Ports.StopBits]::One)
  $sp.DtrEnable = [bool]$Dtr   # certaines cartes en USB direct n'envoient rien sans DTR
  $sp.RtsEnable = [bool]$Dtr
  $sp.Open()
} catch {
  $journal.WriteLine('ERREUR ' + $_.Exception.Message)
  exit 2
}
$journal.WriteLine('PRET')

$sortie = [Console]::OpenStandardOutput()
$entree = [Console]::OpenStandardInput()
$flux = $sp.BaseStream
$bufPort = New-Object byte[] 4096
$bufEntree = New-Object byte[] 4096
$code = 0
try {
  # Deux lectures en attente en meme temps : le port et l'entree standard. On sert celle qui arrive.
  $tPort = $flux.ReadAsync($bufPort, 0, $bufPort.Length)
  $tEntree = $entree.ReadAsync($bufEntree, 0, $bufEntree.Length)
  while ($true) {
    $i = [System.Threading.Tasks.Task]::WaitAny([System.Threading.Tasks.Task[]]@($tPort, $tEntree))
    if ($i -eq 0) {
      $n = $tPort.Result
      if ($n -le 0) { break }
      $sortie.Write($bufPort, 0, $n)
      $sortie.Flush()
      $tPort = $flux.ReadAsync($bufPort, 0, $bufPort.Length)
    } else {
      $n = $tEntree.Result
      if ($n -le 0) { break }   # Node a ferme l'entree : fin normale
      $flux.Write($bufEntree, 0, $n)
      $flux.Flush()
      $tEntree = $entree.ReadAsync($bufEntree, 0, $bufEntree.Length)
    }
  }
} catch {
  $e = $_.Exception
  while ($e.InnerException) { $e = $e.InnerException }
  $journal.WriteLine('ERREUR ' + $e.Message)   # ex. carte debranchee ou redemarree
  $code = 3
} finally {
  try { $sp.Close() } catch { }
  $journal.WriteLine('FIN')
}
exit $code
