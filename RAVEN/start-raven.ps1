# Starts the whole RAVEN system, in the order the services depend on each other.
# -Flights picks which simulator flights to start, in this order.
param([string[]]$Flights = @('Esri_multiplexer_0', 'truck', 'Cheyenne'))
$ErrorActionPreference = 'Stop'

$engineFolder = Join-Path $PSScriptRoot '..\..\raven-geo-engine\raven-geo-engine\raven-geo-engine'
$proxyDevices = 'http://localhost:5264/api/v1.0/sp/Devices'

function Test-Port([int]$Port) {
    $client = New-Object System.Net.Sockets.TcpClient
    try { $client.Connect('127.0.0.1', $Port); return $true } catch { return $false } finally { $client.Dispose() }
}

function Wait-Until([string]$Name, [scriptblock]$Check, [int]$Seconds = 90) {
    Write-Host "Waiting for $Name..."
    $deadline = (Get-Date).AddSeconds($Seconds)
    while ((Get-Date) -lt $deadline) {
        try { if (& $Check) { return } } catch { }
        Start-Sleep -Milliseconds 500
    }
    throw "$Name did not answer in $Seconds seconds"
}

function Test-Http([string]$Url) {
    return (Invoke-WebRequest $Url -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200
}

docker start kafka wowza-engine multimedia-simulator telemetry-simulator simulator-proxy
if ($LASTEXITCODE -ne 0) { throw 'Could not start the containers - is Docker Desktop running?' }
Wait-Until 'Wowza' { Test-Http 'http://localhost:8087/' }
Wait-Until 'simulator-proxy' { Test-Http $proxyDevices }

# the simulator hands out Kafka partitions in start order: Esri gets 0, truck 1, Cheyenne 2
$active = (Invoke-RestMethod "$proxyDevices/ActiveStreams").streams
foreach ($flight in $Flights) {
    if ($active | Where-Object { $_.streamEndpoint -like "*/$flight.ts" }) { continue }
    Invoke-RestMethod "$proxyDevices/Start" -Method Post -ContentType 'application/json' -Body (@{ deviceName = $flight } | ConvertTo-Json) | Out-Null
    Write-Host "Started flight $flight"
}

# uav-manager connects the video to Wowza only when it starts, so it must start after Wowza and the flight
docker restart uav-manager
if ($LASTEXITCODE -ne 0) { throw 'Could not restart uav-manager' }
docker start lts synchronizer
if ($LASTEXITCODE -ne 0) { throw 'Could not start lts and synchronizer' }
Wait-Until 'uav-manager' { Test-Http 'http://localhost:3000/devices' }
Wait-Until 'lts' { Test-Port 5094 }

# the engine registers its webhook at startup, so it must start after uav-manager
if (Test-Port 18090) {
    Write-Warning 'The engine was already running. Restart it if you need its webhook: uav-manager forgot it.'
} else {
    Start-Process (Join-Path $engineFolder 'x64\Debug\raven-geo-engine.exe') -WorkingDirectory $engineFolder -WindowStyle Minimized
    Wait-Until 'the engine' { Test-Port 18090 }
}

# replaces the drone in uav-manager, only until its next restart
function Set-Drone([string]$Id, [string]$Name, [string]$Channel, [string]$Flight, [int]$Partition) {
    $devices = 'http://localhost:3000/devices'
    if ((Invoke-RestMethod $devices) | Where-Object { $_.id -eq $Id }) { Invoke-RestMethod "$devices/$Id" -Method Delete | Out-Null }
    $drone = @{
        id = $Id; name = $Name; state = 'ACTIVE'
        channels = @(
            @{ id = "$Channel-video"; type = 'MULTIMEDIA'; state = 'ACTIVE'; sourceUrl = "rtsp://host.docker.internal:8554/$Flight.ts" },
            @{ id = "$Channel-telemetry"; type = 'TELEMETRY'; state = 'ACTIVE'; kafkaTopic = 'telemetry-stream'; kafkaPartition = $Partition }
        )
    }
    Invoke-RestMethod $devices -Method Post -ContentType 'application/json' -Body ($drone | ConvertTo-Json -Depth 4) | Out-Null
}
# Esri is missing from the uav-manager config, and Cheyenne points there at the partition of Esri
Set-Drone 'uav-esri-01' 'Esri Florida UAV' 'esri' 'Esri_multiplexer_0' 0
Set-Drone 'uav-cheyenne-01' 'Cheyenne Recon' 'cheyenne' 'Cheyenne' 2

Write-Host 'Ready (the video takes about half a minute to appear)'
