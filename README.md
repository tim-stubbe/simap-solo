# SIMAP Solo

Solo-Freelancer SIMAP Go/No-Go + Offerte-Entwurf.

## Vorschau starten

```sh
SIMAP_DEMO=1 npm start   # Port 3100, bindet auf 0.0.0.0
```

- LAN: http://192.168.178.65:3100/
- Tailscale: http://100.72.226.91:3100/

## Tailscale-Zugriff (TrueNAS-Host, einmalig)

Der Server bindet bereits auf `0.0.0.0:3100` (`server.js`). Die Tailscale-IP
antwortet aber mit `Connection refused`, weil der TrueNAS-Host den Port 3100
nur ins LAN weiterleitet (das Portal auf 18765 ist über Tailscale erreichbar).
Auf dem Host einmalig:

1. Container/VM: Port 3100 auf **allen** Host-Schnittstellen veröffentlichen
   (z. B. Docker-Port-Mapping `3100:3100` ohne feste LAN-IP-Bindung).
2. TrueNAS-Web-UI: Firewall-Regel für **TCP 3100** auf der Tailscale-Schnittstelle
   (`tailscale0`) erlauben (Quelle: Tailscale-Netz `100.64.0.0/10`, Ziel: Port 3100).
3. Verifizieren von einem anderen Gerät im Tailnet:
   `curl -I http://100.72.226.91:3100/` → erwartet `HTTP/1.1 200 OK`.
