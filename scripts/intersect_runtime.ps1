param([switch]$Setup)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$stateDirectory = Join-Path $projectRoot '.intersect'

# These are the official Windows packages. Update the archive and its hash together.
$pythonVersion = '3.12.10'
$nodeVersion = '22.24.0'
$windowsPackages = @{
    AMD64 = @{
        Python = 'python'
        PythonHash = '0EB85C2DFCCCCF1B17352DE4C397F69194035B7D37149EACC16F1147D93DE3B8'
        Node = 'x64'
        NodeHash = '4263B6F719B291CEEC663D4416100E745429F3981E76EB97D362409E635E3366'
    }
    ARM64 = @{
        Python = 'pythonarm64'
        PythonHash = 'E397423B13B1F1DB294CD822B13A695B9F95193F2DC4572FF30DD5CD83B99C37'
        Node = 'arm64'
        NodeHash = '05F458A6F16A9F035B1EE8E007416892B081FC3E3CE89F8F60FEBA99A8EFAE61'
    }
}

function Find-Python {
    param([string]$Command, [string[]]$Arguments = @())

    try {
        $code = 'import ensurepip, sys, venv; print(sys.executable) if sys.version_info[:2] == (3, 12) else sys.exit(1)'
        $executable = & $Command @Arguments -I -c $code 2>$null
        if ($LASTEXITCODE -eq 0 -and $executable -is [string] -and (Test-Path -LiteralPath $executable -PathType Leaf)) {
            return $executable
        }
    } catch {
        # A stale PATH entry or Python launcher should not stop runtime discovery.
    }
}

function Test-Node {
    param([string]$Directory)

    $node = Join-Path $Directory 'node.exe'
    $npm = Join-Path $Directory 'npm.cmd'
    if (-not ((Test-Path -LiteralPath $node -PathType Leaf) -and (Test-Path -LiteralPath $npm -PathType Leaf))) {
        return $false
    }
    try {
        $version = & $node --version 2>$null
        if ($LASTEXITCODE -eq 0 -and $version -match '^v(\d+)\.(\d+)\.\d+$') {
            $major = [int]$Matches[1]
            $minor = [int]$Matches[2]
            return ($major -eq 20 -and $minor -ge 19) -or ($major -eq 22 -and $minor -ge 12) -or ($major -gt 22)
        }
    } catch {
        # Try the project copy if this Node installation cannot run.
    }
    return $false
}

function Install-Runtime {
    param([string]$Name, [string]$Url, [string]$Hash, [string]$Folder, [string]$Destination)

    Write-Host "Downloading $Name for Intersect..."
    $stage = Join-Path $stateDirectory ('download-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $stage | Out-Null
    try {
        $archive = Join-Path $stage 'runtime.zip'
        $ProgressPreference = 'SilentlyContinue'
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $archive -TimeoutSec 180
        $digest = [Security.Cryptography.SHA256]::Create()
        try {
            $stream = [IO.File]::OpenRead($archive)
            try {
                $actualHash = [BitConverter]::ToString($digest.ComputeHash($stream)).Replace('-', '')
            } finally {
                $stream.Dispose()
            }
        } finally {
            $digest.Dispose()
        }
        if ($actualHash -ne $Hash) {
            throw "The $Name download failed its checksum check. Run the launcher again to retry."
        }

        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $expanded = Join-Path $stage 'expanded'
        [IO.Compression.ZipFile]::ExtractToDirectory($archive, $expanded)
        if (Test-Path -LiteralPath $Destination) {
            $backup = "$Destination.previous-$([guid]::NewGuid().ToString('N'))"
            [IO.Directory]::Move($Destination, $backup)
        }
        [IO.Directory]::Move((Join-Path $expanded $Folder), $Destination)
    } finally {
        $resolvedStage = (Resolve-Path -LiteralPath $stage).ProviderPath
        $statePrefix = (Resolve-Path -LiteralPath $stateDirectory).ProviderPath + '\'
        if ($resolvedStage.StartsWith($statePrefix, [StringComparison]::OrdinalIgnoreCase)) {
            Remove-Item -LiteralPath $resolvedStage -Recurse -Force
        }
    }
}

function Get-IntersectRuntimes {
    $architecture = $env:PROCESSOR_ARCHITECTURE
    if ($env:PROCESSOR_ARCHITEW6432) { $architecture = $env:PROCESSOR_ARCHITEW6432 }
    $package = $windowsPackages[$architecture]
    if (-not $package) { throw 'Intersect requires 64-bit Windows on x64 or ARM64.' }

    $pythonFolder = Join-Path $stateDirectory "$($package.Python)-$pythonVersion"
    $nodeFolderName = "node-v$nodeVersion-win-$($package.Node)"
    $nodeFolder = Join-Path $stateDirectory $nodeFolderName
    $python = Find-Python (Join-Path $pythonFolder 'python.exe')
    if (-not $python) {
        foreach ($command in (Get-Command python.exe -All -CommandType Application -ErrorAction SilentlyContinue)) {
            # The Store alias may open a window on a PC where Python is missing.
            if ($command.Source -like '*\Microsoft\WindowsApps\python.exe') { continue }
            $python = Find-Python $command.Source
            if ($python) { break }
        }
    }
    if (-not $python -and ($launcher = Get-Command py.exe -CommandType Application -ErrorAction SilentlyContinue)) {
        # The modern Python launcher can install runtimes implicitly. Keep downloads project-local.
        $env:PYTHON_MANAGER_AUTOMATIC_INSTALL = 'false'
        $python = Find-Python $launcher.Source @('-3.12')
    }
    if (-not $python) {
        $packageName = $package.Python
        $url = "https://api.nuget.org/v3-flatcontainer/$packageName/$pythonVersion/$packageName.$pythonVersion.nupkg"
        Install-Runtime "Python $pythonVersion" $url $package.PythonHash 'tools' $pythonFolder
        $python = Find-Python (Join-Path $pythonFolder 'python.exe')
        if (-not $python) { throw 'The downloaded Python runtime did not start.' }
    }

    if (-not (Test-Node $nodeFolder)) {
        $nodeFolder = $null
        foreach ($command in (Get-Command node.exe -All -CommandType Application -ErrorAction SilentlyContinue)) {
            $candidate = Split-Path -Parent $command.Source
            if (Test-Node $candidate) { $nodeFolder = $candidate; break }
        }
        if (-not $nodeFolder) {
            $nodeFolder = Join-Path $stateDirectory $nodeFolderName
            $url = "https://nodejs.org/dist/v$nodeVersion/$nodeFolderName.zip"
            Install-Runtime "Node.js $nodeVersion" $url $package.NodeHash $nodeFolderName $nodeFolder
            if (-not (Test-Node $nodeFolder)) { throw 'The downloaded Node.js or npm did not start.' }
        }
    }

    return @{ Python = $python; Node = $nodeFolder }
}

try {
    New-Item -ItemType Directory -Path $stateDirectory -Force | Out-Null
    $lockPath = Join-Path $stateDirectory 'runtime.lock'
    try {
        $runtimeLock = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None')
    } catch [IO.IOException] {
        throw 'Another Intersect window is preparing the runtimes. Let it finish and try again.'
    }
    try {
        $runtimes = Get-IntersectRuntimes
    } finally {
        $runtimeLock.Dispose()
    }

    $env:PATH = "$($runtimes.Node);$env:PATH"
    $arguments = @(Join-Path $PSScriptRoot 'intersect_local.py')
    if ($Setup) { $arguments += 'setup' }
    & $runtimes.Python @arguments
    exit $LASTEXITCODE
} catch {
    [Console]::Error.WriteLine("Intersect setup could not continue. $($_.Exception.Message)")
    exit 1
}
