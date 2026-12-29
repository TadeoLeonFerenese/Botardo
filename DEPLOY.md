# Despliegue 24/7 en Oracle Cloud Always Free (USD 0/mes)

Esta guía deja corriendo **Botardo 24/7** en una máquina virtual Ubuntu de Oracle Cloud con disco persistente para SQLite, reinicio automático y **cero puertos públicos abiertos** (control por Telegram + acceso privado al panel web por Tailscale).

---

## Paso 1: Crear cuenta y VM gratuita en Oracle Cloud

1. Entrá a https://www.oracle.com/cloud/free/ y creá tu cuenta gratuita (pide tarjeta solo para verificación de identidad; hace una retención mínima temporal que se devuelve).
2. En la consola de Oracle Cloud, andá a **Compute → Instances → Create Instance**:
   - **Image**: `Ubuntu 24.04` (Canonical Ubuntu).
   - **Shape**: elegí una marcada como **`Always Free-eligible`**:
     - `VM.Standard.E2.1.Micro` (AMD, 1GB RAM) **o** `VM.Standard.A1.Flex` (ARM, 1–2 OCPU, 6–12GB RAM).
   - **SSH Keys**: descargá la **Private Key** (`.key`) — la vas a usar para entrar por SSH.
   - **Networking**: dejá la IP pública asignada y **NO abras el puerto 3001** en las Security Lists.

---

## Paso 2: Entrar por SSH e instalar Docker + Tailscale

Desde PowerShell en tu PC:

```powershell
ssh -i C:\ruta\a\tu-clave.key ubuntu@TU_IP_PUBLICA_ORACLE
```

Una vez adentro del servidor Ubuntu:

```bash
# 1. Instalar Docker y Docker Compose plugin
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
newgrp docker

# 2. (Opcional pero recomendado) Instalar Tailscale para ver el panel web seguro desde tu PC/celular
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
```

---

## Paso 3: Clonar Botardo y configurar `.env`

```bash
git clone https://github.com/TadeoLeonFerenese/Botardo.git
cd Botardo
cp .env.example .env
nano .env
```

Editá `.env` (para arrancar seguro en Paper/Testnet):

```env
EXCHANGE_MODE=TESTNET
HTTP_TIMEOUT_MS=3000
LOG_LEVEL=info

MAX_CAPITAL_USD=1000
MAX_POSITION_USD=100
MAX_DAILY_LOSS_PCT=2

TRADING_ENABLED=true
TRADING_SYMBOLS=BTCUSDT
TRADING_INTERVAL=15m
TRADING_POLL_MS=15000
TRADING_NOTIONAL_USD=50

# Token largo (32+ chars) para proteger /v1/* (y futura pestaña en quant-pulse)
API_BEARER_TOKEN=REEMPLAZAR_CON_SECRETO_LARGO_DE_32_O_MAS_CARACTERES

TELEGRAM_BOT_TOKEN=TU_TOKEN_DE_BOTFATHER
TELEGRAM_ALLOWED_CHAT_ID=TU_CHAT_ID_NUMERICO
```

Guardá en `nano` con `Ctrl+O`, `Enter`, `Ctrl+X`.

---

## Paso 4: Levantar Botardo 24/7 con Docker

```bash
mkdir -p data
docker compose up -d --build
```

Verificá que arrancó sano:

```bash
docker compose ps
docker compose logs -f --tail=50
```

Mandale **`/status`** a tu bot en Telegram — ya está corriendo **24/7** aunque apagues tu PC.

---

## Paso 5: Ver el panel web desde tu PC o celular (sin abrir puertos)

- **Opción A (SSH Tunnel desde tu PC)**:
  ```powershell
  ssh -i C:\ruta\a\tu-clave.key -L 3001:127.0.0.1:3001 ubuntu@TU_IP_PUBLICA_ORACLE
  ```
  Y abrís `http://127.0.0.1:3001/` en tu navegador.
- **Opción B (Tailscale para PC + celular / `quant-pulse`)**:
  En `docker-compose.yml` cambiá `"127.0.0.1:3001:3001"` por `"<TU_IP_TAILSCALE_DEL_VPS>:3001:3001"`, corré `docker compose up -d`, y entrá desde cualquier dispositivo en tu red Tailscale a `http://<TU_IP_TAILSCALE_DEL_VPS>:3001/` (o conectá `quant-pulse` a `GET /v1/bot/telemetry` con `Authorization: Bearer <API_BEARER_TOKEN>`).

---

## Actualizar Botardo en el futuro

```bash
cd ~/Botardo
git pull origin main
docker compose up -d --build
```
