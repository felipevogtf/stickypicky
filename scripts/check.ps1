# Runs every check. Panel and Rust go in parallel: they share nothing.
$root = Split-Path $PSScriptRoot
$env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"
$checks = [ordered]@{
    'panel: lint'   = { npm run lint }
    'panel: format' = { npm run format:check }
    'panel: test'   = { npm test }
    'panel: build'  = { npm run build }
    'rust'          = {
        Set-Location src-tauri
        cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test
    }
}
$jobs = foreach ($name in $checks.Keys) {
    Start-ThreadJob -Name $name -ArgumentList $root, $checks[$name].ToString() {
        param($root, $body)
        Set-Location $root
        $output = & ([scriptblock]::Create($body)) 2>&1 | Out-String
        [pscustomobject]@{ Ok = $LASTEXITCODE -eq 0; Output = $output }
    }
}
$failed = 0
foreach ($job in $jobs) {
    $result = $job | Wait-Job | Receive-Job
    if ($result.Ok) { "ok    $($job.Name)" }
    else { $failed++; "FAIL  $($job.Name)"; $result.Output }
}
exit $failed
