param(
  [Parameter(Mandatory = $true)]
  [System.Net.IPAddress]$IpAddress,

  [string]$OpenSslPath = 'C:\xampp\apache\bin\openssl.exe',

  [string]$CertDirectory = (Join-Path $env:USERPROFILE 'Documents\Codex\SanPedroPark-certs')
)

$ErrorActionPreference = 'Stop'

if (-not (Test-Path -LiteralPath $OpenSslPath)) {
  $opensslCommand = Get-Command openssl -ErrorAction SilentlyContinue
  if (-not $opensslCommand) {
    throw 'No se encontró OpenSSL. Instala XAMPP o pasa la ruta con -OpenSslPath.'
  }
  $OpenSslPath = $opensslCommand.Source
}

$apacheConfig = Join-Path (Split-Path (Split-Path $OpenSslPath -Parent) -Parent) 'conf\openssl.cnf'
if (Test-Path -LiteralPath $apacheConfig) {
  $env:OPENSSL_CONF = $apacheConfig
}

$certDir = $CertDirectory
New-Item -ItemType Directory -Force -Path $certDir | Out-Null
$caKey = Join-Path $certDir 'rootCA-key.pem'
$caCert = Join-Path $certDir 'rootCA.pem'
$serverKey = Join-Path $certDir 'local-key.pem'
$serverCsr = Join-Path $certDir 'local.csr'
$serverCert = Join-Path $certDir 'local-cert.pem'
$extensions = Join-Path $certDir 'server.ext'

if (-not (Test-Path -LiteralPath $caKey) -or -not (Test-Path -LiteralPath $caCert)) {
  & $OpenSslPath req -x509 -newkey rsa:2048 -sha256 -days 3650 -nodes `
    -keyout $caKey -out $caCert -subj '/CN=SanPedroPark Local Development CA' `
    -addext 'basicConstraints=critical,CA:TRUE' `
    -addext 'keyUsage=critical,keyCertSign,cRLSign'
  if ($LASTEXITCODE -ne 0) { throw 'No se pudo generar la autoridad certificadora local.' }
}

$ipSan = "IP:$($IpAddress.ToString())"
@"
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:localhost,IP:127.0.0.1,$ipSan
"@ | Set-Content -Encoding ascii -Path $extensions

& $OpenSslPath req -newkey rsa:2048 -nodes -keyout $serverKey -out $serverCsr `
  -subj "/CN=$($IpAddress.ToString())"
if ($LASTEXITCODE -ne 0) { throw 'No se pudo generar la solicitud del certificado del servidor.' }

& $OpenSslPath x509 -req -in $serverCsr -CA $caCert -CAkey $caKey -CAcreateserial `
  -out $serverCert -days 825 -sha256 -extfile $extensions
if ($LASTEXITCODE -ne 0) { throw 'No se pudo firmar el certificado del servidor.' }

Remove-Item -LiteralPath $serverCsr, $extensions, (Join-Path $certDir 'rootCA.srl') -ErrorAction SilentlyContinue
Write-Host "Certificado HTTPS listo para https://$($IpAddress.ToString()):3000"
Write-Host "CA pública para instalar en tu celular: $caCert"
Write-Host 'No compartas rootCA-key.pem ni local-key.pem.'
