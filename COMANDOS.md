# Comandos Básicos — Botardo en Oracle Cloud y Docker

Machete rápido con todo lo necesario para entrar, mirar, reiniciar, actualizar y mantener **Botardo** corriendo 24/7 en tu servidor de Oracle Cloud (`144.33.24.230`).

---

## 1. Conectarte al servidor desde tu PC (PowerShell)

```powershell
# Entrar por SSH a Oracle
ssh -i "$env:USERPROFILE\Downloads\ssh-key-2026-12-29.key" ubuntu@144.33.24.230
```

```powershell
# Entrar por SSH + abrir túnel para ver el panel web en http://127.0.0.1:3001/
ssh -i "$env:USERPROFILE\Downloads\ssh-key-2026-12-29.key" -L 3001:127.0.0.1:3001 ubuntu@144.33.24.230
```

> Mientras esa ventana esté abierta, abrí **http://127.0.0.1:3001/** en tu navegador. No abre ningún puerto a internet.

---

## 2. Comandos diarios de Docker (adentro de Ubuntu)

Primero siempre entrá a la carpeta del proyecto:

```bash
cd ~/Botardo
```

| Qué querés hacer                      | Comando                            |
| ------------------------------------- | ---------------------------------- |
| Ver si está prendido                  | `docker compose ps`                |
| Ver logs en vivo                      | `docker compose logs -f --tail=30` |
| Salir de los logs _(NO apaga el bot)_ | `Ctrl + C`                         |
| Reiniciar el bot                      | `docker compose restart`           |
| Apagar el bot                         | `docker compose down`              |
| Prender el bot                        | `docker compose up -d`             |
| Ver uso de CPU / RAM en vivo          | `docker stats botardo`             |

---

## 3. Editar configuración (`.env`) y reiniciar

```bash
cd ~/Botardo
nano .env
```

- Guardar en `nano`: **`Ctrl + O`** → **`Enter`** → **`Ctrl + X`** (o **`Ctrl + X`** → **`Y`** → **`Enter`**).
- Después aplicá el cambio reiniciando:

```bash
docker compose restart
```

> Para rotar tu token de Telegram: en **`@BotFather`** hacé `/mybots` → elegí tu bot → **API Token** → **Revoke current token**, reemplazá `TELEGRAM_BOT_TOKEN=...` en `~/Botardo/.env` y corré `docker compose restart`.

---

## 4. Copiar `.env` desde tu PC a Oracle (en lugar de usar `nano`)

Correr desde una **ventana nueva de PowerShell en Windows** (no adentro de Ubuntu):

```powershell
scp -i "$env:USERPROFILE\Downloads\ssh-key-2026-12-29.key" "C:\Users\Tadeo Leon Ferense\Desktop\Repositorios\botardo\.env" ubuntu@144.33.24.230:~/Botardo/.env
```

Después en Ubuntu: `cd ~/Botardo && docker compose restart`.

---

## 5. Actualizar Botardo cuando hay cambios nuevos en GitHub

```bash
cd ~/Botardo
git pull origin main
docker compose up -d --build
docker compose logs -f --tail=30
```

---

## 6. Backup de la base de datos SQLite (`bot.db`)

Tu historial de órdenes, posiciones abiertas, PnL y auditoría vive en `~/Botardo/data/bot.db`.

```bash
# Crear copia rápida en el servidor
cp ~/Botardo/data/bot.db ~/bot-backup-$(date +%F).db
```

```powershell
# Descargar backup a tu PC (correr en PowerShell de Windows)
scp -i "$env:USERPROFILE\Downloads\ssh-key-2026-12-29.key" ubuntu@144.33.24.230:~/Botardo/data/bot.db "C:\Users\Tadeo Leon Ferense\Desktop\bot-backup.db"
```

---

## 7. Solución rápida a errores comunes

- **Error SQLite `14` (`Unable to open connection to local database /app/data/bot.db`)**:
  ```bash
  sudo chown -R 1000:1000 ~/Botardo/data && docker compose restart
  ```
- **Limpiar builds viejos de Docker si se llena el disco**:
  ```bash
  docker system prune -f
  ```
- **Ver espacio en disco y memoria RAM de la VM**:
  ```bash
  df -h && free -h
  ```
- **Si cambiás el código y falla el build por memoria**: verificá que el swap esté activo con `free -h` (debe mostrar `Swap: 2.0Gi`).

---

## 8. Comandos rápidos desde Telegram

- `/status` — estado, posiciones abiertas y ganancia/pérdida del día.
- `/killswitch [motivo]` — freno de emergencia inmediato.
- `/reactivate <confirmación>` — volver a activar el bot.
- `/reconcile` — reconciliar órdenes pendientes con Binance.
- `/help` — ver la lista de comandos.

---

## 9. Conectar `quant-pulse` (APK Android) por HTTPS privado con Tailscale Serve

Cero puertos abiertos a internet: solo tus dispositivos con Tailscale pueden ver Botardo.

1. **Instalar Tailscale en tu celular** (Play Store → iniciar sesión con tu cuenta Google/GitHub).
2. **Instalar Tailscale en Oracle Ubuntu**:
   ```bash
   curl -fsSL https://tailscale.com/install.sh | sh
   sudo tailscale up
   ```
   _(Abrí el link que te tira en tu navegador para vincular `botardo-vm` a tu misma cuenta de Tailscale)._
3. **Exponer el puerto 3001 SOLO dentro de tu red privada Tailscale con HTTPS automático**:
   ```bash
   sudo tailscale serve --bg 3001
   tailscale serve status
   ```
   Te va a dar una URL HTTPS privada tipo `https://botardo-vm.tailXXXX.ts.net`.
4. **Habilitar `API_BEARER_TOKEN` + `CORS_ORIGINS` en `~/Botardo/.env` en Oracle**:
   ```env
   API_BEARER_TOKEN=tu-secreto-largo-de-32-o-mas-caracteres
   CORS_ORIGINS=https://localhost,http://localhost,capacitor://localhost,http://localhost:5173
   ```
   Y reiniciar Botardo:
   ```bash
   cd ~/Botardo && git pull origin main && docker compose up -d --build
   ```
5. En la pestaña **Botardo** de **`quant-pulse`**, pegás tu URL privada de Tailscale + tu `API_BEARER_TOKEN` y listo.
