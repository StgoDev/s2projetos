<#
.SYNOPSIS
  Utilitário de desenvolvimento local para s2projetos.com.br (Windows PowerShell 5.1+).
.EXAMPLE
  .\scripts\dev.ps1 up
  .\scripts\dev.ps1 migrate
  .\scripts\dev.ps1 seed
  .\scripts\dev.ps1 test
  .\scripts\dev.ps1 lint
  .\scripts\dev.ps1 logs backend
#>
param(
    [Parameter(Mandatory = $false, Position = 0)]
    [ValidateSet("up", "down", "ps", "logs", "migrate", "makemigrations", "seed", "test", "lint", "help")]
    [string]$Action = "help",

    [Parameter(Mandatory = $false, Position = 1)]
    [string]$Service = ""
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $RepoRoot

function Invoke-Compose {
    param([string[]]$ComposeArgs)
    & docker compose @ComposeArgs
    if ($LASTEXITCODE -ne 0) {
        throw "Falha ao executar 'docker compose $($ComposeArgs -join ' ')' (ExitCode=$LASTEXITCODE)."
    }
}

try {
    switch ($Action) {
        "up" {
            if (-not (Test-Path ".env")) {
                Copy-Item ".env.example" ".env"
                Write-Host "[dev.ps1] Arquivo .env criado a partir de .env.example." -ForegroundColor Cyan
            }
            Invoke-Compose @("up", "-d", "--build")
            Invoke-Compose @("ps")
        }
        "down" {
            Invoke-Compose @("down", "--remove-orphans")
        }
        "ps" {
            Invoke-Compose @("ps")
        }
        "logs" {
            if ([string]::IsNullOrWhiteSpace($Service)) {
                Invoke-Compose @("logs", "-f")
            } else {
                Invoke-Compose @("logs", "-f", $Service)
            }
        }
        "migrate" {
            Invoke-Compose @("exec", "backend", "python", "manage.py", "migrate", "--noinput")
        }
        "makemigrations" {
            Invoke-Compose @("exec", "backend", "python", "manage.py", "makemigrations")
        }
        "seed" {
            Invoke-Compose @("exec", "backend", "python", "manage.py", "seed_inicial")
        }
        "test" {
            Invoke-Compose @("exec", "backend", "pytest")
            Invoke-Compose @("exec", "frontend", "npm", "run", "test")
        }
        "lint" {
            Invoke-Compose @("exec", "backend", "ruff", "check", ".")
            Invoke-Compose @("exec", "frontend", "npm", "run", "lint")
        }
        default {
            Write-Host "Uso: .\scripts\dev.ps1 <up|down|ps|logs|migrate|makemigrations|seed|test|lint> [servico]" -ForegroundColor Yellow
        }
    }
} finally {
    Pop-Location
}
